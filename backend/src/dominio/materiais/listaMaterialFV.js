/**
 * Lista de material elétrico do projeto FV — 2026-12-07.
 *
 * PURO. Sai do MESMO modelo elétrico do unifilar e do memorial: cada cabo,
 * disjuntor, fusível e DPS que o diagrama desenha vira um item, na forma do
 * Catálogo Mestre de Materiais (categoria + especificações do template), para
 * o matcher achar o material cadastrado — o mesmo catálogo do EV.
 *
 * Quantidade só quando o modelo a determina (nº de disjuntores, fusíveis).
 * Metragem de cabo depende da obra: vem `null` ("informar"), nunca estimada.
 */

const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const br = (v) => String(v).replace('.', ',')
const polos = (fases) => (Number(fases) === 3 ? '3P' : Number(fases) === 2 ? '2P' : '1P')

/** Isolamento dos cabos (enum do template `cabos`). */
export const ISOLAMENTO = Object.freeze({ CA: '450/750', SOLAR: '1,8kV CC' })

function cabo({ bitola, isolamento, grupo, origem, nota = null, cor = null }) {
  const b = num(bitola)
  if (b === null) return null
  return {
    grupo, origem, nota,
    descricao: `Cabo ${br(b)}mm² ${isolamento === ISOLAMENTO.SOLAR ? 'solar ' : ''}${isolamento}${cor ? ` ${cor}` : ''}`,
    categoria: 'cabos', unidade: 'm', quantidade: null,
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
    grupo, origem, nota, descricao: tipo, categoria: 'protecao_eletrica', unidade: 'un', quantidade,
    especificacoes: [{ chave: 'tipo', valor: tipo, unidade: null }],
  }
}

const disjuntor = (In, fases, opts) => (num(In) === null ? null : protecao(`Disjuntor ${polos(fases)} ${num(In)} A`, opts))

// ─── String ─────────────────────────────────────────────────────────────────

function itensString(m, { rotulo, nInversores = 1, protecaoCC = 'integrada' }) {
  const out = []
  const origem = rotulo
  out.push(cabo({ bitola: m.cabos?.dc?.secao, isolamento: ISOLAMENTO.SOLAR, grupo: 'CC', origem,
    nota: 'Metragem: ida e volta de cada string até o inversor.' }))
  for (const mp of m.mppts ?? []) {
    if (!mp.fusivel?.exigido || num(mp.fusivel.corrente_a) === null) continue
    const tensao = num(mp.vocMax) !== null && mp.vocMax > 1000 ? 1500 : 1000
    out.push(protecao(`Fusível gPV ${mp.fusivel.corrente_a} A ${tensao} V CC`, {
      grupo: 'CC', origem: `${origem} · MPPT ${mp.mppt}`, quantidade: 2 * mp.numStrings * nInversores,
      nota: 'Nos dois polos de cada string.' }))
  }
  if (protecaoCC === 'string_box') {
    out.push({ grupo: 'CC', origem, nota: 'Escolhida no unifilar (proteção CC fora do inversor).', descricao: 'String box',
      categoria: 'quadros_barramentos', unidade: 'un', quantidade: null, especificacoes: [{ chave: 'tipo', valor: 'String box', unidade: null }] })
    const dps = m.protecoes?.dps
    if (dps?.modelo) out.push(protecao(`DPS CC ${dps.modelo.replace(/^DPS DC\s*/i, '')} ${dps.nivel}`.trim(), { grupo: 'CC', origem, nota: `Uc ≥ ${dps.ucMin} V` }))
  }
  out.push(disjuntor(m.protecoes?.djACamp, m.sistema?.fasesAC, { grupo: 'CA', origem, quantidade: nInversores, nota: 'Saída CA de cada inversor.' }))
  out.push(cabo({ bitola: m.cabos?.ac?.secao, isolamento: ISOLAMENTO.CA, grupo: 'CA', origem, nota: 'Metragem: inversor até o quadro.' }))
  if (m.cabos?.aterramento) out.push(cabo({ bitola: m.cabos.aterramento, isolamento: ISOLAMENTO.CA, grupo: 'Aterramento', origem, cor: 'verde/amarelo' }))
  return out
}

// ─── Micro ──────────────────────────────────────────────────────────────────

function itensMicroCC(m, { rotulo }) {
  if (!m.cabos?.dc?.secao) return []
  return [cabo({ bitola: m.cabos.dc.secao, isolamento: ISOLAMENTO.SOLAR, grupo: 'CC', origem: rotulo,
    nota: 'Só se o cabo do módulo não alcançar o micro (extensão).' })]
}

function itensMicroCA(m, { rotulo, ramais = true, geral = true }) {
  const out = []
  for (const r of ramais ? (m.ramais ?? []) : []) {
    const origem = `${rotulo} · ramal ${r.fase ?? '—'}`
    out.push(disjuntor(r.disjuntor_a, 1, { grupo: 'CA', origem, quantidade: 1 }))
    out.push(cabo({ bitola: r.cabo_mm2, isolamento: ISOLAMENTO.CA, grupo: 'CA', origem, nota: 'Metragem: ramal até o quadro.' }))
  }
  const g = m.circuito_geral
  if (geral && g && (m.ramais?.length ?? 0) !== 1) {
    out.push(disjuntor(g.disjuntor_a, m.sistema?.fasesAC, { grupo: 'CA', origem: `${rotulo} · geral`, quantidade: 1 }))
    out.push(cabo({ bitola: g.cabo_mm2, isolamento: ISOLAMENTO.CA, grupo: 'CA', origem: `${rotulo} · geral`, nota: 'Metragem: quadro até o padrão de entrada.' }))
  }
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
    : unifilar?.modelo ? [{ arranjo_id: unifilar.arranjo_id ?? null, rotulo: null, topologia: unifilar.modelo.topologia === 'micro' ? 'micro' : 'string', modelo: unifilar.modelo }]
      : []
  if (!modelos.length) return { itens: [], impedimento: { codigo: 'SEM_MODELO', motivo: 'O projeto ainda não tem modelo elétrico.' } }

  const arranjos = projeto?.arranjos ?? []
  const protecaoCC = unifilar?.especificacoes?.protecao_cc ?? 'integrada'
  const integrado = unifilar?.modelo_integrado ?? null
  const itens = []
  for (const x of modelos) {
    const arr = arranjos.find((a) => String(a?.id) === String(x.arranjo_id))
    // Equipamento JÁ instalado não se compra de novo.
    if (arr?.tipo === 'existente') continue
    const rotulo = modelos.length > 1 ? (x.rotulo || arr?.rotulo || 'Arranjo') : 'Sistema'
    if (x.topologia === 'micro') {
      itens.push(...itensMicroCC(x.modelo, { rotulo }))
      // Com diagrama integrado: os ramais NOVOS deste arranjo; o geral vem do integrado.
      itens.push(...itensMicroCA(x.modelo, { rotulo, geral: !integrado }))
    } else {
      const nInv = (arr?.inversores ?? []).reduce((s, i) => s + (num(i?.quantidade) ?? 0), 0) || 1
      itens.push(...itensString(x.modelo, { rotulo, nInversores: nInv, protecaoCC }))
    }
  }
  // O circuito geral passa a carregar a instalação inteira (existente + novo).
  if (integrado) itens.push(...itensMicroCA(integrado, { rotulo: 'Sistema completo', ramais: false }))
  return { itens: consolidar(itens), impedimento: null }
}
