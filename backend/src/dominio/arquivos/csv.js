/**
 * Leitor de CSV — P1-COT-LISTA-01. CSV não tem abas: devolve uma só, no mesmo
 * formato do XLSX. Toda célula é texto; quem decide o que é número é a regra da lista.
 */
import { ErroXlsx } from './xlsx.js'

const MAX_LINHAS = 5001
const MAX_COLUNAS = 100

function decodificar(b) {
  if (b.includes(0)) throw new ErroXlsx('CSV_INVALIDO', 'Não consegui ler. Salve como .xlsx ou como CSV UTF-8 e tente outra vez.')
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b) } catch { return new TextDecoder('windows-1252').decode(b) }
}

/** O separador que mais aparece, fora das aspas, nas primeiras linhas. */
function separadorDe(t) {
  const conta = { ';': 0, '\t': 0, ',': 0 }
  let aspas = false
  for (const c of t.slice(0, 5000)) { if (c === '"') aspas = !aspas; else if (!aspas && c in conta) conta[c]++ }
  // Ponto e vírgula ganha da vírgula: em planilha brasileira a vírgula é decimal.
  return conta[';'] ? ';' : conta['\t'] ? '\t' : ','
}

export function lerCsv(buffer) {
  const t = decodificar(buffer).replace(/^\uFEFF/, '')
  const sep = separadorDe(t)
  const linhas = []; let linha = []; let cel = ''; let aspas = false
  const fechaCel = () => { if (linha.length < MAX_COLUNAS) linha.push(cel.trim() || null); cel = '' }
  const fechaLinha = () => {
    fechaCel(); linhas.push(linha); linha = []
    if (linhas.length > MAX_LINHAS) throw new ErroXlsx('CSV_GRANDE', `O arquivo passa de ${MAX_LINHAS - 1} linhas.`)
  }
  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    if (aspas) { if (c !== '"') cel += c; else if (t[i + 1] === '"') { cel += '"'; i++ } else aspas = false }
    else if (c === '"' && cel.trim() === '') { aspas = true; cel = '' }
    else if (c === sep) fechaCel()
    else if (c === '\n') fechaLinha()
    else if (c !== '\r') cel += c
  }
  if (aspas) throw new ErroXlsx('CSV_INVALIDO', 'O CSV tem aspas abertas e não fechadas. Salve de novo e tente outra vez.')
  if (cel || linha.length) fechaLinha()
  if (!linhas.some((l) => l.filter(Boolean).length > 1)) throw new ErroXlsx('CSV_INVALIDO', 'Não achei uma tabela neste arquivo.')
  return { abas: [{ nome: 'CSV', csv: true, linhas }] }
}
