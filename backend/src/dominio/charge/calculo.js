/**
 * Forte Charge — cálculo do mês do condomínio (regras do dono, 25/12/2026).
 *
 *   valor do kWh = (total da fatura − multas, juros e parcelamentos + custo dos créditos
 *                  de energia solar abatidos) ÷ kWh faturados. O custo do crédito é o valor
 *                  abatido menos o desconto com que o condomínio compra (custo real);
 *                  sem desconto cadastrado, vale o valor cheio.
 *   restituição  = kWh carregados × valor do kWh
 *   Simples      = alíquota × repasse (recargas − taxa da plataforma − gestão),
 *                  SEM abater a restituição
 *   resultado    = repasse − restituição − Simples
 */
import { arred, somar } from './util.js'

/** O valor do kWh é usado com 6 casas: quem refizer a conta com o que lê no relatório chega ao mesmo centavo. */
export const CASAS_TARIFA = 6

const ENCARGOS = ['multa', 'juros', 'parcelamento']

export function valorDoKwh(fatura, desconto_credito_pct = null) {
  if (!fatura) return null
  const total = Number(fatura.total)
  const kwh = Number(fatura.kwh_faturado)
  if (!Number.isFinite(total) || !Number.isFinite(kwh) || kwh <= 0) return null
  const fora = (fatura.itens ?? []).filter((i) => i.fora_do_calculo)
  const excluido = somar(fora.map((i) => i.valor))
  const de = (teste) => somar(fora.filter((i) => teste(i.categoria)).map((i) => i.valor))
  const encargos = de((c) => ENCARGOS.includes(c))
  const creditos = arred(-de((c) => c === 'injetada'))
  const outros = de((c) => c !== 'injetada' && !ENCARGOS.includes(c))
  const pct = creditos > 0 && Number.isFinite(desconto_credito_pct) ? desconto_credito_pct : null
  const creditos_pagos = pct === null ? creditos : arred(creditos * (1 - pct / 100))
  const base = arred(total - excluido - creditos + creditos_pagos)
  if (base <= 0) return null
  return { total, excluido, encargos, creditos, desconto_credito_pct: pct, creditos_pagos, outros, base, kwh_faturado: kwh, valor_kwh: arred(base / kwh, CASAS_TARIFA) }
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

export function calcularMes({ totais, fatura, aliquota_pct, desconto_credito_pct }) {
  const kwh = valorDoKwh(fatura, desconto_credito_pct)
  const restituicao = kwh ? arred(totais.kwh * kwh.valor_kwh) : null
  const simples = Number.isFinite(aliquota_pct) ? arred(totais.repasse * aliquota_pct / 100) : null
  const resultado = restituicao === null || simples === null ? null : arred(totais.repasse - restituicao - simples)
  return { totais, tarifa: kwh, restituicao, aliquota_pct: aliquota_pct ?? null, simples, resultado }
}
