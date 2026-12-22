/**
 * Lista de material elétrico do projeto FV — 2026-12-07.
 *
 * PURO. Sai do MESMO modelo elétrico do unifilar e do memorial: cada cabo,
 * disjuntor, fusível e DPS que o diagrama desenha vira um item, na forma do
 * Catálogo Mestre de Materiais (categoria + especificações do template), para
 * o matcher achar o material cadastrado — o mesmo catálogo do EV.
 *
 * Quantidade: o que o modelo determina (disjuntores, fusíveis) e, desde
 * 2026-12-08, o PADRÃO DE OBRA da Forte Solar para o resto (regra do usuário):
 *   • cabo CA: 25 m por condutor (cada perna/cor) — ou a distância CA do unifilar;
 *   • cabo solar CC: 2 m por módulo POR COR — vermelho (+) e preto (−) (regra do RT, 2026-12-15);
 *   • eletroduto: 1 barra a cada 3 m de percurso (25 m por circuito);
 *   • fixação: 3 parafusos, 3 buchas e 3 abraçadeiras por eletroduto;
 *   • curva: 1 a cada 3 eletrodutos;
 *   • quadro de sobrepor com posições para os disjuntores + DPS CA;
 *   • DPS CA: 1 por fase; barra de aterramento com conectores.
 * É estimativa de projeto: o instalador ajusta na lista da obra (link).
 *
 * 2026-12-15: com a DISTÂNCIA CA informada no unifilar, o cabo CA do inversor
 * (ou o circuito geral dos micros) e o eletroduto desse percurso usam essa
 * distância por condutor, em vez dos 25 m do padrão.
 */

/** Padrão de obra (2026-12-08). Mudar aqui muda a lista inteira. */
export const PADRAO_OBRA = Object.freeze({
  metros_por_condutor: 25,
  metros_cc_por_modulo: 2,
  metros_por_eletroduto: 3,
  fixacao_por_eletroduto: 3,
  eletrodutos_por_curva: 3,
  posicoes_quadro: [4, 6, 8, 12, 16, 18, 24, 36, 48],
})

const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const br = (v) => String(v).replace('.', ',')
const polos = (fases) => (Number(fases) === 3 ? '3P' : Number(fases) === 2 ? '2P' : '1P')

/** Isolamento dos cabos (enum do template `cabos`). */
export const ISOLAMENTO = Object.freeze({ CA: '450/750', SOLAR: '1,8kV CC' })

/** Distância CA informada no unifilar (m), ou null — vem no modelo (`queda_ca`). */
const distanciaCA = (m) => num(m?.queda_ca?.distancia_m)

/** Percurso de eletroduto: bitola do maior cabo e comprimento (null = padrão). */
const percurso = (bitola, metros = null) => ({ bitola: num(bitola) ?? 0, metros: num(metros) })

function cabo({ bitola, isolamento, grupo, origem, nota = null, cor = null, condutores = null, metros = null }) {
  const b = num(bitola)
  if (b === null) return null
  const n = num(condutores)
  // Cabo solar (CC) vem no kit fotovoltaico: não se compra; o instalador
  // ajusta na lista da obra se sobrar ou faltar (controle do kit).
  const kit = isolamento === ISOLAMENTO.SOLAR
  return {
    grupo, origem, kit,
    nota: kit ? ['Vem no kit fotovoltaico (não comprar).', nota].filter(Boolean).join(' ') : nota,
    descricao: `Cabo ${br(b)}mm² ${isolamento === ISOLAMENTO.SOLAR ? 'solar ' : ''}${isolamento}${cor ? ` ${cor}` : ''}`,
    categoria: 'cabos', unidade: 'm', quantidade: n === null ? null : +(n * (num(metros) ?? PADRAO_OBRA.metros_por_condutor)).toFixed(1),
    especificacoes: [
      { chave: 'bitola_mm2', valor: String(b), unidade: 'mm²' },
      { chave: 'n_condutores', valor: '1', unidade: null },
      { chave: 'tensao_isolamento_v', valor: isolamento, unidade: null },
      { chave: 'material_condutor', valor: 'cobre', unidade: null },
    ],
  }
}

/** Dispositivo de proteção: o template `protecao_eletrica` identifica pelo texto `tipo`. */
function protecao(tipo, { grupo, origem, quantidade = null, nota = null }) {
  return {
    grupo, origem, nota, kit: false, descricao: tipo, categoria: 'protecao_eletrica', unidade: 'un', quantidade,
    especificacoes: [{ chave: 'tipo', valor: tipo, unidade: null }],
  }
}

/** Condutores do circuito CA: fases + neutro. */
const condutoresCA = (fases) => (Number(fases) === 3 ? 4 : Number(fases) === 2 ? 3 : 2)
const coresCA = (fases) => (Number(fases) === 3 ? 'fases preto, vermelho e branco; neutro azul'
  : Number(fases) === 2 ? 'fases preto e vermelho; neutro azul' : 'fase preto; neutro azul')
const notaCabo = (n, quais, metros = null) => (num(metros) === null
  ? `${PADRAO_OBRA.metros_por_condutor} m por condutor × ${n} (${quais}). Ajuste na obra.`
  : `${br(num(metros))} m por condutor (distância CA do unifilar) × ${n} (${quais}).`)

/** Item genérico do catálogo identificado por `tipo`. */
const item = (categoria, tipo, { grupo, origem = 'Instalação', quantidade, unidade = 'un', nota = null }) =>
  ({ grupo, origem, nota, kit: false, descricao: tipo, categoria, unidade, quantidade, especificacoes: [{ chave: 'tipo', valor: tipo, unidade: null }] })

const disjuntor = (In, fases, opts) => (num(In) === null ? null : protecao(`Disjuntor ${polos(fases)} ${num(In)} A`, opts))

// ─── String ─────────────────────────────────────────────────────────────────

function itensString(m, { rotulo, nInversores = 1, protecaoCC = 'integrada', obra }) {
  const out = []
  const origem = rotulo
  const fases = m.sistema?.fasesAC
  const nStrings = (m.mppts ?? []).reduce((s, mp) => s + (num(mp.numStrings) ?? 0), 0) * nInversores
  const nModulos = (m.mppts ?? []).reduce((s, mp) => s + (num(mp.numStrings) ?? 0) * (num(mp.modPorString) ?? 0), 0) * nInversores
  // Cabo solar: 2 m por módulo POR COR — positivo vermelho e negativo preto.
  const porCor = nModulos ? nModulos * PADRAO_OBRA.metros_cc_por_modulo : null
  const solar = cabo({ bitola: m.cabos?.dc?.secao, isolamento: ISOLAMENTO.SOLAR, grupo: 'CC', origem, condutores: nModulos ? 2 : null,
    metros: porCor,
    nota: nModulos
      ? `${PADRAO_OBRA.metros_cc_por_modulo} m por módulo por cor × ${nModulos} módulo(s) (${nStrings} string(s)): ${br(porCor)} m vermelho (+) e ${br(porCor)} m preto (−).`
      : 'Metragem: ida e volta de cada string até o inversor.' })
  out.push(solar)
  for (const mp of m.mppts ?? []) {
    if (!mp.fusivel?.exigido || num(mp.fusivel.corrente_a) === null) continue
    const tensao = num(mp.vocMax) !== null && mp.vocMax > 1000 ? 1500 : 1000
    out.push(protecao(`Fusível gPV ${mp.fusivel.corrente_a} A ${tensao} V CC`, {
      grupo: 'CC', origem: `${origem} · MPPT ${mp.mppt}`, quantidade: 2 * mp.numStrings * nInversores,
      nota: 'Nos dois polos de cada string.' }))
  }
  if (protecaoCC === 'string_box') {
    out.push({ grupo: 'CC', origem, kit: false, nota: 'Escolhida no unifilar (proteção CC fora do inversor).', descricao: 'String box',
      categoria: 'quadros_barramentos', unidade: 'un', quantidade: null, especificacoes: [{ chave: 'tipo', valor: 'String box', unidade: null }] })
    const dps = m.protecoes?.dps
    if (dps?.modelo) out.push(protecao(`DPS CC ${dps.modelo.replace(/^DPS DC\s*/i, '')} ${dps.nivel}`.trim(), { grupo: 'CC', origem, nota: `Uc ≥ ${dps.ucMin} V` }))
  }
  out.push(disjuntor(m.protecoes?.djACamp, fases, { grupo: 'CA', origem, quantidade: nInversores, nota: 'Saída CA de cada inversor.' }))
  const dCA = distanciaCA(m)
  out.push(cabo({ bitola: m.cabos?.ac?.secao, isolamento: ISOLAMENTO.CA, grupo: 'CA', origem, metros: dCA,
    condutores: condutoresCA(fases) * nInversores, nota: notaCabo(condutoresCA(fases) * nInversores, `inversor até o quadro: ${coresCA(fases)}`, dCA) }))
  if (m.cabos?.aterramento) {
    out.push(cabo({ bitola: m.cabos.aterramento, isolamento: ISOLAMENTO.CA, grupo: 'Aterramento', origem, cor: 'verde/amarelo', metros: dCA,
      condutores: nInversores, nota: notaCabo(nInversores, 'terra', dCA) }))
  }
  // Percursos: CC (módulos → inversor) e CA (inversor → quadro), um de cada por inversor.
  // Percurso CC: o comprimento da maior string pela regra de 2 m por módulo.
  const maiorString = Math.max(0, ...(m.mppts ?? []).map((mp) => num(mp.modPorString) ?? 0))
  const metrosCC = maiorString ? maiorString * PADRAO_OBRA.metros_cc_por_modulo : null
  obra.percursos.push(...Array(nInversores).fill(percurso(m.cabos?.dc?.secao, metrosCC)), ...Array(nInversores).fill(percurso(m.cabos?.ac?.secao, dCA)))
  obra.fases = Math.max(obra.fases, Number(fases) || 1)
  return out
}

// ─── Otimizador (2026-12-22) ────────────────────────────────────────────────

/**
 * Material elétrico do arranjo com otimizador. Módulo, inversor e otimizador
 * são do kit (como módulo e inversor no string) — não entram aqui. O modelo já
 * conta todos os inversores (`unidades`, `strings`), então nada se multiplica.
 */
function itensOtimizador(m, { rotulo, protecaoCC = 'integrada', obra }) {
  const out = []
  const origem = rotulo
  const fases = m.sistema?.fasesAC
  const nInv = num(m.inversor?.quantidade) ?? 1
  const nModulos = num(m.resumo?.numPaineis)
  const nStrings = num(m.resumo?.numStrings)
  // Cabo solar: 2 m por módulo POR COR, como no string (o otimizador fica junto ao módulo).
  const porCor = nModulos ? nModulos * PADRAO_OBRA.metros_cc_por_modulo : null
  out.push(cabo({ bitola: m.cabos?.dc?.secao, isolamento: ISOLAMENTO.SOLAR, grupo: 'CC', origem, condutores: nModulos ? 2 : null,
    metros: porCor,
    nota: nModulos
      ? `${PADRAO_OBRA.metros_cc_por_modulo} m por módulo por cor × ${nModulos} módulo(s) (${nStrings} string(s)): ${br(porCor)} m vermelho (+) e ${br(porCor)} m preto (−).`
      : 'Metragem: ida e volta de cada string até o inversor.' }))
  const comFusivel = (m.protecoes?.fusiveis ?? []).filter((f) => f.exigido && num(f.corrente_a) !== null)
  for (const [corrente, strings] of comFusivel.reduce((mp, f) => mp.set(f.corrente_a, (mp.get(f.corrente_a) ?? 0) + f.strings), new Map())) {
    out.push(protecao(`Fusível gPV ${corrente} A 1000 V CC`, { grupo: 'CC', origem, quantidade: 2 * strings, nota: 'Nos dois polos de cada string.' }))
  }
  if (protecaoCC === 'string_box') {
    out.push({ grupo: 'CC', origem, kit: false, nota: 'Escolhida no unifilar (proteção CC fora do inversor).', descricao: 'String box',
      categoria: 'quadros_barramentos', unidade: 'un', quantidade: null, especificacoes: [{ chave: 'tipo', valor: 'String box', unidade: null }] })
    const dps = m.protecoes?.dps
    if (dps?.modelo) out.push(protecao(`DPS CC ${dps.modelo.replace(/^DPS DC\s*/i, '')} ${dps.nivel}`.trim(), { grupo: 'CC', origem, nota: `Uc ≥ ${dps.ucMin} V` }))
  }
  out.push(disjuntor(m.protecoes?.djACamp, fases, { grupo: 'CA', origem, quantidade: nInv, nota: 'Saída CA de cada inversor.' }))
  const dCA = distanciaCA(m)
  out.push(cabo({ bitola: m.cabos?.ac?.secao, isolamento: ISOLAMENTO.CA, grupo: 'CA', origem, metros: dCA,
    condutores: condutoresCA(fases) * nInv, nota: notaCabo(condutoresCA(fases) * nInv, `inversor até o quadro: ${coresCA(fases)}`, dCA) }))
  if (m.cabos?.aterramento) {
    out.push(cabo({ bitola: m.cabos.aterramento, isolamento: ISOLAMENTO.CA, grupo: 'Aterramento', origem, cor: 'verde/amarelo', metros: dCA,
      condutores: nInv, nota: notaCabo(nInv, 'terra', dCA) }))
  }
  const maiorString = Math.max(0, ...(m.strings ?? []).map((s) => num(s.modulos) ?? 0))
  const metrosCC = maiorString ? maiorString * PADRAO_OBRA.metros_cc_por_modulo : null
  obra.percursos.push(...Array(nInv).fill(percurso(m.cabos?.dc?.secao, metrosCC)), ...Array(nInv).fill(percurso(m.cabos?.ac?.secao, dCA)))
  obra.fases = Math.max(obra.fases, Number(fases) || 1)
  return out
}

// ─── Micro ──────────────────────────────────────────────────────────────────

function itensMicroCC(m, { rotulo }) {
  if (!m.cabos?.dc?.secao) return []
  return [cabo({ bitola: m.cabos.dc.secao, isolamento: ISOLAMENTO.SOLAR, grupo: 'CC', origem: rotulo,
    nota: 'Só se o cabo do módulo não alcançar o micro (extensão).' })]
}

function itensMicroCA(m, { rotulo, ramais = true, geral = true, obra }) {
  const out = []
  const terra = (bitola, origem, quais) => cabo({ bitola, isolamento: ISOLAMENTO.CA, grupo: 'Aterramento', origem, cor: 'verde/amarelo',
    condutores: 1, nota: notaCabo(1, quais) })
  for (const r of ramais ? (m.ramais ?? []) : []) {
    const origem = `${rotulo} · ramal ${r.fase ?? '—'}`
    out.push(disjuntor(r.disjuntor_a, 1, { grupo: 'CA', origem, quantidade: 1 }))
    out.push(cabo({ bitola: r.cabo_mm2, isolamento: ISOLAMENTO.CA, grupo: 'CA', origem, condutores: 2,
      nota: notaCabo(2, 'ramal até o quadro: fase preto; neutro azul') }))
    out.push(terra(r.cabo_mm2, origem, 'terra do ramal'))
    obra.percursos.push(percurso(r.cabo_mm2))
  }
  const g = m.circuito_geral
  if (geral && g && (m.ramais?.length ?? 0) !== 1) {
    const fases = m.sistema?.fasesAC
    const dCA = distanciaCA(m)
    out.push(disjuntor(g.disjuntor_a, fases, { grupo: 'CA', origem: `${rotulo} · geral`, quantidade: 1 }))
    out.push(cabo({ bitola: g.cabo_mm2, isolamento: ISOLAMENTO.CA, grupo: 'CA', origem: `${rotulo} · geral`, condutores: condutoresCA(fases), metros: dCA,
      nota: notaCabo(condutoresCA(fases), `quadro até o padrão de entrada: ${coresCA(fases)}`, dCA) }))
    out.push(cabo({ bitola: g.cabo_mm2, isolamento: ISOLAMENTO.CA, grupo: 'Aterramento', origem: `${rotulo} · geral`, cor: 'verde/amarelo',
      condutores: 1, metros: dCA, nota: notaCabo(1, 'terra do circuito geral', dCA) }))
    obra.percursos.push(percurso(g.cabo_mm2, dCA))
  }
  if (ramais || geral) obra.fases = Math.max(obra.fases, Number(m.sistema?.fasesAC) || 1)
  return out
}

/**
 * Infraestrutura pelo padrão de obra: eletroduto, fixação, curva, DPS CA,
 * quadro de sobrepor e barra de aterramento. `percursos` = bitola do maior
 * cabo de cada percurso (define o diâmetro do eletroduto).
 */
export function itensInfraestrutura({ itens, obra, ampliacao = false }) {
  const out = []
  const P = PADRAO_OBRA
  // Percurso: número (bitola, formato antigo) ou { bitola, metros } (metros null = padrão).
  const lista = obra.percursos.map((x) => (typeof x === 'object' && x !== null ? x : { bitola: num(x) ?? 0, metros: null }))
  const barras = (x) => Math.ceil((x.metros ?? P.metros_por_condutor) / P.metros_por_eletroduto)
  const eletroduto = (diam, grupo) => {
    if (!grupo.length) return
    const n = grupo.reduce((s, x) => s + barras(x), 0)
    const medidos = grupo.filter((x) => x.metros !== null)
    out.push(item('conexoes_infraestrutura', `Eletroduto PVC rígido ${diam} (barra 3 m)`, {
      grupo: 'Infraestrutura', quantidade: n,
      nota: medidos.length
        ? `${grupo.length} percurso(s): ${grupo.map((x) => `${br(x.metros ?? P.metros_por_condutor)} m`).join(' + ')} ÷ ${P.metros_por_eletroduto} m por barra (CC: 2 m por módulo da maior string; CA: distância do unifilar ou ${P.metros_por_condutor} m). Ajuste na obra.`
        : `${grupo.length} percurso(s) × ${P.metros_por_condutor} m ÷ ${P.metros_por_eletroduto} m por barra. Ajuste na obra.` }))
  }
  eletroduto('3/4"', lista.filter((x) => x.bitola < 10))
  eletroduto('1"', lista.filter((x) => x.bitola >= 10))
  const nEletrodutos = lista.reduce((s, x) => s + barras(x), 0)
  if (nEletrodutos > 0) {
    const nFix = nEletrodutos * P.fixacao_por_eletroduto
    const notaFix = `${P.fixacao_por_eletroduto} por eletroduto.`
    out.push(item('conexoes_infraestrutura', 'Curva PVC 90°', { grupo: 'Infraestrutura', quantidade: Math.ceil(nEletrodutos / P.eletrodutos_por_curva),
      nota: `1 a cada ${P.eletrodutos_por_curva} eletrodutos (mesmo diâmetro do eletroduto).` }))
    out.push(item('fixacao', 'Abraçadeira para eletroduto', { grupo: 'Infraestrutura', quantidade: nFix, nota: notaFix }))
    out.push(item('fixacao', 'Parafuso para bucha 6 mm', { grupo: 'Infraestrutura', quantidade: nFix, nota: notaFix }))
    out.push(item('fixacao', 'Bucha 6 mm', { grupo: 'Infraestrutura', quantidade: nFix, nota: notaFix }))
  }
  const fases = obra.fases || 1
  const dpsCA = protecao('DPS CA Classe II 275 V', { grupo: 'CA', origem: 'Quadro', quantidade: fases, nota: `1 por fase (${fases}).` })
  out.push(dpsCA)
  // Posições: polos de cada disjuntor CA + 1 por DPS CA.
  const polosDj = itens.filter((i) => /^Disjuntor (\d)P/.test(i.descricao))
    .reduce((s, i) => s + Number(i.descricao.match(/^Disjuntor (\d)P/)[1]) * (num(i.quantidade) ?? 1), 0)
  const posicoes = polosDj + fases
  const tamanho = P.posicoes_quadro.find((t) => t >= posicoes) ?? P.posicoes_quadro.at(-1)
  out.push(item('quadros_barramentos', `Quadro de sobrepor ${tamanho} posições`, { grupo: 'Quadro', quantidade: 1,
    nota: `${posicoes} posição(ões): disjuntores (${polosDj} polo(s)) + DPS CA (${fases}).${ampliacao ? ' Ampliação: confira se o quadro existente tem posições livres.' : ''}` }))
  out.push(item('quadros_barramentos', 'Barra de aterramento com conectores', { grupo: 'Aterramento', quantidade: 1, nota: 'No quadro.' }))
  return out
}

// ─── Montagem ───────────────────────────────────────────────────────────────

// O grupo entra na chave: o cabo de aterramento (verde/amarelo) não se soma ao CA de mesma bitola.
const chaveItem = (it) => `${it.grupo}|${it.categoria}|${it.especificacoes.map((e) => `${e.chave}=${e.valor}`).sort().join(';')}`

/** Junta itens iguais: soma quantidades (null se alguma for "informar") e as origens. */
function consolidar(itens) {
  const mapa = new Map()
  for (const it of itens.filter(Boolean)) {
    const k = chaveItem(it)
    const x = mapa.get(k)
    if (!x) { mapa.set(k, { ...it, chave: k, origens: [it.origem] }); continue }
    x.quantidade = x.quantidade === null || it.quantidade === null ? null : x.quantidade + it.quantidade
    if (!x.origens.includes(it.origem)) x.origens.push(it.origem)
    // Mesmo cabo em circuitos diferentes: cada nota diz de onde vem a sua parte.
    if (it.nota && it.nota !== x.nota) x.nota = x.nota ? `${x.nota} | ${it.nota}` : it.nota
  }
  return [...mapa.values()].map(({ origem: _o, ...r }) => r)
}

/**
 * @param {object} p
 * @param {object} p.projeto   ProjetoFV (para nº de inversores por arranjo)
 * @param {object} p.unifilar  retorno de `gerarUnifilarDoProjeto`
 * @returns {{ itens: Array, impedimento: object|null }}
 */
export function montarListaMaterialFV({ projeto = null, unifilar = null } = {}) {
  if (unifilar?.impedimento) return { itens: [], impedimento: unifilar.impedimento }
  const modelos = Array.isArray(unifilar?.modelos) ? unifilar.modelos
    : unifilar?.modelo ? [{ arranjo_id: unifilar.arranjo_id ?? null, rotulo: null, topologia: ['micro', 'otimizador'].includes(unifilar.modelo.topologia) ? unifilar.modelo.topologia : 'string', modelo: unifilar.modelo }]
      : []
  if (!modelos.length) return { itens: [], impedimento: { codigo: 'SEM_MODELO', motivo: 'O projeto ainda não tem modelo elétrico.' } }

  const arranjos = projeto?.arranjos ?? []
  const protecaoCC = unifilar?.especificacoes?.protecao_cc ?? 'integrada'
  const integrado = unifilar?.modelo_integrado ?? null
  const itens = []
  const obra = { percursos: [], fases: 0 }
  for (const x of modelos) {
    const arr = arranjos.find((a) => String(a?.id) === String(x.arranjo_id))
    // Equipamento JÁ instalado não se compra de novo.
    if (arr?.tipo === 'existente') continue
    const rotulo = modelos.length > 1 ? (x.rotulo || arr?.rotulo || 'Arranjo') : 'Sistema'
    if (x.topologia === 'micro') {
      itens.push(...itensMicroCC(x.modelo, { rotulo }))
      // Com diagrama integrado: os ramais NOVOS deste arranjo; o geral vem do integrado.
      itens.push(...itensMicroCA(x.modelo, { rotulo, geral: !integrado, obra }))
    } else if (x.topologia === 'otimizador') {
      itens.push(...itensOtimizador(x.modelo, { rotulo, protecaoCC, obra }))
    } else {
      const nInv = (arr?.inversores ?? []).reduce((s, i) => s + (num(i?.quantidade) ?? 0), 0) || 1
      itens.push(...itensString(x.modelo, { rotulo, nInversores: nInv, protecaoCC, obra }))
    }
  }
  // O circuito geral passa a carregar a instalação inteira (existente + novo).
  if (integrado) itens.push(...itensMicroCA(integrado, { rotulo: 'Sistema completo', ramais: false, obra }))
  const eletricos = itens.filter(Boolean)
  if (!eletricos.length) return { itens: [], impedimento: null }
  const ampliacao = arranjos.some((a) => a?.tipo === 'existente')
  return { itens: consolidar([...eletricos, ...itensInfraestrutura({ itens: eletricos, obra, ampliacao })]), impedimento: null }
}
