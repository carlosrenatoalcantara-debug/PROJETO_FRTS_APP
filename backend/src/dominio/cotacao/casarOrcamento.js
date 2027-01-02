/**
 * Liga cada linha do orçamento da loja a um item pedido — PURO (2027-01-02).
 *
 * É só SUGESTÃO: a pessoa confere antes de gravar. Casa pela família (cabo,
 * disjuntor, curva…) e pelas medidas escritas; medida que contradiz o pedido
 * vira "diferente", medida que falta vira "conferir". Item sem linha = FALTOU.
 */
const limpo = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[²]/g, '2').replace(/[“”″]/g, '"').toLowerCase()
const n = (t) => Number(String(t).replace(',', '.'))

// A família é a da palavra que aparece PRIMEIRO ("parafuso para bucha" é parafuso).
const FAMILIAS = [
  ['prensa_cabo', /prensa.?cabo/], ['cabo', /\bcabo\b|\bfio\b/], ['disjuntor', /disjuntor/], ['dps', /\bdps\b|protetor de surto/], ['fusivel', /fusivel/],
  ['eletrocalha', /eletrocalha/], ['sealtubo', /sealtub|corrugad/], ['eletroduto', /eletroduto/], ['curva', /\bcurva\b/], ['luva', /\bluva\b/],
  ['abracadeira', /abracadeira/], ['bucha', /\bbucha\b/],
  // Estrutura de fixação dos módulos: cada parafuso e cada terminal é uma peça diferente.
  ['parafuso_martelo', /parafuso\D{0,12}martelo/], ['parafuso_estrutural', /parafuso.{0,4}estrutural/], ['parafuso', /parafuso/],
  ['grampo_intermediario', /(terminal|grampo) intermed/], ['grampo_final', /(terminal|grampo) final/], ['emenda', /\bemenda\b|\bjuncao\b/],
  ['perfil', /\bperfil\b/], ['porca', /\bporca\b/], ['gancho', /\bgancho\b/], ['string_box', /string.?box/],
  ['pente', /barramento pente/], ['barra_terra', /barra(mento)?\b.{0,12}(aterr|terra|neutro)/], ['quadro', /\bquadro\b|\bqdc\b|centro de distrib/],
  ['haste', /\bhaste\b/], ['fita', /\bfita\b/], ['terminal', /\bterminal\b/], ['conector', /conector/], ['tomada', /tomada/], ['canaleta', /canaleta/],
]
const familia = (t) => FAMILIAS.map(([f, re]) => [f, t.search(re)]).filter(([, i]) => i >= 0).sort((a, b) => a[1] - b[1])[0]?.[0] ?? null

const CORES = [['verde', /\bverde|\bvd\b/], ['azul', /\bazul\b|\baz\b/], ['preto', /\bpret[oa]\b|\bpt\b/], ['vermelho', /vermelh|\bvm\b/], ['branco', /\bbranc[oa]\b|\bbr\b/]]
const DN = { 20: '1/2', 25: '3/4', 32: '1', 40: '1 1/4', 50: '1 1/2', 60: '2' }

function diametro(t) {
  const p = /(\d)[ .](\d\/\d)|(\d\/\d)|(\d{1,2})"/.exec(t)
  if (p) return p[1] ? `${p[1]} ${p[2]}` : p[3] ?? p[4]
  const mm = /\b(20|25|32|40|50|60)\s?mm/.exec(t)
  return mm ? DN[mm[1]] : null
}

export function medidas(texto) {
  const t = limpo(texto)
  const f = familia(t)
  const m = { familia: f, cor: CORES.find(([, re]) => re.test(t))?.[0] ?? null }
  if (f === 'cabo') {
    const multi = /\b(\d)\s?x\s?(\d+(?:[.,]\d+)?)/.exec(t)
    const b = multi ? multi[2] : (/(\d+(?:[.,]\d+)?)\s*\.?\s*mm/.exec(t)?.[1] ?? /\bcabo\D*?(\d+(?:[.,]\d+)?)\b/.exec(t)?.[1])
    m.bitola = b ? n(b) : null
    m.vias = multi ? Number(multi[1]) : 1
    m.aluminio = /alumin|\bal\b/.test(t)
    m.solar = /solar|1,8\s?kv/.test(t)
    m.kv1 = /0[.,]6\s?\/\s?1|\b1\s?kv/.test(t)
  } else if (f === 'disjuntor' || f === 'fusivel') {
    const a = /(\d+(?:[.,]\d+)?)\s?a\b/.exec(t)
    m.corrente = a ? n(a[1]) : null
    const p = /\b([1-4])\s?p/.exec(t)
    m.polos = p ? Number(p[1]) : /monopolar/.test(t) ? 1 : /bipolar/.test(t) ? 2 : /tripolar/.test(t) ? 3 : null
  } else if (f === 'dps') {
    const v = /(\d{3,4})\s?v/.exec(t)
    m.tensao = v ? Number(v[1]) : null
  } else if (['eletroduto', 'curva', 'luva', 'abracadeira', 'sealtubo', 'prensa_cabo'].includes(f)) m.diametro = diametro(t)
  else if (f === 'quadro') {
    const q = /(\d{1,2})\s?(?:posic|din|disj|mod)/.exec(t)
    m.posicoes = q ? Number(q[1]) : null
  } else if (f === 'bucha') {
    const b = /(?:\bd|\bs|\bn)0?(\d{1,2})\b|\b(\d{1,2})\s?mm/.exec(t)
    m.diametro = b ? String(Number(b[1] ?? b[2])) : null
  }
  return m
}

/** Diferenças entre o pedido e a linha da loja. `null` = famílias diferentes. */
export function comparar(pedido, loja) {
  const a = medidas(pedido); const b = medidas(loja)
  // Item acrescentado à mão que o app não conhece: só pela semelhança do nome, sempre para conferir.
  if (!a.familia) {
    const palavras = limpo(pedido).split(/[^a-z0-9]+/).filter((w) => w.length > 2)
    const tem = new Set(limpo(loja).split(/[^a-z0-9]+/))
    const iguais = palavras.filter((w) => tem.has(w)).length
    return palavras.length && iguais / palavras.length >= 0.6 ? { difere: [], conferir: ['confira se é o mesmo produto'], perigo: false, nota: 5 } : null
  }
  if (a.familia !== b.familia) return null
  const difere = []; const conferir = []
  const ver = (k, nome, un = '') => {
    if (a[k] == null) return
    if (b[k] == null) conferir.push(`a loja não escreveu ${nome} (pedido: ${a[k]}${un})`)
    else if (a[k] !== b[k]) difere.push(`${nome}: pediu ${a[k]}${un}, a loja cotou ${b[k]}${un}`)
  }
  ver('bitola', 'a bitola', ' mm²'); ver('corrente', 'a corrente', ' A'); ver('polos', 'os polos'); ver('tensao', 'a tensão', ' V'); ver('diametro', 'o diâmetro')
  if (a.familia === 'cabo') {
    if (a.vias !== b.vias) difere.push(`nº de vias: pediu ${a.vias}, a loja cotou ${b.vias}`)
    if (!a.aluminio && b.aluminio) difere.push('a loja cotou alumínio, o pedido é cobre')
    if (a.solar !== b.solar) difere.push(a.solar ? 'o pedido é cabo solar' : 'a loja cotou cabo solar')
    if (a.kv1 && !b.kv1) conferir.push('o pedido é cabo de 1 kV e a loja não escreveu a isolação')
    if (a.cor && b.cor && a.cor !== b.cor) difere.push(`cor: pediu ${a.cor}, a loja cotou ${b.cor}`)
  }
  if (a.posicoes != null) {
    if (b.posicoes == null) conferir.push(`a loja não escreveu as posições do quadro (pedido: ${a.posicoes})`)
    else if (b.posicoes < a.posicoes) difere.push(`quadro menor: pediu ${a.posicoes} posições, a loja cotou ${b.posicoes}`)
  }
  // Família sem medida no pedido ("Curva PVC 90°", parafuso): a pessoa olha.
  const medida = ['bitola', 'corrente', 'tensao', 'diametro', 'posicoes'].some((k) => a[k] != null)
  if (!medida) conferir.push('confira se o tamanho serve')
  const corExata = a.cor && a.cor === b.cor ? 1 : 0
  const terraSemPedir = a.familia === 'cabo' && !a.cor && b.cor === 'verde' ? 1 : 0
  // Cabo de outra bitola ou proteção de outra corrente nunca é sugerido: a pessoa liga à mão, vendo o aviso.
  const perigo = (a.bitola != null && b.bitola != null && a.bitola !== b.bitola) || (a.corrente != null && b.corrente != null && a.corrente !== b.corrente)
  return { difere, conferir, perigo, nota: 10 - 4 * difere.length - conferir.length + corExata - terraSemPedir }
}

const GRUPO_UN = { M: 'm', MT: 'm', MTS: 'm', KG: 'kg', L: 'l', LT: 'l', M2: 'm2', RL: 'rolo', ROLO: 'rolo', CX: 'cx', CT: 'cento', CENTO: 'cento', PR: 'par', PAR: 'par', JG: 'jogo', JOGO: 'jogo', SC: 'saco' }
/** Peça, barra e vara são a mesma coisa para a loja. */
const grupoUn = (u) => (u == null ? null : GRUPO_UN[String(u).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim()] ?? 'un')

/** Preço na unidade do pedido. Só converte com medida ESCRITA ("ROLO 100M"). */
export function precoNaUnidade(linha, unidadePedida) {
  const de = grupoUn(linha.unidade); const para = grupoUn(unidadePedida)
  if (!para || de === para) return { valor: linha.valor_unitario, quantidade: linha.quantidade, aviso: null }
  if (para === 'm') {
    const m = /(?:c\/|com|rolo|x)\s*(?:de\s*)?(\d{2,4})\s?(?:m|mt|mts|metros)\b/i.exec(linha.descricao)
    if (m) return { valor: linha.valor_unitario / Number(m[1]), quantidade: linha.quantidade * Number(m[1]), aviso: `${linha.unidade} de ${m[1]} m: preço dividido por metro` }
    return { valor: null, quantidade: null, aviso: `a loja vende por ${linha.unidade} e não escreveu quantos metros tem: pergunte e digite o preço por metro` }
  }
  return { valor: null, quantidade: null, aviso: `a loja cotou por ${linha.unidade} e o pedido é por ${unidadePedida}: digite o preço na unidade do pedido` }
}

/** Sugestão de um item a partir das linhas escolhidas (média pela quantidade). */
export function sugestaoDoItem(item, linhas) {
  const avisos = []
  let soma = 0; let qtd = 0; let semPreco = false
  for (const l of linhas) {
    const p = precoNaUnidade(l, item.unidade)
    if (p.aviso) avisos.push(p.aviso)
    if (p.valor === null) { semPreco = true; continue }
    soma += p.valor * p.quantidade; qtd += p.quantidade
    if (!l.confere) avisos.push('a conta da linha não fechou: confira o preço no papel')
  }
  if (!semPreco && item.quantidade != null && qtd + 1e-6 < item.quantidade) avisos.push(`a loja cotou ${qtd} e você pediu ${item.quantidade}`)
  return { valor_unitario: semPreco || !qtd ? null : Math.round((soma / qtd) * 10000) / 10000, quantidade_cotada: semPreco ? null : qtd, avisos: [...new Set(avisos)] }
}

/**
 * @param {Array<{id, descricao, unidade, quantidade}>} itens pedidos
 * @param {Array} linhas de `lerOrcamento`
 */
export function casarOrcamento(itens, linhas) {
  const pares = []
  for (const it of itens) for (const l of linhas) { const c = comparar(it.descricao, l.descricao); if (c && !c.perigo && c.difere.length <= 1) pares.push({ it, l, c }) }
  pares.sort((a, b) => b.c.nota - a.c.nota)
  const doItem = new Map(); const usadas = new Set()
  for (const p of pares) {
    if (usadas.has(p.l.n)) continue
    const ja = doItem.get(p.it.id)
    // Mesmo material em mais de uma linha (fase preta + neutro azul) soma; opção pior fica de sobra.
    if (ja && !(ja[0].c.difere.length === 0 && p.c.difere.length === 0 && ja[0].c.nota === p.c.nota && p.it.unidade === 'm')) continue
    // A linha que serve igualmente a outro item ainda vazio vai para ele.
    if (ja && pares.some((q) => q.l.n === p.l.n && !doItem.has(q.it.id) && q.c.difere.length === 0)) continue
    doItem.set(p.it.id, [...(ja ?? []), p]); usadas.add(p.l.n)
  }
  const resultado = itens.map((it) => {
    const ps = doItem.get(it.id)
    if (!ps) return { id: it.id, situacao: 'faltou', linhas: [], valor_unitario: null, quantidade_cotada: null, motivos: [], alternativa: false }
    const s = sugestaoDoItem(it, ps.map((p) => p.l))
    const difere = [...new Set(ps.flatMap((p) => p.c.difere))]
    const motivos = [...difere, ...new Set(ps.flatMap((p) => p.c.conferir)), ...s.avisos]
    return { id: it.id, situacao: difere.length ? 'diferente' : motivos.length ? 'conferir' : 'certo', linhas: ps.map((p) => p.l.n),
      valor_unitario: s.valor_unitario, quantidade_cotada: s.quantidade_cotada, motivos, alternativa: difere.length > 0 }
  })
  // Para a pessoa trocar a linha à mão: preço na unidade do pedido e o que difere, de cada par.
  const pares_manuais = Object.fromEntries(itens.map((it) => [it.id, linhas.map((l) => {
    const c = comparar(it.descricao, l.descricao)
    const s = sugestaoDoItem(it, [l])
    return { n: l.n, valor_unitario: s.valor_unitario, quantidade_cotada: s.quantidade_cotada, alternativa: !c || c.difere.length > 0,
      motivos: [...(c ? [...c.difere, ...c.conferir] : ['não parece o mesmo material']), ...s.avisos] }
  })]))
  return {
    pares: pares_manuais,
    itens: resultado,
    sobras: linhas.filter((l) => !usadas.has(l.n)).map((l) => l.n),
    faltaram: resultado.filter((r) => r.situacao === 'faltou').map((r) => r.id),
  }
}
