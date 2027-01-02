/**
 * Roda dentro de um worker (ver leituraIsolada.js): abrir arquivo que veio de
 * fora pode travar ou estourar a memória, e isso não pode derrubar o servidor.
 */
import { parentPort, workerData } from 'node:worker_threads'
import { agruparLinhas } from '../dominio/cotacao/leitorOrcamento.js'
import { lerKit } from '../dominio/cotacao/leitorKit.js'
import { montarLinhas } from '../dominio/cotacao/tabelaKit.js'
import { limparGrade } from '../dominio/arquivos/limparGrade.js'
import { lerXlsx, textoDaCelula } from '../dominio/arquivos/xlsx.js'
import { lerCsv } from '../dominio/arquivos/csv.js'

const MAX_PAGINAS = 10
const LARGURA_MAX = 2400   // px: basta para o OCR e para a tela

async function abrir({ dados, mime }) {
  const mupdf = await import('mupdf')
  const doc = mupdf.Document.openDocument(Buffer.from(dados), mime)
  if (doc.needsPassword()) throw Object.assign(new Error('O PDF tem senha. Peça o arquivo sem senha ou digite os dados.'), { codigo: 'COM_SENHA' })
  return { mupdf, doc }
}

const pecasDaPagina = (pag) => (JSON.parse(pag.toStructuredText('preserve-whitespace').asJSON()).blocks ?? []).flatMap((b) => b.lines ?? [])
  .map((x) => ({ x: x.bbox.x, y: x.bbox.y, w: x.bbox.w, h: x.bbox.h, texto: x.text }))

const acoes = {
  async linhas(e) {
    const { doc } = await abrir(e)
    const total = doc.countPages()
    const linhas = []
    for (let p = 0; p < Math.min(total, MAX_PAGINAS); p++) {
      for (const l of agruparLinhas(pecasDaPagina(doc.loadPage(p)))) {
        linhas.push({ pagina: p + 1, texto: l.map((c) => c.texto).join('\t') })
      }
    }
    return { paginas: total, linhas }
  },
  /** PDF com texto → linhas com a tabela montada pela posição. */
  async linhasKit(e) {
    const { doc } = await abrir(e)
    const total = doc.countPages()
    return { paginas: total, linhas: montarLinhas(Array.from({ length: Math.min(total, MAX_PAGINAS) }, (_, p) => pecasDaPagina(doc.loadPage(p)))) }
  },
  /** O mesmo, com as peças que vieram do OCR. */
  async montar(e) { return montarLinhas(e.folhas) },
  async pagina(e) {
    const { mupdf, doc } = await abrir(e)
    const n = e.pagina ?? 1
    if (!(n >= 1 && n <= Math.min(doc.countPages(), MAX_PAGINAS))) return null
    const pag = doc.loadPage(n - 1)
    const [x0, y0, x1, y1] = pag.getBounds()
    const larg = x1 - x0; const alt = y1 - y0
    if (!(larg > 0 && alt > 0)) return null
    const escala = Math.min(e.dpi / 72, LARGURA_MAX / larg, (LARGURA_MAX * 2) / alt) * (e.reducao ?? 1)
    const px = pag.toPixmap(mupdf.Matrix.scale(escala, escala), e.paraOcr ? mupdf.ColorSpace.DeviceGray : mupdf.ColorSpace.DeviceRGB, false, true)
    if (e.paraOcr) limparGrade(px.getPixels(), px.getWidth(), px.getHeight(), px.getStride())
    if (e.paraOcr) return { png: px.asPNG(), larg: px.getWidth(), alt: px.getHeight() }
    return e.jpeg ? px.asJPEG(80, false) : px.asPNG()
  },
  async planilha(e) {
    const { abas } = lerXlsx(Buffer.from(e.dados))
    return { paginas: abas.length, abas: abas.map((a) => ({ nome: a.nome, linhas: a.linhas.slice(0, 1000).map((l) => l.map(textoDaCelula)) })) }
  },
  async abas(e) { return lerXlsx(Buffer.from(e.dados)) },
  async csv(e) { return lerCsv(Buffer.from(e.dados)) },
  async kit(e) { return lerKit(e.linhas, e.catalogo, { ocr: e.ocr === true }) },
}

try {
  parentPort.postMessage({ ok: true, r: await acoes[workerData.acao](workerData) })
} catch (e) {
  parentPort.postMessage({ ok: false, codigo: e?.codigo ?? null, mensagem: e?.codigo ? e.message : null })
}
