export const numero = (v, casas = 2) => (v === null || v === undefined ? '—' : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas }))
export const reais = (v) => (v === null || v === undefined ? '—' : `${v < 0 ? '− ' : ''}R$ ${numero(Math.abs(v))}`)
export const dataHora = (d) => (d ? new Date(d).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', '') : '—')
export const mesBr = (m) => (m ? m.split('-').reverse().join('/') : '—')
export const diaBr = (d) => (d ? d.split('-').reverse().join('/') : '—')
/** "1.234,56" ou "1234.56" → número; vazio ou inválido → null. */
export function lerNumero(texto) {
  const t = String(texto ?? '').trim()
  if (!/^-?\d[\d.]*(,\d+)?$/.test(t)) return null
  const milhar = t.includes(',') || /^-?\d{1,3}(\.\d{3})+$/.test(t)
  const v = Number(milhar ? t.replace(/\./g, '').replace(',', '.') : t)
  return Number.isFinite(v) ? v : null
}
export const paraCampo = (v) => (v === null || v === undefined ? '' : String(v).replace('.', ','))
export const campo = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-primary-400'
