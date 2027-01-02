/**
 * numeroBr.js — número digitado ou impresso, sem palpite — P1-COT-RESP-01.
 *
 *   ''            → null   (ausente)
 *   "R$ 1.234,56" → 1234.56
 *   "1234.56"     → 1234.56
 *   "1.234"       → NaN    (mil duzentos e trinta e quatro ou 1,234? quem chama recusa)
 *   "abc"         → NaN
 *
 * NaN é "não dá para saber": nunca vira zero nem é completado.
 * Puro: sem I/O.
 */
export function lerNumeroBr(v) {
  if (v === null || v === undefined || v === '') return null
  if (typeof v === 'number') return Number.isFinite(v) ? v : NaN
  if (typeof v !== 'string') return NaN
  const t = v.replace(/R\$/i, '').replace(/[\s\u00a0]/g, '')
  if (t === '') return v.trim() === '' ? null : NaN
  if (/^\d+$/.test(t)) return Number(t)
  if (/^\d+,\d+$/.test(t)) return Number(t.replace(',', '.'))
  if (/^\d{1,3}(\.\d{3})+,\d+$/.test(t) || /^\d{1,3}(\.\d{3}){2,}$/.test(t)) return Number(t.replace(/\./g, '').replace(',', '.'))
  if (/^\d{1,3}(,\d{3})+\.\d{1,2}$/.test(t)) return Number(t.replace(/,/g, ''))
  if (/^[1-9]\d{0,2}\.\d{3}$/.test(t)) return NaN
  return /^\d+\.\d+$/.test(t) ? Number(t) : NaN
}
