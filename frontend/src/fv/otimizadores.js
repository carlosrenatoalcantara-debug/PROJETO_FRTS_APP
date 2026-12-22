/**
 * otimizadores.js — otimizador de potência na composição (2026-12-21).
 *
 * Só ORÇAMENTO: diz quantos otimizadores a opção leva e se a PLACA cabe no
 * otimizador escolhido. Não monta strings — isso é da Engenharia (fv-shared/engenharia/otimizadores).
 *
 * Ligação 1/1 = uma placa por otimizador; 2/1 = duas placas em série na mesma
 * entrada (a potência e a tensão dobram, a corrente não). Em série, o limite de
 * potência é o da soma das placas; a ficha manda não ultrapassar a nominal.
 *
 * Dado ausente nunca aprova: vira "não avaliado". Puro: sem React, sem I/O.
 */
import { quantidade, totalModulos } from './composicao'

export const LIGACOES = Object.freeze([[1, '1 placa por otimizador (1/1)'], [2, '2 placas por otimizador (2/1)']])
export const STATUS_OTIMIZADOR = Object.freeze({ OK: 'ok', INCOMPATIVEL: 'incompativel', NAO_AVALIADO: 'nao_avaliado' })

const pos = (v) => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : null
}
const numero = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const br = (n) => String(Math.round(n * 100) / 100).replace('.', ',')

/** Otimizadores necessários; número ímpar de placas em 2/1 deixa um com uma só. */
export function quantidadeDeOtimizadores(modulos, ligacao) {
  const n = quantidade(modulos)
  const l = quantidade(ligacao)
  return n === null || l === null ? null : Math.ceil(n / l)
}

/** Item de `arranjos[].otimizadores[]` a partir do catálogo. */
export function otimizadorDoCatalogo(equipamento, ligacao, modulos) {
  if (!equipamento) return null
  return {
    id: String(equipamento._id),
    marca: equipamento.fabricante ?? null,
    modelo: equipamento.modelo ?? null,
    potencia_w: pos(equipamento.especificacoes?.potencia_w),
    modulos_por_otimizador: ligacao,
    quantidade: quantidadeDeOtimizadores(modulos, ligacao),
    equipamento_id: String(equipamento._id),
  }
}

/** Refaz a quantidade pelo total de placas da composição — uma conta só, sempre. */
export function comQuantidadeAtual(composicao) {
  if (!composicao?.otimizadores?.length) return composicao
  const n = totalModulos(composicao)
  return {
    ...composicao,
    otimizadores: composicao.otimizadores.map((o) => ({
      ...o, quantidade: quantidadeDeOtimizadores(n, o.modulos_por_otimizador ?? 1),
    })),
  }
}

/**
 * A placa cabe no otimizador, nesta ligação?
 *
 * @param {object} p.otimizador  equipamento do catálogo
 * @param {object} p.modulo      `eletricoDoModulo()` { potencia_w, voc, isc, coef_temp_voc (%/°C) }
 * @param {number} p.ligacao     1 ou 2
 * @param {number|null} p.tminC  menor temperatura do local
 * @param {number|null} p.inversorKw  potência CA do inversor (mínimo exigido por alguns modelos)
 */
export function avaliarOtimizador({ otimizador, modulo, ligacao = 1, tminC = null, inversorKw = null } = {}) {
  const e = otimizador?.especificacoes ?? {}
  const erros = []
  const lacunas = []

  const maxMod = pos(e.modulos_max)
  if (maxMod === null) lacunas.push('quantas placas o otimizador aceita')
  else if (ligacao > maxMod) erros.push(`aceita só ${maxMod} placa por otimizador`)

  const w = pos(modulo?.potencia_w); const pMax = pos(e.potencia_w)
  if (w === null || pMax === null) lacunas.push('potência')
  else if (w * ligacao > pMax) erros.push(`${br(w * ligacao)} W ligados, máximo ${br(pMax)} W`)

  const isc = pos(modulo?.isc); const iscMax = pos(e.corrente_isc_max)
  if (isc === null || iscMax === null) lacunas.push('corrente de curto (Isc)')
  else if (isc > iscMax) erros.push(`Isc da placa ${br(isc)} A, máximo ${br(iscMax)} A`)

  // Voc no frio. Sem coeficiente ou temperatura, o Voc de catálogo só REPROVA:
  // no frio ele é maior, então passar em 25 °C não prova que cabe.
  const voc = pos(modulo?.voc); const vMax = pos(e.tensao_max_entrada)
  const coef = numero(modulo?.coef_temp_voc); const tmin = numero(tminC)
  if (voc === null || vMax === null) lacunas.push('tensão (Voc)')
  else {
    const completo = coef !== null && coef < 0 && tmin !== null
    const v = voc * ligacao * (completo ? 1 + (coef / 100) * (tmin - 25) : 1)
    if (v > vMax) erros.push(`Voc${completo ? ' no frio' : ''} ${br(v)} V, máximo ${br(vMax)} V`)
    else if (!completo) lacunas.push('Voc no frio')
  }

  const kwMin = pos(e.inversor_min_kw); const kw = pos(inversorKw)
  if (kwMin !== null) {
    if (kw === null) lacunas.push('potência do inversor')
    else if (kw < kwMin) erros.push(`exige inversor de ${br(kwMin)} kW ou mais`)
  }

  const status = erros.length ? STATUS_OTIMIZADOR.INCOMPATIVEL
    : lacunas.length ? STATUS_OTIMIZADOR.NAO_AVALIADO : STATUS_OTIMIZADOR.OK
  return { status, erros, lacunas }
}

/** Frase única da avaliação, para a tela. */
export function textoDaAvaliacao(a) {
  if (a.status === STATUS_OTIMIZADOR.INCOMPATIVEL) return `⛔ não cabe: ${a.erros.join('; ')}`
  if (a.status === STATUS_OTIMIZADOR.NAO_AVALIADO) return `⚠ falta conferir: ${a.lacunas.join(', ')}`
  return '✓ a placa cabe no otimizador (potência, corrente e tensão)'
}
