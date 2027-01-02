/**
 * respostaKit.js — o que o distribuidor respondeu ao pedido de kit — P1-COT-RESP-01.
 *
 * Uma RESPOSTA é uma proposta de um kit: equipamentos, o que vem junto, preço,
 * frete, prazo e validade. Ausente é null e aparece como "não informado" — nunca
 * zero, nunca completado. Só vira opção do orçamento depois de aprovada.
 *
 * A tela e o servidor usam ESTAS regras; quem decide é o servidor.
 * Puro: sem React, sem Mongoose, sem I/O.
 */
import { lerNumeroBr } from '../utils/numeroBr.js'
import { TOPOLOGIAS_KIT, nomeDaTopologia } from './cotacaoKit.js'

export const ESTADOS_RESPOSTA = Object.freeze({
  recebida:       'Recebida, na fila de leitura',
  processando:    'Lendo o arquivo…',
  em_conferencia: 'Para você conferir',
  falha_leitura:  'Não consegui ler: digite os dados',
  aprovada:       'Aprovada',
  rejeitada:      'Rejeitada',
})
/** Estados em que os campos podem ser editados. */
export const EDITAVEIS = Object.freeze(['em_conferencia', 'falha_leitura'])

export const INCLUSOS = Object.freeze([['estrutura', 'Estrutura'], ['cabos', 'Cabos'], ['protecoes', 'Proteções']])
export const PRECO_VALE_DIAS = 30
const MAX_ITENS = 6

const texto = (v, max = 120) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) || null : null)
const br = (n, casas = 2) => n.toLocaleString('pt-BR', { maximumFractionDigits: casas })
export const reais = (n) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const r2 = (n) => Math.round(n * 100) / 100

export const PROPOSTA_VAZIA = Object.freeze({
  topologia: null, modulos: [], inversores: [], estrutura: null, cabos: null, protecoes: null,
  kwp_informado: null, valor_kit: null, frete: null, total: null, valor_avista: null, prazo_dias: null, validade_em: null, emitido_em: null,
  numero: null, observacao: null,
})

/** "AAAA-MM-DD" que existe no calendário. */
export function dataValida(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v ?? ''))
  if (!m || Number(m[1]) < 2000 || Number(m[1]) > 2100) return false
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))
  return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3]
}
/** Dia de hoje em Fortaleza, "AAAA-MM-DD". */
export const hojeEmFortaleza = (agora = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Fortaleza', year: 'numeric', month: '2-digit', day: '2-digit' }).format(agora)
export function somarDias(iso, dias) {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + dias)
  return d.toISOString().slice(0, 10)
}

/**
 * Campos da tela (ou da leitura) → proposta com tipos certos.
 * @returns {{ dados: object, erros: string[] }} número que não dá para entender é erro, não palpite.
 */
export function normalizarProposta(entrada) {
  const d = entrada && typeof entrada === 'object' ? entrada : {}
  const erros = []
  const num = (v, nome, { min = 0, max = 1e8, inteiro = false, acimaDeZero = false } = {}) => {
    const n = lerNumeroBr(v)
    if (n === null) return null
    if (Number.isNaN(n)) { erros.push(`${nome}: escreva só o número, com vírgula nos centavos (ex.: 12500 ou 12.500,00).`); return null }
    if (n < min || n > max || (acimaDeZero && n === 0) || (inteiro && !Number.isInteger(n))) { erros.push(`${nome}: valor fora do esperado.`); return null }
    return n
  }
  const data = (v, nome) => {
    if (v === null || v === undefined || v === '') return null
    if (!dataValida(v)) { erros.push(`${nome}: data inválida.`); return null }
    return String(v)
  }
  const id = (v) => (/^[a-f0-9]{24}$/i.test(String(v ?? '')) ? String(v) : null)
  const itens = (lista, nome, potencia) => (Array.isArray(lista) ? lista.slice(0, MAX_ITENS) : []).map((i, n) => {
    const rot = lista.length > 1 ? `${nome} ${n + 1}` : nome
    return {
      marca: texto(i?.marca, 60), modelo: texto(i?.modelo, 80), ...potencia(i, rot),
      quantidade: num(i?.quantidade, `Quantidade de ${rot.toLowerCase()}`, { max: 5000, inteiro: true, acimaDeZero: true }), equipamento_id: id(i?.equipamento_id),
    }
  }).filter((i) => Object.values(i).some((x) => x !== null))
  const sn = (v) => (v === true || v === false ? v : null)
  const dados = {
    topologia: TOPOLOGIAS_KIT.some((t) => t.valor === d.topologia) ? d.topologia : null,
    modulos: itens(d.modulos, 'Módulo', (i, r) => ({ potencia_wp: num(i?.potencia_wp, `Potência do ${r.toLowerCase()} (W)`, { min: 50, max: 1500 }) })),
    inversores: itens(d.inversores, 'Inversor', (i, r) => ({ potencia_kw: num(i?.potencia_kw, `Potência do ${r.toLowerCase()} (kW)`, { max: 5000, acimaDeZero: true }) })),
    estrutura: sn(d.estrutura), cabos: sn(d.cabos), protecoes: sn(d.protecoes),
    kwp_informado: num(d.kwp_informado, 'Potência do kit (kWp)', { max: 100000, acimaDeZero: true }),
    valor_kit: num(d.valor_kit, 'Valor do kit', { acimaDeZero: true }),
    frete: num(d.frete, 'Frete'),
    total: num(d.total, 'Total', { acimaDeZero: true }),
    valor_avista: num(d.valor_avista, 'Total à vista', { acimaDeZero: true }),
    prazo_dias: num(d.prazo_dias, 'Prazo', { max: 365, inteiro: true }),
    validade_em: data(d.validade_em, 'Validade'), emitido_em: data(d.emitido_em, 'Emissão'),
    numero: texto(d.numero, 40), observacao: texto(d.observacao, 500),
  }
  return { dados, erros: [...new Set(erros)] }
}

/** Contas da proposta. Falta um número, a conta é null. */
export function contasDaProposta(dados) {
  const m = dados?.modulos ?? []
  const completo = m.length > 0 && m.every((x) => x.quantidade && x.potencia_wp)
  const kwp = completo ? Math.round(m.reduce((s, x) => s + x.quantidade * x.potencia_wp, 0)) / 1000 : null
  const { valor_kit: kit = null, frete = null, total = null, valor_avista: avista = null } = dados ?? {}
  // A prazo (preço de tabela): o total do papel; sem ele, kit + frete; sem o frete, o kit.
  const prazo = total ?? (kit !== null ? r2(kit + (frete ?? 0)) : null)
  const valor = prazo ?? avista
  const porWp = (v) => (v !== null && kwp ? r2(v / (kwp * 1000)) : null)
  return {
    kwp, valor, prazo, avista,
    frete_em_aberto: frete === null,
    r_wp: porWp(valor),
    r_wp_avista: porWp(avista),
    faltantes: INCLUSOS.filter(([k]) => dados?.[k] === false).map(([, r]) => r),
    nao_informados: INCLUSOS.filter(([k]) => (dados?.[k] ?? null) === null).map(([, r]) => r),
  }
}

/** O que impede aprovar: sem isto não há como virar opção do orçamento. */
export function faltaParaAprovar(dados) {
  const d = dados ?? PROPOSTA_VAZIA
  const falta = []
  if (!d.topologia) falta.push('Diga se o kit é string ou microinversor.')
  if (!d.modulos?.length || d.modulos.some((m) => !m.marca || !m.modelo || !m.potencia_wp || !m.quantidade)) falta.push('Módulo: marca, modelo, potência e quantidade.')
  if (!d.inversores?.length || d.inversores.some((i) => !i.marca || !i.modelo || !i.quantidade)) falta.push('Inversor: marca, modelo e quantidade.')
  if (contasDaProposta(d).valor === null) falta.push('Preço: o valor do kit, o total ou o preço à vista.')
  return falta
}

/** Avisos da conferência. Não impedem: quem decide é a pessoa. */
export function avisosDaProposta(dados, pedido = null) {
  const d = dados ?? PROPOSTA_VAZIA
  const c = contasDaProposta(d)
  const a = []
  if (c.kwp !== null && d.kwp_informado !== null && Math.abs(c.kwp - d.kwp_informado) > Math.max(0.02, c.kwp * 0.002)) {
    a.push(`Os módulos somam ${br(c.kwp)} kWp, mas o distribuidor escreveu ${br(d.kwp_informado)} kWp.`)
  }
  if (d.valor_kit !== null && d.frete !== null && d.total !== null && Math.abs(d.valor_kit + d.frete - d.total) > 0.05) {
    a.push(`Kit + frete dá ${reais(r2(d.valor_kit + d.frete))}, mas o total é ${reais(d.total)}.`)
  }
  if (c.avista !== null && c.prazo !== null && c.avista > c.prazo) a.push(`O preço à vista (${reais(c.avista)}) está maior que o a prazo (${reais(c.prazo)}): confira se não trocou.`)
  if (d.frete === null) a.push('Frete não informado: pergunte ao distribuidor.')
  if (c.faltantes.length) a.push(`Não vem no kit: ${c.faltantes.join(', ')}. O preço não pode ser comparado direto.`)
  if (c.nao_informados.length) a.push(`Não achei se vem no kit: ${c.nao_informados.join(', ')}.`)
  if (pedido) {
    if (d.topologia && !pedido.topologias.includes(d.topologia)) a.push(`Você não pediu kit ${nomeDaTopologia(d.topologia)}.`)
    if (c.kwp !== null && ((pedido.kwp_min !== null && c.kwp < pedido.kwp_min) || (pedido.kwp_max !== null && c.kwp > pedido.kwp_max))) {
      a.push(`O kit tem ${br(c.kwp)} kWp, fora da faixa que você pediu.`)
    }
    if (c.kwp !== null && c.kwp < pedido.requisitos.kwp) a.push(`O kit tem ${br(c.kwp)} kWp, menos que a necessidade de ${br(pedido.requisitos.kwp)} kWp.`)
  }
  return a
}

/** Situações que exigem confirmação expressa para aprovar e para aplicar. */
export function confirmacoesNecessarias({ dados, mudou = [], recebida_em: recebida = null, agora = new Date() }) {
  const lista = []
  const hoje = hojeEmFortaleza(agora)
  if (dados?.validade_em) {
    if (hoje > dados.validade_em) lista.push({ codigo: 'vencida', texto: `A proposta venceu em ${dados.validade_em.split('-').reverse().join('/')}.` })
  } else if (recebida && agora.getTime() - new Date(recebida).getTime() > PRECO_VALE_DIAS * 86400000) {
    lista.push({ codigo: 'vencida', texto: `A proposta não diz a validade e tem mais de ${PRECO_VALE_DIAS} dias.` })
  }
  if (mudou.length) lista.push({ codigo: 'desatualizada', texto: `O projeto mudou depois do pedido: ${mudou.join(', ')}.` })
  return lista
}

// ─── Central de propostas ───────────────────────────────────────────────────
const chaveEq = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  // Foto lida troca letra por número parecido (61O = 610). Aqui só serve para PERGUNTAR se é o mesmo kit.
  .replace(/[OQ]/g, '0').replace(/[IL]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2')
const assinatura = (d) => {
  const itens = [...(d?.modulos ?? []), ...(d?.inversores ?? [])]
  if (!d?.modulos?.length || !d?.inversores?.length || itens.some((i) => !i.modelo || !i.quantidade)) return null
  return itens.map((i) => `${i.quantidade}x${chaveEq(i.modelo)}`).sort().join('+')
}
/** Mesmos equipamentos, nas mesmas quantidades. Faltou modelo ou quantidade, não dá para afirmar. */
export const mesmoKit = (a, b) => assinatura(a) !== null && assinatura(a) === assinatura(b)

/**
 * Por que o preço não pode ser comparado direto: barato por faltar item não é barato.
 * Vazio = comparável.
 */
export function motivosNaoComparavel(dados, { vencida = false } = {}) {
  const c = contasDaProposta(dados)
  const m = []
  if (c.valor === null) m.push('sem preço')
  if (c.kwp === null) m.push('sem potência')
  if (dados?.estrutura === false) m.push('sem estrutura')
  else if ((dados?.estrutura ?? null) === null) m.push('estrutura não informada')
  if (dados?.cabos === false) m.push('sem cabos')
  if (c.frete_em_aberto) m.push('frete não informado')
  if (vencida) m.push('vencida')
  return m
}

/**
 * Propostas lado a lado: um grupo por tipo de kit, do menor para o maior R$/Wp, as
 * incompletas no fim. Ordena pelo menor preço de cada uma (à vista, quando existe).
 * `menor_preco` só existe com duas ou mais comparáveis no grupo.
 * @param {Array<{ _id, dados, vencida? }>} propostas
 */
export function compararPropostas(propostas) {
  const linhas = (propostas ?? []).map((p) => {
    const c = contasDaProposta(p.dados)
    const precos = [c.r_wp, c.r_wp_avista].filter((x) => x !== null)
    return { id: p._id, topologia: p.dados?.topologia ?? null, kwp: c.kwp, r_wp: precos.length ? Math.min(...precos) : null, motivos: motivosNaoComparavel(p.dados, p) }
  })
  return [...TOPOLOGIAS_KIT.map((t) => t.valor), null].map((topologia) => {
    const l = linhas.filter((x) => x.topologia === topologia)
      .sort((a, b) => (a.motivos.length > 0) - (b.motivos.length > 0) || (a.r_wp ?? Infinity) - (b.r_wp ?? Infinity))
    const boas = l.filter((x) => x.motivos.length === 0)
    const maxKwp = Math.max(...l.map((x) => x.kwp ?? 0))
    return {
      topologia, rotulo: topologia ? nomeDaTopologia(topologia) : 'tipo não informado',
      linhas: l.map((x) => ({ ...x, menor_preco: boas.length > 1 && x.motivos.length === 0 && x.r_wp === boas[0].r_wp, maior_potencia: l.length > 1 && x.kwp !== null && x.kwp === maxKwp && l.some((y) => y.kwp !== null && y.kwp < maxKwp) })),
    }
  }).filter((g) => g.linhas.length)
}
