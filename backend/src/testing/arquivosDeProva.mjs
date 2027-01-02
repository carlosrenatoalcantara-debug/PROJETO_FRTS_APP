/** Arquivos fictícios para os checks de cotação de kit: XLSX e PDF montados na hora. */
import { deflateRawSync } from 'node:zlib'
import PDFDocument from 'pdfkit'

export function zip(arquivos) {
  const partes = []; const indice = []; let pos = 0
  for (const [nome, texto] of Object.entries(arquivos)) {
    const cru = Buffer.from(texto); const d = deflateRawSync(cru); const n = Buffer.from(nome)
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(8, 8); h.writeUInt32LE(d.length, 18); h.writeUInt32LE(cru.length, 22); h.writeUInt16LE(n.length, 26)
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(8, 10); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(cru.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(pos, 42)
    partes.push(h, n, d); indice.push(c, n); pos += 30 + n.length + d.length
  }
  const ix = Buffer.concat(indice); const f = Buffer.alloc(22)
  f.writeUInt32LE(0x06054b50, 0); f.writeUInt16LE(indice.length / 2, 8); f.writeUInt16LE(indice.length / 2, 10); f.writeUInt32LE(ix.length, 12); f.writeUInt32LE(pos, 16)
  return Buffer.concat([...partes, ix, f])
}
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
const col = (i) => (i >= 26 ? String.fromCharCode(64 + Math.floor(i / 26)) : '') + String.fromCharCode(65 + (i % 26))
/** `abas`: { nome: linhas }. Célula: texto, número, { data: serial }, { f: fórmula, v? } ou null. */
export function xlsx(abas, extra = {}) {
  const nomes = Object.keys(abas)
  const celula = (v, l, c) => {
    const r = `r="${col(c)}${l + 1}"`
    if (v === null || v === undefined) return ''
    if (typeof v === 'number') return `<c ${r}><v>${v}</v></c>`
    if (typeof v === 'object') return v.f ? `<c ${r}${typeof v.v === 'string' ? ' t="str"' : ''}><f>${esc(v.f)}</f>${v.v === undefined ? '' : `<v>${esc(v.v)}</v>`}</c>` : `<c ${r} s="1"><v>${v.data}</v></c>`
    return `<c ${r} t="inlineStr"><is><t>${esc(v)}</t></is></c>`
  }
  return zip({
    '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
    'xl/workbook.xml': `<workbook xmlns:r="x"><sheets>${nomes.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships>${nomes.map((_, i) => `<Relationship Id="rId${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`,
    'xl/styles.xml': '<styleSheet><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>',
    ...Object.fromEntries(nomes.map((n, i) => [`xl/worksheets/sheet${i + 1}.xml`, `<worksheet><sheetData>${abas[n].map((l, y) => `<row r="${y + 1}">${l.map((v, x) => celula(v, y, x)).join('')}</row>`).join('')}</sheetData></worksheet>`])),
    ...extra,
  })
}
export function pdf(linhas, { imagem = null } = {}) {
  return new Promise((ok) => {
    const d = new PDFDocument({ size: 'A4', margin: 40 }); const p = []
    d.on('data', (x) => p.push(x)); d.on('end', () => ok(Buffer.concat(p)))
    if (imagem) d.image(imagem, 0, 0, { width: 595 })
    else for (const l of linhas) d.fontSize(13).text(l)
    d.end()
  })
}
/** Página do PDF como imagem (foto ou escaneado de prova). */
export async function imagemDe(buffer, { jpeg = false } = {}) {
  const m = await import('mupdf')
  const px = m.Document.openDocument(buffer, 'application/pdf').loadPage(0).toPixmap(m.Matrix.scale(2.6, 2.6), m.ColorSpace.DeviceRGB, false, true)
  return Buffer.from(jpeg ? px.asJPEG(92, false) : px.asPNG())
}
