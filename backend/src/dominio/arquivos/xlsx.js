/**
 * Leitor de XLSX — P1-COT-RESP-01. Sem dependência: um XLSX é um ZIP de XML, e o
 * Node já descompacta. Lê só valores (texto, número, data); não executa fórmula,
 * não segue link, não abre objeto embutido. Recusa macro. Tudo com teto, porque
 * o arquivo vem de fora.
 *
 * Célula: string | number | { data: 'AAAA-MM-DD' } | { erro: string } | null.
 */
import { inflateRawSync } from 'node:zlib'

const MAX_DESCOMPACTADO = 60 * 1024 * 1024
const MAX_ENTRADAS = 2000
const MAX_LINHAS = 5000
const MAX_COLUNAS = 100
const MAX_ABAS = 30

export class ErroXlsx extends Error { constructor(codigo, msg) { super(msg); this.codigo = codigo } }
const invalido = () => new ErroXlsx('XLSX_INVALIDO', 'Não consegui abrir a planilha. Salve de novo como .xlsx e tente outra vez.')

function indiceDoZip(b) {
  let fim = -1
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (b.readUInt32LE(i) === 0x06054b50) { fim = i; break }
  if (fim < 0) throw invalido()
  const n = b.readUInt16LE(fim + 10)
  let p = b.readUInt32LE(fim + 16)
  if (n > MAX_ENTRADAS) throw invalido()
  const mapa = new Map()
  for (let i = 0; i < n; i++) {
    if (p + 46 > b.length || b.readUInt32LE(p) !== 0x02014b50) throw invalido()
    const nome = b.toString('utf8', p + 46, p + 46 + b.readUInt16LE(p + 28))
    mapa.set(nome.replace(/\\/g, '/').replace(/^\//, ''), { metodo: b.readUInt16LE(p + 10), cifrado: b.readUInt16LE(p + 8) & 1, tam: b.readUInt32LE(p + 20), local: b.readUInt32LE(p + 42) })
    p += 46 + b.readUInt16LE(p + 28) + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32)
  }
  return mapa
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const ponto = (n) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '')
const desfazer = (s) => s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|amp|lt|gt|quot|apos);/gi, (_, e) => (e[0] !== '#' ? ENT[e.toLowerCase()] : ponto(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10))))
const atributo = (tag, nome) => { const m = new RegExp(`(?:^|\\s)${nome}\\s*=\\s*"([^"]*)"`).exec(tag); return m ? desfazer(m[1]) : null }

/** Conteúdo de cada <nome …>…</nome>, por busca simples: XML de tamanho hostil não trava. */
function* blocos(xml, nome) {
  const abre = new RegExp(`<(?:\\w+:)?${nome}(?=[\\s/>])([^>]*)>`, 'g')
  for (let m; (m = abre.exec(xml));) {
    if (m[1].endsWith('/')) { yield { tag: m[1].slice(0, -1), corpo: '' }; continue }
    const prefixo = /^<(\w+:)?/.exec(m[0])[1] ?? ''
    const fim = xml.indexOf(`</${prefixo}${nome}>`, abre.lastIndex)
    if (fim < 0) return
    yield { tag: m[1], corpo: xml.slice(abre.lastIndex, fim) }
    abre.lastIndex = fim
  }
}
const textoDe = (xml) => { let s = ''; for (const t of blocos(xml.replace(/<(?:\w+:)?rPh[\s>][\s\S]*?<\/(?:\w+:)?rPh>/g, ''), 't')) s += desfazer(t.corpo); return s }

/** Formatos de data embutidos no Excel e os escritos com dia/mês/ano. */
function estilosDeData(xml) {
  const proprios = new Map()
  for (const f of blocos(xml, 'numFmt')) proprios.set(atributo(f.tag, 'numFmtId'), atributo(f.tag, 'formatCode') ?? '')
  const data = (id) => (proprios.has(id) ? /[dy]/i.test(proprios.get(id).replace(/"[^"]*"|\[[^\]]*\]|\\./g, '')) : (+id >= 14 && +id <= 17) || +id === 22)
  const [xfs] = blocos(xml, 'cellXfs')
  return xfs ? [...blocos(xfs.corpo, 'xf')].map((x) => data(atributo(x.tag, 'numFmtId') ?? '0')) : []
}
const serialParaData = (n, base1904) => new Date(Math.round((n + (base1904 ? 1462 : 0) - 25569) * 86400000)).toISOString().slice(0, 10)
const coluna = (ref) => [...(/^[A-Z]{1,3}/.exec(ref ?? '')?.[0] ?? '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1

export function lerXlsx(buffer) {
  let indice
  try { indice = indiceDoZip(buffer) } catch (e) { throw e instanceof ErroXlsx ? e : invalido() }
  const nomes = [...indice.keys()]
  if (nomes.some((n) => /vbaProject|macrosheets\/|activeX/i.test(n))) throw new ErroXlsx('COM_MACRO', 'A planilha tem macro e não é aceita. Salve como .xlsx comum, sem macro.')
  let gasto = 0
  const ler = (nome) => {
    const e = indice.get(nome)
    if (!e) return null
    if (e.cifrado || e.local + 30 > buffer.length) throw invalido()
    const ini = e.local + 30 + buffer.readUInt16LE(e.local + 26) + buffer.readUInt16LE(e.local + 28)
    const bruto = buffer.subarray(ini, ini + e.tam)
    let dados
    try { dados = e.metodo === 0 ? bruto : inflateRawSync(bruto, { maxOutputLength: MAX_DESCOMPACTADO - gasto }) } catch { throw new ErroXlsx('XLSX_GRANDE', 'A planilha é grande demais ou está danificada.') }
    gasto += dados.length
    if (gasto >= MAX_DESCOMPACTADO) throw new ErroXlsx('XLSX_GRANDE', 'A planilha é grande demais.')
    return dados.toString('utf8')
  }
  const tipos = ler('[Content_Types].xml')
  const pasta = ler('xl/workbook.xml')
  if (!tipos || !pasta) throw invalido()
  if (/macroEnabled/i.test(tipos)) throw new ErroXlsx('COM_MACRO', 'A planilha tem macro e não é aceita. Salve como .xlsx comum, sem macro.')
  const alvos = new Map([...blocos(ler('xl/_rels/workbook.xml.rels') ?? '', 'Relationship')].map((r) => [atributo(r.tag, 'Id'), atributo(r.tag, 'Target')]))
  const textos = [...blocos(ler('xl/sharedStrings.xml') ?? '', 'si')].map((s) => textoDe(s.corpo))
  const ehData = estilosDeData(ler('xl/styles.xml') ?? '')
  const base1904 = /date1904\s*=\s*"(1|true)"/i.test(pasta)

  const abas = []
  for (const s of blocos(pasta, 'sheet')) {
    if (abas.length >= MAX_ABAS) break
    if ((atributo(s.tag, 'state') ?? 'visible') !== 'visible') continue
    const alvo = alvos.get(atributo(s.tag, '(?:\\w+:)id'))
    const xml = alvo ? ler(alvo.startsWith('/') ? alvo.slice(1) : `xl/${alvo.replace(/^\.\//, '')}`) : null
    if (xml === null) continue
    const linhas = []
    for (const l of blocos(xml, 'row')) {
      const numero = Number(atributo(l.tag, 'r') ?? linhas.length + 1)
      if (!(numero >= 1) || numero > MAX_LINHAS) throw new ErroXlsx('XLSX_GRANDE', `A aba "${atributo(s.tag, 'name')}" passa de ${MAX_LINHAS} linhas.`)
      const cels = []
      for (const c of blocos(l.corpo, 'c')) {
        const ref = atributo(c.tag, 'r')
        const col = ref ? coluna(ref) : cels.length
        if (col < 0 || col >= MAX_COLUNAS) continue
        const t = atributo(c.tag, 't')
        const [v] = blocos(c.corpo, 'v')
        const bruto = v ? desfazer(v.corpo) : null
        let valor = null
        if (t === 'inlineStr') valor = textoDe(c.corpo)
        else if (t === 'e') valor = { erro: `a célula mostra ${bruto ?? 'erro'}` }
        else if (bruto === null || bruto === '') valor = /<(?:\w+:)?f[\s/>]/.test(c.corpo) ? { erro: 'fórmula sem resultado salvo' } : null
        else if (t === 's') valor = textos[Number(bruto)] ?? null
        else if (t === 'str') valor = bruto
        else if (t === 'b') valor = bruto === '1' ? 'sim' : 'não'
        else if (t === 'd') valor = { data: bruto.slice(0, 10) }
        else {
          const n = Number(bruto)
          valor = !Number.isFinite(n) ? null : ehData[Number(atributo(c.tag, 's') ?? 0)] && n > 0 && n < 2958466 ? { data: serialParaData(n, base1904) } : n
        }
        while (cels.length < col) cels.push(null)
        cels[col] = typeof valor === 'string' ? valor.trim() || null : valor
      }
      while (linhas.length < numero - 1) linhas.push([])
      linhas[numero - 1] = cels
    }
    abas.push({ nome: atributo(s.tag, 'name') ?? `Aba ${abas.length + 1}`, linhas })
  }
  if (!abas.length) throw invalido()
  return { abas }
}

/** Célula → texto em pt-BR, para leitura corrida e prévia. */
export function textoDaCelula(c) {
  if (c === null || c === undefined) return ''
  if (typeof c === 'number') return (Number.isInteger(c) ? String(c) : String(Math.round(c * 1e6) / 1e6)).replace('.', ',')
  if (typeof c === 'object') return c.data ? c.data.split('-').reverse().join('/') : ''
  return c.replace(/\s+/g, ' ')
}
