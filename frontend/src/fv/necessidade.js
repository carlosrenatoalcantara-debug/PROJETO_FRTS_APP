/**
 * necessidade.js — a NECESSIDADE do cliente — FV-COM-001.
 *
 * A conta diz quanto o cliente consome hoje. O operador pode pedir mais: é
 * comum o cliente querer gerar 1000 kWh/mês com uma conta de 400, porque vai
 * comprar ar-condicionado, chuveiro elétrico, carro elétrico. Esse "consumo a
 * atender" é o que dimensiona o sistema.
 *
 * ── Onde ele mora ───────────────────────────────────────────────────────────
 * Em `Cotacao.premissas.consumo_kwh_mes`, campo que já existia. A cotação deixou
 * de ser digitada: o sistema a cria com as premissas do projeto (consumo a
 * atender, tarifa, HSP, inflação). A mais recente é a necessidade vigente.
 * Nenhum campo novo no schema.
 *
 * Puro: sem React, sem I/O.
 */

const num = (v) => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/** Consumo médio mensal da conta de energia, ou null. */
export function consumoDaConta(projeto) {
  const f = projeto?.fatura_extracao ?? {}
  const mensal = num(f.consumo_mensal_kwh)
  if (mensal !== null) return mensal
  const anual = num(f.media_anual_kwh)
  return anual === null ? null : Math.round((anual / 12) * 100) / 100
}

/** Tarifa da conta (R$/kWh), ou null. `valor_kwh` raiz é o legado do import SM. */
export function tarifaDaConta(projeto) {
  return num(projeto?.fatura_extracao?.valor_kwh) ?? num(projeto?.valor_kwh)
}

/** A cotação mais recente da lista (a necessidade vigente), ou null. */
export function ultimaCotacao(lista) {
  const l = Array.isArray(lista) ? lista : []
  let melhor = null
  for (const c of l) {
    const t = Date.parse(c?.createdAt ?? '') || 0
    if (!melhor || t > melhor.t) melhor = { c, t }
  }
  return melhor?.c ?? null
}

/**
 * Consumo a atender: o que o operador já decidiu (última cotação) ou, na
 * primeira vez, o consumo da conta.
 */
export function consumoAAtender(projeto, cotacoes) {
  const decidido = num(ultimaCotacao(cotacoes)?.premissas?.consumo_kwh_mes)
  if (decidido !== null) return { valor: decidido, origem: 'decidido' }
  const conta = consumoDaConta(projeto)
  return conta === null ? { valor: null, origem: null } : { valor: conta, origem: 'conta' }
}

/** Premissas da cotação. Ausente fica null: nada é inventado. */
export function premissasDaNecessidade(projeto, { consumoAlvo, hsp, inflacao }) {
  return {
    consumo_kwh_mes: num(consumoAlvo),
    tarifa_kwh: tarifaDaConta(projeto),
    hsp_kwh_m2_dia: num(hsp),
    performance_ratio: num(projeto?.dimensionamento?.performance_ratio),
    inflacao_energia_aa_pct: num(inflacao),
  }
}

const CHAVES = ['consumo_kwh_mes', 'tarifa_kwh', 'hsp_kwh_m2_dia', 'performance_ratio', 'inflacao_energia_aa_pct']

/** As premissas mudaram em relação à cotação vigente? Só então se cria outra. */
export function premissasMudaram(novas, cotacao) {
  if (!cotacao) return true
  const atuais = cotacao.premissas ?? {}
  return CHAVES.some((k) => num(novas?.[k]) !== num(atuais[k]))
}

/** Quanto a necessidade passa da conta, em %, para o operador ver o que pediu. */
export function acrescimoSobreConta(consumoAlvo, consumoConta) {
  const a = num(consumoAlvo)
  const c = num(consumoConta)
  if (a === null || c === null || c <= 0) return null
  return Math.round(((a - c) / c) * 100)
}
