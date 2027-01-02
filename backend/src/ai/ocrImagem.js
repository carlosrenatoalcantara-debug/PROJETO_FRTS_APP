/**
 * ocrImagem.js — LGPD 2026-12-20
 *
 * OCR LOCAL de FOTO de conta de energia (JPG/PNG/WebP/BMP). A conta traz nome,
 * CPF/CNPJ, endereço e UC do cliente: o texto é reconhecido AQUI, no servidor,
 * e segue para o MESMO parser do PDF (`extrairDadosDoTexto`). Nada sai do
 * servidor — nem para o Gemini (decisão do RT: Gemini fora de dado pessoal).
 *
 * Idioma: português, de `@tesseract.js-data/por` (arquivo no node_modules) —
 * o tesseract.js baixaria o modelo de uma CDN por padrão; aqui não baixa nada.
 * Worker reutilizado; nunca lança (falha → texto vazio).
 */
import path from 'node:path'
import os from 'node:os'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
let _worker = null

/** Pasta do modelo português instalado pelo npm (sem rede). */
export function caminhoIdiomaPor() {
  const pkg = require.resolve('@tesseract.js-data/por/package.json')
  return path.join(path.dirname(pkg), '4.0.0_best_int')
}

async function _getWorker() {
  if (_worker) return _worker
  const { createWorker } = await import('tesseract.js')
  _worker = await createWorker('por', 1, {
    langPath: caminhoIdiomaPor(),
    cachePath: path.join(os.tmpdir(), 'tesseract-cache'),
    gzip: true,
  })
  return _worker
}

/**
 * Reconhece o texto de uma imagem.
 * @param {Buffer} buffer
 * @returns {Promise<{texto:string, confianca:number|null, erro?:string}>}
 */
export async function extrairTextoImagem(buffer) {
  try {
    if (!Buffer.isBuffer(buffer) || !buffer.length) return { texto: '', confianca: null, erro: 'imagem vazia' }
    const worker = await _getWorker()
    const { data } = await worker.recognize(buffer)
    return { texto: String(data?.text || ''), confianca: Number.isFinite(data?.confidence) ? data.confidence : null }
  } catch (e) {
    return { texto: '', confianca: null, erro: e?.message || String(e) }
  }
}

const RE_TITULO_QTD = /^(?:qtde?|quant(?:idade)?)[.:]?$/i
const caixa = (b, texto, conf) => ({ x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0, texto, conf })

/** Palavras próximas formam uma peça; vão largo separa colunas. */
function emPecas(linhas) {
  const pecas = []
  for (const l of linhas ?? []) {
    const h = l.bbox.y1 - l.bbox.y0
    let atual = null
    for (const { bbox: b, text, confidence } of l.words ?? []) {
      if (!atual || b.x0 - atual.b.x1 > h * 1.3) { atual = { b: { ...b }, texto: text, conf: confidence }; pecas.push(atual); continue }
      atual.b = { x0: atual.b.x0, x1: Math.max(atual.b.x1, b.x1), y0: Math.min(atual.b.y0, b.y0), y1: Math.max(atual.b.y1, b.y1) }
      atual.texto += ` ${text}`; atual.conf = Math.min(atual.conf, confidence)
    }
  }
  return pecas.map((p) => caixa(p.b, p.texto, p.conf))
}

/**
 * O mesmo OCR, com a posição de cada trecho. A coluna "Quantidade" é relida
 * sozinha, na folha e na cópia menor: número curto se perde na página inteira, e
 * 48 vira 46. Só vale com duas leituras iguais (ou uma muito clara) e nenhuma
 * contrária; senão vai com confiança 0 e quem monta a tabela deixa em branco.
 * LANÇA se o OCR falhar.
 * @param {{ png:Uint8Array, larg:number, alt:number }} folha
 * @param {{ png:Uint8Array, larg:number, alt:number }} menor  a mesma folha em outro tamanho
 * @param {{ x:number, w:number }|null} coluna  da folha anterior, se a tabela continua
 */
export async function extrairPecasImagem(folha, menor, coluna = null) {
  const worker = await _getWorker()
  const { data } = await worker.recognize(Buffer.from(folha.png))
  const titulo = (data?.lines ?? []).filter((l) => l.words.length > 1).flatMap((l) => l.words).find((p) => RE_TITULO_QTD.test(p.text))
  const col = titulo ? { x: titulo.bbox.x0, w: titulo.bbox.x1 - titulo.bbox.x0 } : coluna
  const todas = emPecas(data?.lines)
  if (!col) return { pecas: todas, coluna: null }
  const topo = titulo ? titulo.bbox.y1 + 4 : 0
  const x0 = Math.max(0, col.x - col.w * 0.1)
  const larg = Math.min(folha.larg - x0, col.w * 1.2)
  if (larg < 10 || folha.alt - topo < 20) return { pecas: todas, coluna: col }
  const naColuna = (p) => p.x + p.w / 2 >= x0 && p.x + p.w / 2 <= x0 + larg && p.y >= topo && p.w <= larg
  const lidas = todas.filter(naColuna)
  for (const [img, modo] of [[folha, '6'], [menor, '6'], [menor, '11']]) {
    const k = img.larg / folha.larg
    const rectangle = { left: Math.round(x0 * k), top: Math.round(topo * k), width: Math.floor(larg * k) - 1, height: img.alt - Math.round(topo * k) - 1 }
    const r = await worker.recognize(Buffer.from(img.png), { rectangle, tessedit_pageseg_mode: modo })
    lidas.push(...emPecas(r.data?.lines).map((p) => ({ ...p, x: p.x / k, y: p.y / k, w: p.w / k, h: p.h / k })))
  }
  const numero = (p) => /^[|'‘’“”.:\s]*(\d{1,4})\s*([a-z]{1,4})?[|'.\s]*$/i.exec(p.texto)
  const celulas = []
  for (const p of lidas.filter((q) => q.conf >= 60 && numero(q))) {
    const [, n, un] = numero(p)
    let c = celulas.find((q) => Math.abs(q.y + q.h / 2 - p.y - p.h / 2) < Math.max(q.h, p.h) * 0.6)
    if (!c) { c = { ...p, texto: [n, un].filter(Boolean).join(' '), n, votos: 0, contra: 0 }; celulas.push(c) }
    if (c.n === n) { c.votos++; c.conf = Math.max(c.conf, p.conf) } else c.contra++
  }
  return {
    coluna: col,
    pecas: [...todas.filter((p) => !naColuna(p) || !(numero(p) || p.conf < 60)),
      ...celulas.map((c) => ({ x: c.x, y: c.y, w: c.w, h: c.h, texto: c.texto, conf: c.contra || (c.votos < 2 && c.conf < 93) ? 0 : c.conf }))],
  }
}

export async function encerrarOCRImagem() {
  if (_worker) { try { await _worker.terminate() } catch { /* noop */ } _worker = null }
}

/**
 * PDF escaneado (sem camada de texto): rasteriza as primeiras páginas (mupdf,
 * local) e reconhece em português. Antes voltava vazio e o cadastro era manual.
 */
export async function extrairTextoPdfEscaneado(pdfBuffer, { maxPaginas = 2, dpi = 200 } = {}) {
  try {
    const mupdf = await import('mupdf')
    const doc = mupdf.Document.openDocument(pdfBuffer, 'application/pdf')
    const n = Math.min(doc.countPages(), maxPaginas)
    const mat = mupdf.Matrix.scale(dpi / 72, dpi / 72)
    const partes = []
    let conf = []
    for (let p = 0; p < n; p++) {
      const png = Buffer.from(doc.loadPage(p).toPixmap(mat, mupdf.ColorSpace.DeviceRGB, false, true).asPNG())
      const r = await extrairTextoImagem(png)
      if (r.texto.trim()) { partes.push(r.texto); if (r.confianca != null) conf.push(r.confianca) }
    }
    return { texto: partes.join('\n'), confianca: conf.length ? Math.round(conf.reduce((a, b) => a + b, 0) / conf.length) : null }
  } catch (e) {
    return { texto: '', confianca: null, erro: e?.message || String(e) }
  }
}
