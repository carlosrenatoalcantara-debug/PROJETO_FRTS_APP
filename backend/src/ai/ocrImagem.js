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
