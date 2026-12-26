/**
 * Forte Charge — cálculo do mês do condomínio (regras do dono, 25/12/2026).
 *
 *   valor do kWh = valor pago em reais ÷ kWh faturados (decisão do dono, 26/12/2026: conta simples,
 *                  sem percentual). Valor pago = total da conta − multas, juros e parcelamentos
 *                  + o que o condomínio pagou à parte pelos créditos solares, em reais, se houver.
 *   restituição  = kWh carregados × valor do kWh
 *   Simples      = alíquota × repasse (recargas − taxa da plataforma − gestão),
 *                  SEM abater a restituição
 *   resultado    = repasse − restituição − Simples
 */
import { arred, somar } from './util.js'

/** O valor do kWh é usado com 6 casas: quem refizer a conta com o que lê no relatório chega ao mesmo centavo. */
export const CASAS_TARIFA = 6

const ENCARGOS = ['multa', 'juros', 'parcelamento']

export function valorDoKwh(fatura) {
  if (!fatura) return null
  const total = Number(fatura.total)
  const kwh = Number(fatura.kwh_faturado)
  if (!Number.isFinite(total) || !Number.isFinite(kwh) || kwh <= 0) return null
  const itens = fatura.itens ?? []
  // O crédito solar já está abatido no total: é o que se deixou de pagar, nunca volta para a conta.
  const fora = itens.filter((i) => i.fora_do_calculo && i.categoria !== 'injetada')
  const excluido = somar(fora.map((i) => i.valor))
  const encargos = somar(fora.filter((i) => ENCARGOS.includes(i.categoria)).map((i) => i.valor))
  const creditos = arred(-somar(itens.filter((i) => i.categoria === 'injetada').map((i) => i.valor)))
  // null = ainda não disseram se o condomínio paga por esses créditos.
  const creditos_pagos = creditos > 0 && Number.isFinite(fatura.creditos_pagos) ? fatura.creditos_pagos : null
  const base = arred(total - excluido + (creditos_pagos ?? 0))
  if (base <= 0) return null
  return { total, excluido, encargos, outros: arred(excluido - encargos), creditos, creditos_pagos, base, kwh_faturado: kwh, valor_kwh: arred(base / kwh, CASAS_TARIFA) }
}

/** Alíquota que vale no mês: a última vigência que começou até ele. */
export function vigenteNoMes(vigencias, mes) {
  return [...(vigencias ?? [])].filter((v) => v.desde <= mes).sort((a, b) => b.desde.localeCompare(a.desde))[0] ?? null
}

/**
 * Totais das recargas. As linhas dos arquivos vêm com kWh arredondado em 2 casas;
 * quando o conjunto é exatamente o de um relatório importado, vale o total oficial dele.
 */
export function totaisDasRecargas(recargas, importacoes = []) {
  const linhas = {
    recargas: recargas.length,
    kwh: somar(recargas.map((r) => r.kwh), 3),
    bruto: somar(recargas.map((r) => r.bruto)),
    cupons: somar(recargas.map((r) => r.cupons)),
    taxa: somar(recargas.map((r) => r.taxa)),
    gestao: somar(recargas.map((r) => r.gestao)),
    repasse: somar(recargas.map((r) => r.repasse)),
  }
  const ids = recargas.map((r) => r.sessao_id).sort().join('|')
  const oficial = recargas.length
    ? importacoes.find((i) => i.totais && [...(i.sessoes ?? [])].sort().join('|') === ids
      && Math.abs(i.totais.bruto - linhas.bruto) <= 0.005 * recargas.length + 1e-6 && Math.abs(i.totais.kwh - linhas.kwh) <= 0.005 * recargas.length + 1e-6)
    : null
  if (!oficial) return { ...linhas, kwh_linhas: linhas.kwh, origem: 'soma das recargas' }
  return { ...linhas, ...oficial.totais, recargas: recargas.length, kwh_linhas: linhas.kwh, origem: 'total do relatório da plataforma' }
}

export function calcularMes({ totais, fatura, aliquota_pct }) {
  const kwh = valorDoKwh(fatura)
  const restituicao = kwh ? arred(totais.kwh * kwh.valor_kwh) : null
  const simples = Number.isFinite(aliquota_pct) ? arred(totais.repasse * aliquota_pct / 100) : null
  const resultado = restituicao === null || simples === null ? null : arred(totais.repasse - restituicao - simples)
  return { totais, tarifa: kwh, restituicao, aliquota_pct: aliquota_pct ?? null, simples, resultado }
}
