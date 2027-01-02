/**
 * Arquivo da loja (PDF digital, PDF escaneado ou foto) → orçamento lido.
 * Tudo no servidor: o papel traz CPF e endereço, então não vai para IA externa
 * e não é guardado — só os itens confirmados ficam na cotação (2027-01-02).
 */
import { agruparLinhas, lerOrcamento } from '../dominio/cotacao/leitorOrcamento.js'
import { extrairTextoImagem, extrairTextoPdfEscaneado } from '../ai/ocrImagem.js'
import { ErroCotacao } from '../dominio/cotacao/cotacaoMaterial.js'

const MAX_PAGINAS = 10
const ehPdf = (b) => b.subarray(0, 1024).includes('%PDF-')
const ehImagem = (b) => (b[0] === 0xff && b[1] === 0xd8) || b.subarray(1, 4).toString() === 'PNG' || b.subarray(8, 12).toString() === 'WEBP'

async function linhasDoPdf(buffer) {
  const mupdf = await import('mupdf')
  const doc = mupdf.Document.openDocument(buffer, 'application/pdf')
  const linhas = []
  for (let p = 0; p < Math.min(doc.countPages(), MAX_PAGINAS); p++) {
    const j = JSON.parse(doc.loadPage(p).toStructuredText('preserve-whitespace').asJSON())
    linhas.push(...agruparLinhas((j.blocks ?? []).flatMap((b) => b.lines ?? []).map((l) => ({ x: l.bbox.x, y: l.bbox.y, texto: l.text }))))
  }
  return linhas
}

export async function lerArquivoOrcamento(buffer) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw new ErroCotacao(400, 'SEM_ARQUIVO', 'Escolha o PDF ou a foto do orçamento.')
  let lido = null
  let texto = null
  if (ehPdf(buffer)) {
    const linhas = await linhasDoPdf(buffer).catch(() => { throw new ErroCotacao(422, 'PDF_INVALIDO', 'Não consegui abrir este PDF. Peça para a loja mandar de novo.') })
    if (linhas.flat().map((c) => c.texto).join('').length > 200) lido = lerOrcamento(linhas)
    else texto = (await extrairTextoPdfEscaneado(buffer, { maxPaginas: 3, dpi: 200 })).texto
  } else if (ehImagem(buffer)) texto = (await extrairTextoImagem(buffer)).texto
  else throw new ErroCotacao(415, 'TIPO_INVALIDO', 'Mande um PDF ou uma foto (JPG ou PNG).')
  if (texto !== null) lido = lerOrcamento(texto.split('\n').filter((t) => t.trim()).map((t) => [{ x: null, texto: t.trim() }]), { ocr: true })
  if (!lido.linhas.length) throw new ErroCotacao(422, 'NADA_LIDO', 'Não achei itens com preço neste arquivo. Se for foto, tire de novo de perto, reta e com boa luz, ou peça o PDF para a loja.')
  return lido
}
