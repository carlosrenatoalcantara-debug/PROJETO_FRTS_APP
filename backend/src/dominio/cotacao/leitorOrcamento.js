/**
 * Leitor do orçamento que a loja devolve — domínio PURO (2027-01-02).
 *
 * Entrada: linhas do papel, cada uma com células { x, texto } (PDF digital) ou
 * uma célula só (foto/escaneado lido pelo OCR local). Saída: itens com o preço
 * INDIVIDUAL, conferidos na conta (quantidade × preço = total da linha) e a soma
 * conferida com o total do papel. O que não fecha é avisado, nunca corrigido
 * em silêncio. Nada do cliente (nome, CPF, endereço) sai daqui.
 *
 * Desconto (regra do usuário, 2027-01-02): vale o preço de cada item. Desconto
 * DAQUELE item (Ivanlux: uns têm, outros não) já faz parte do preço. Desconto na
 * COMPRA (Comcel: mesma % em todas as linhas; Alphatronic: só no fim) depende do
 * dia e da forma de pagamento: fica fora do preço e é só informado.
 */
const UNIDADES = 'UND|UNID|UN|PÇ|PC|PCS|MTS|MT|M|VA|VR|BR|BARRA|RL|ROLO|CX|KG|JG|PR|PAR|CT|CENTO|L|LT|SC|KIT|M2'
const N = '\\d{1,3}(?:\\.\\d{3})+,\\d{2,3}|\\d+,\\d{2,3}'
const FIM = /peso\s+(l[ií]q|bruto)|total|observa[cç]|validade|desconto|acr[eé]scimo/i
const r2 = (v) => Math.round(v * 100) / 100
const r4 = (v) => Math.round(v * 10000) / 10000

export const numeroBR = (t) => {
  const s = String(t ?? '').trim()
  if (!/^\d[\d.]*(,\d+)?$/.test(s)) return null
  return Number(s.replace(/\./g, '').replace(',', '.'))
}

/** Arredondamento do preço unitário impresso (meio centavo por unidade). */
const folga = (q) => Math.max(0.02, q * 0.0051)
const fecha = (a, b, q = 1) => Math.abs(a - b) <= folga(q)

/** Linhas de células a partir de pedaços soltos do PDF: [{ x, y, texto }]. */
export function agruparLinhas(pedacos, tolerancia = 2.5) {
  const linhas = []
  for (const p of [...pedacos].filter((q) => q.texto?.trim()).sort((a, b) => a.y - b.y)) {
    const l = linhas.at(-1)
    if (l && p.y - l.y <= tolerancia) l.celulas.push(p)
    else linhas.push({ y: p.y, celulas: [p] })
  }
  return linhas.map((l) => l.celulas.sort((a, b) => a.x - b.x).map((c) => ({ x: c.x, texto: c.texto.replace(/\s+/g, ' ').trim() })))
}

const RE_QTD_ANTES = new RegExp(`^(?:>?\\d{1,3}\\s+)?(\\d{1,7})\\s+(${N})\\s+(?:D\\s+)?(${UNIDADES})\\s+(.+)$`, 'i')
const RE_QTD_DEPOIS = new RegExp(`^(\\d{3,7})\\s+([^\\t]+)\\t(${UNIDADES})\\t(${N})\\t(.+)$`, 'i')

function itemDigital(celulas) {
  const s = celulas.map((c) => c.texto).join('\t')
  let m = RE_QTD_ANTES.exec(s)
  let item
  if (m) item = { codigo: m[1], quantidade: numeroBR(m[2]), unidade: m[3], descricao: m[4].split('\t')[0], resto: m[4] }
  else if ((m = RE_QTD_DEPOIS.exec(s))) item = { codigo: m[1], quantidade: numeroBR(m[4]), unidade: m[3], descricao: m[2], resto: m[5] }
  else return null
  const nums = []
  for (const c of item.resto.split('\t').reverse()) {
    if (!/^(0|[\d.]+,\d{2,3})$/.test(c)) break
    nums.unshift(numeroBR(c))
  }
  if (nums.length < 2 || !(item.quantidade > 0)) return null
  const total = nums.at(-1)
  const q = item.quantidade
  const outros = nums.slice(0, -1)
  const direto = outros.some((u) => fecha(u * q, total, q))
  // Comcel: preço, total bruto, desconto da linha em R$, líquido.
  const comDesconto = outros.length === 3 && fecha(outros[0] * q, outros[1], q) && fecha(outros[1] - outros[2], total)
  // Total da linha antes do desconto, em cada layout.
  const [a, b, c] = outros
  const bruto = comDesconto ? b
    : outros.length === 3 && Math.abs(a - b - c) < 0.011 && fecha(c * q, total, q) ? a * q
      : outros.length === 2 && fecha(b * q, total, q) ? total + a
        : outros.length === 2 && !direto && (fecha(a * q - b, total, q) || fecha((a - b) * q, total, q)) ? a * q : total
  const inicio = celulas.find((c) => c.texto.includes(item.descricao))
  return { ...item, x: inicio?.x ?? null, total, bruto: r2(bruto), descontoNaCompra: comDesconto,
    confere: total > 0 && (direto || comDesconto || bruto !== total) }
}

/** OCR: "40417: 5,000: UN : 2 INTERRUPTOR … : 85365090 : 680101: 15,40: 77,00". A loja sempre imprime centavos: sem vírgula, ela se perdeu na foto. */
function itemOcr(texto) {
  const t = texto.replace(/(\d)[ ]?\/(\d{2})\b(?=\D*$)/, '$1,$2')
  const m = new RegExp(`(\\d{2,7})\\D{1,6}?(\\d{1,3}(?:\\.\\d{3})*[,.]?\\d{3})\\s*[^\\w\\s]*\\s*(${UNIDADES})\\b(.+)$`, 'i').exec(t)
  if (!m) return null
  const q = Number(m[2].replace(/[.,]/g, '')) / 1000
  const cauda = m[4].split(/[\s:;|!]+/).filter((x) => /^[\d.,]*\d[\d.,]*$/.test(x)).slice(-2)
  const valores = (x) => [/^\d{3,}$/.test(x) ? Number(x) / 100 : numeroBR(x)].filter((v) => v !== null && v > 0)
  let achado = null
  if (cauda.length === 2) for (const u of valores(cauda[0])) for (const v of valores(cauda[1])) if (!achado && q > 0 && fecha(u * q, v, q)) achado = { u, v }
  const descricao = m[4].replace(/^[^\wÀ-ú]*(?:à|i)?\s+(?=\S)/i, '').split(/\s+\S{0,3}\s*(?=\d{8}\b)|[:|]\s/)[0].replace(/[^\wÀ-ú)"º°]+$/, '').trim()
  return { codigo: m[1], quantidade: q, unidade: m[3], descricao, x: null, total: achado?.v ?? null, confere: !!achado }
}

const LOJAS = { '07095972': 'Comcel', '02152950': 'Ivanlux', '02162198': 'Alphatronic' }

function cabecalho(textos) {
  const tudo = textos.join('\n')
  const ultimo = (re) => { let v = null; for (const t of textos) { const m = re.exec(t); if (m) v = numeroBR(m[1]) } return v }
  const cnpj = [...tudo.matchAll(/\b(\d{2}\.?\d{3}\.?\d{3})\/?\d{4}-?\d{2}\b/g)].map((m) => LOJAS[m[1].replace(/\D/g, '')]).find(Boolean)
  const data = /(?:emiss[ãa]o|data)\W*(\d{2})\/(\d{2})\/(\d{4})/i.exec(tudo)
  const dias = /validade\W*(\d{1,3})\s*dia/i.exec(tudo)
  const horas = /v[áa]lido por (\d{1,3}) horas/i.exec(tudo)
  return {
    loja: cnpj ?? null,
    numero: /(?:or[çc]amento|n[úu]mero|venda)\s*:\s*(\d{3,})/i.exec(tudo)?.[1] ?? null,
    emitido_em: data ? `${data[3]}-${data[2]}-${data[1]}` : null,
    validade_dias: dias ? Number(dias[1]) : horas ? Math.ceil(Number(horas[1]) / 24) : null,
    frete: ultimo(new RegExp(`frete\\W+(${N})`, 'i')),
    total: ultimo(new RegExp(`(?<!peso\\s)l[ií]quido\\W+(${N})`, 'i'))
      ?? ultimo(new RegExp(`(?:valor\\s*\\W?\\s*total|total\\s+mercadoria)\\W+(${N})`, 'i')),
    percentual: /desconto[^\n]*%/i.test(tudo),
    descontos: textos.filter((t) => /desconto/i.test(t)).flatMap((t) => [...t.matchAll(new RegExp(N, 'g'))].map((m) => numeroBR(m[0]))),
  }
}

/**
 * @param {Array<Array<{x:number|null, texto:string}>>} linhas
 * @param {{ ocr?: boolean }} [op]
 */
export function lerOrcamento(linhas, { ocr = false } = {}) {
  const textos = linhas.map((l) => l.map((c) => c.texto).join('\t'))
  const cab = cabecalho(textos)
  const itens = []
  let naoLidas = 0
  let aberto = null
  linhas.forEach((cels, i) => {
    const it = ocr ? itemOcr(textos[i]) : itemDigital(cels)
    if (it && it.total !== null) { itens.push(it); aberto = it; return }
    if (it || new RegExp(`^(?:>?\\d{1,3}\\s+)?\\d{1,7}\\s+(?:${N})\\s+(?:${UNIDADES})\\s`, 'i').test(textos[i])) { naoLidas++; aberto = null; return }
    if (FIM.test(textos[i])) { aberto = null; return }
    // Descrição que continua na linha de baixo: só o que está na coluna da descrição.
    if (!ocr && aberto?.x != null) {
      const c = cels.find((y) => Math.abs(y.x - aberto.x) <= 3)
      if (c) aberto.descricao += ` ${c.texto}`
    }
  })

  const soma = r2(itens.reduce((s, x) => s + x.total, 0))
  const avisos = []
  let descontoCompra = null
  let falta = null
  // Uns somam o frete no líquido, outros não: serve o que fechar.
  const alvos = cab.total === null ? [] : [cab.total, r2(cab.total - (cab.frete ?? 0))]
  const tol = Math.max(0.05, itens.length * 0.011)
  if (cab.total === null) avisos.push('Não achei o total do orçamento no papel: confira os preços.')
  else if (!alvos.some((a) => Math.abs(soma - a) <= tol)) {
    const alvo = alvos.find((a) => cab.descontos.some((d) => d > 0 && Math.abs(soma - a - d) <= tol))
    if (alvo !== undefined && !naoLidas && alvo > 0) descontoCompra = r2(soma - alvo)
    else {
      falta = r2(cab.total - soma)
      avisos.push(falta > 0
        ? `A soma do que li dá R$ ${soma.toFixed(2).replace('.', ',')}, mas o papel diz R$ ${cab.total.toFixed(2).replace('.', ',')}. Alguma linha não foi lida.`
        : `A soma do que li (R$ ${soma.toFixed(2).replace('.', ',')}) passa do total do papel (R$ ${cab.total.toFixed(2).replace('.', ',')}). Confira os preços.`)
    }
  }
  if (naoLidas) avisos.push(`${naoLidas} linha(s) do papel eu não consegui ler.`)
  // Mesma % em todas as linhas = desconto da compra espalhado nas linhas: volta ao preço do item.
  const taxas = itens.map((x) => ({ t: x.bruto > x.total ? 1 - x.total / x.bruto : 0, erro: 0.011 / (x.bruto || 1) }))
  const media = soma && itens.length ? 1 - soma / itens.reduce((s, x) => s + (x.bruto ?? x.total), 0) : 0
  const espalhado = media > 0.001 && taxas.every((x) => Math.abs(x.t - media) <= x.erro + 0.0006)
    && (itens.length > 1 || itens[0].descontoNaCompra || cab.percentual)
  if (espalhado) descontoCompra = r2((descontoCompra ?? 0) + itens.reduce((s, x) => s + x.bruto - x.total, 0))
  const valorLinha = (x) => (espalhado ? x.bruto : x.total)
  const somaItens = r2(itens.reduce((s, x) => s + valorLinha(x), 0))
  const pct = descontoCompra ? Math.round((descontoCompra / somaItens) * 1000) / 10 : null
  return {
    loja: cab.loja, numero: cab.numero, emitido_em: cab.emitido_em, validade_dias: cab.validade_dias, frete: cab.frete,
    total: cab.total, soma, fecha: cab.total !== null && falta === null, desconto_compra: descontoCompra ? { valor: descontoCompra, percentual: pct } : null, nao_lidas: naoLidas, ocr, avisos,
    linhas: itens.map((x, n) => ({ n, codigo: x.codigo, descricao: x.descricao.replace(/\s+/g, ' ').trim().slice(0, 300), unidade: x.unidade.toUpperCase(),
      quantidade: x.quantidade, valor_unitario: r4(valorLinha(x) / x.quantidade), total: r2(valorLinha(x)), confere: x.confere })),
  }
}
