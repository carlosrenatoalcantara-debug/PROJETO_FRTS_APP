/** O que o arquivo É, pelos bytes — nome e tipo declarados não contam. P1-COT-RESP-01. */
const TIPOS = [
  ['pdf',  'application/pdf', (b) => b.subarray(0, 1024).includes('%PDF-')],
  ['jpg',  'image/jpeg', (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['png',  'image/png', (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))],
  ['xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', (b) => b.subarray(0, 4).equals(Buffer.from('PK\x03\x04', 'latin1'))],
]
/** @returns {{ ext: string, mime: string } | null} ZIP só é XLSX depois que o leitor o abrir. */
export function tipoReal(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 8) return null
  const t = TIPOS.find(([, , bate]) => bate(buffer))
  return t ? { ext: t[0], mime: t[1] } : null
}
