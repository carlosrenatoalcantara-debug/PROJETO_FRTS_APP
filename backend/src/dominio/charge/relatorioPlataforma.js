/**
 * Forte Charge — leitura dos dois arquivos do Clube Charger (funções puras).
 *   PDF de resultados: nº da recarga, INÍCIO, cliente, kWh, valores, taxa, gestão, repasse.
 *   CSV de recargas:   telefone e hora de TÉRMINO.
 * Leitura incompleta é recusada: os totais do próprio PDF precisam bater com as linhas.
 */
import { chaveNome, dataHoraFortaleza, diaIso, numeroBr, semAcento, somar } from './util.js'

export class ErroArquivo extends Error {
  constructor(mensagem, codigo = 'ARQUIVO_INVALIDO') { super(mensagem); this.codigo = codigo; this.status = 422 }
}

const V = '(-?[\\d.]+,\\d{2})'
const LINHA = new RegExp(
  `(\\d{2}/\\d{2}/\\d{4} \\d{2}:\\d{2})\\s*·\\s*#(\\d+)\\s+((?:(?!#\\d)[\\s\\S]){1,200}?)\\s+([\\d.]+,\\d{2,3})\\s+BRL ${V}\\s+BRL ${V}\\s+BRL ${V}\\s+BRL ${V}\\s+Gestão \\(líquido\\): BRL ${V}`, 'g')
const TOTAL = new RegExp(
  `Total da estação\\s+(\\d+)\\s+recargas?\\s+([\\d.]+,\\d{2,3})\\s+BRL ${V}\\s+BRL ${V}\\s+BRL ${V}\\s+BRL ${V}\\s+Gestão \\(líquido\\): BRL ${V}`, 'g')

/** Tira o cabeçalho repetido das páginas, para uma recarga partida entre duas páginas continuar inteira. */
function semPaginacao(texto) {
  return String(texto).replace(/\r/g, '')
    .replace(/\n*-- \d+ of \d+ --\n+/g, '\n')
    .replace(/^Zee Flow Eletropostos$|^Relatório de recargas e resultados$/gm, '')
    .replace(/^\d{2}\/\d{2}\/\d{4} a \d{2}\/\d{2}\/\d{4} ·.*$/gm, '')
    .replace(/^Gerado em .*Página \d+$/gm, '')
}

export function lerPdfResultados(texto) {
  const periodo = String(texto).match(/(\d{2}\/\d{2}\/\d{4}) a (\d{2}\/\d{2}\/\d{4})/)
  if (!periodo || !/Detalhamento das recargas/.test(texto)) {
    throw new ErroArquivo('Este PDF não é o relatório de recargas e resultados do Clube Charger.')
  }
  if (!/início da recarga/i.test(texto)) {
    throw new ErroArquivo('Gere o PDF com o período contado pelo início da recarga.')
  }
  const t = semPaginacao(texto)
  const detalhe = t.slice(t.indexOf('Detalhamento das recargas'))

  // Cada bloco começa no nome da estação, logo acima do cabeçalho da tabela.
  const marcos = []
  for (const m of detalhe.matchAll(/Data\/hora · Recarga Cliente kWh[\s\S]*?Repasse do Operador/g)) {
    const acima = detalhe.slice(0, m.index).split('\n').map((l) => l.trim()).filter(Boolean)
    let nome = acima.at(-1) ?? ''
    let topo = nome
    if (/^Estação\b/i.test(nome) && acima.length > 1) { topo = acima.at(-2); nome = `${topo} ${nome}` }
    marcos.push({ pos: Math.max(0, detalhe.lastIndexOf(topo, m.index)), fim: m.index + m[0].length, estacao: nome.replace(/\s+/g, ' ') })
  }
  const estacaoEm = (pos) => marcos.filter((m) => m.pos < pos).at(-1)?.estacao ?? null
  // O cabeçalho de página repetido não pode entrar no nome do cliente.
  let corpo = detalhe
  for (const m of [...marcos].reverse()) corpo = corpo.slice(0, m.pos) + ' '.repeat(m.fim - m.pos) + corpo.slice(m.fim)

  const recargas = []
  for (const m of corpo.matchAll(LINHA)) {
    const inicio = dataHoraFortaleza(m[1])
    if (!inicio) throw new ErroArquivo(`Data inválida na recarga #${m[2]}.`)
    recargas.push({
      sessao_id: m[2], estacao: estacaoEm(m.index), inicio, cliente_nome: m[3].replace(/\s+/g, ' ').trim(),
      kwh: numeroBr(m[4]), bruto: numeroBr(m[5]), cupons: numeroBr(m[6]), taxa: numeroBr(m[7]), repasse: numeroBr(m[8]), gestao: numeroBr(m[9]),
    })
  }
  const totais = []
  for (const m of corpo.matchAll(TOTAL)) {
    totais.push({ estacao: estacaoEm(m.index), recargas: Number(m[1]), kwh: numeroBr(m[2]), bruto: numeroBr(m[3]),
      cupons: numeroBr(m[4]), taxa: numeroBr(m[5]), repasse: numeroBr(m[6]), gestao: numeroBr(m[7]) })
  }

  if (!recargas.length || !totais.length) throw new ErroArquivo('Não consegui ler as recargas deste PDF. O modelo do relatório pode ter mudado.')
  const ids = new Set(recargas.map((r) => r.sessao_id))
  if (ids.size !== recargas.length) throw new ErroArquivo('O PDF traz o mesmo número de recarga mais de uma vez.')
  const marcadas = (corpo.match(/#\d+/g) ?? []).length
  const nomes = new Set(recargas.map((r) => r.estacao))
  if (marcadas !== recargas.length || nomes.has(null) || nomes.size !== totais.length) {
    throw new ErroArquivo(`Leitura incompleta do PDF: ${recargas.length} de ${marcadas} recargas. Nada foi importado.`, 'LEITURA_INCOMPLETA')
  }
  for (const tot of totais) {
    const l = recargas.filter((r) => r.estacao === tot.estacao)
    // Cada linha vem arredondada: a soma pode fugir do total oficial em até meio centavo por recarga.
    const folga = 0.005 * l.length + 0.005
    const bate = l.length === tot.recargas
      && Math.abs(somar(l.map((r) => r.kwh), 3) - tot.kwh) <= folga
      && ['bruto', 'cupons', 'taxa', 'repasse', 'gestao'].every((c) => Math.abs(somar(l.map((r) => r[c])) - tot[c]) <= folga)
    if (!bate) throw new ErroArquivo(`Os totais do PDF não batem com as recargas de "${tot.estacao}". Nada foi importado.`, 'TOTAIS_DIVERGENTES')
  }
  return { periodo: { de: diaIso(periodo[1]), ate: diaIso(periodo[2]) }, recargas, totais }
}

function linhaCsv(linha) {
  const campos = []; let atual = ''; let aspas = false
  for (let i = 0; i < linha.length; i++) {
    const c = linha[i]
    if (aspas) { if (c === '"') { if (linha[i + 1] === '"') { atual += '"'; i++ } else aspas = false } else atual += c }
    else if (c === '"') aspas = true
    else if (c === ';') { campos.push(atual); atual = '' }
    else atual += c
  }
  return [...campos, atual].map((s) => s.trim())
}

export function lerCsvRecargas(texto) {
  const linhas = String(texto).replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim())
  const cab = linhaCsv(linhas[0] ?? '').map((c) => semAcento(c).toLowerCase())
  const col = (re) => cab.findIndex((c) => re.test(c))
  const c = { estacao: col(/^estacao/), nome: col(/^usuario/), contato: col(/^telefone/), fim: col(/^data\/hora/),
    conector: col(/^conector/), status: col(/^status/), origem: col(/^origem/), kwh: col(/^energia/), valor: col(/^valor/) }
  if (['estacao', 'nome', 'contato', 'fim', 'kwh', 'valor'].some((k) => c[k] < 0)) {
    throw new ErroArquivo('Este CSV não é a lista de recargas do Clube Charger: faltam colunas.')
  }
  return linhas.slice(1).map((l, i) => {
    const v = linhaCsv(l)
    const r = { linha: i + 2, estacao: v[c.estacao], cliente_nome: v[c.nome], contato: v[c.contato] || null,
      fim: dataHoraFortaleza(v[c.fim]), conector: v[c.conector] || null, status: v[c.status] || null, origem: v[c.origem] || null,
      kwh: numeroBr(v[c.kwh]), bruto: numeroBr(v[c.valor]) }
    if (!r.fim || r.kwh === null || r.bruto === null) throw new ErroArquivo(`Linha ${i + 2} do CSV com data ou número ilegível. Nada foi importado.`)
    return r
  })
}

/** Nomes de estação dos dois arquivos: o CSV e o PDF escrevem com pequenas diferenças. */
export const chaveEstacao = (s) => chaveNome(String(s ?? '').replace(/\s*-?\s*Estação (PRIVADA|PÚBLICA|PUBLICA)\s*$/i, ''))

const LIMITE_MS = 48 * 3600 * 1000
/**
 * Une término e telefone (CSV) às recargas (PDF): mesma estação, nome, kWh e valor,
 * com término depois do início. Só casa quando existe UMA possibilidade; o resto
 * vai para conferência, nunca por palpite.
 */
export function casar(recargas, linhasCsv) {
  const serve = (r, l) => chaveEstacao(r.estacao) === chaveEstacao(l.estacao) && chaveNome(r.cliente_nome) === chaveNome(l.cliente_nome)
    && Math.abs(r.kwh - l.kwh) < 0.0101 && Math.abs(r.bruto - l.bruto) < 0.005
    && l.fim >= r.inicio && l.fim - r.inicio <= LIMITE_MS
  const livresR = new Set(recargas); const livresL = new Set(linhasCsv); const pares = new Map()
  for (let mudou = true; mudou;) {
    mudou = false
    for (const r of [...livresR]) {
      const op = [...livresL].filter((l) => serve(r, l))
      if (op.length !== 1) continue
      if ([...livresR].filter((o) => serve(o, op[0])).length !== 1) continue
      pares.set(r.sessao_id, op[0]); livresR.delete(r); livresL.delete(op[0]); mudou = true
    }
  }
  return {
    pares,
    semCsv: [...livresR].map((r) => ({ sessao_id: r.sessao_id, ambigua: [...livresL].some((l) => serve(r, l)) })),
    semPdf: [...livresL],
  }
}
