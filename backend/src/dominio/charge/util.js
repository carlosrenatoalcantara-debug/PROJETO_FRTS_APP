/** Forte Charge — números, datas e textos dos arquivos (funções puras). */

/** Arredonda sem o erro binário de meio centavo (1,005 → 1,01). */
export function arred(v, casas = 2) {
  if (!Number.isFinite(v)) return null
  const s = Math.sign(v) || 1
  return s * Number(`${Math.round(Number(`${Math.abs(v).toFixed(10)}e${casas}`))}e-${casas}`)
}

export const somar = (lista, casas = 2) => arred(lista.reduce((t, v) => t + (Number(v) || 0), 0), casas)

/** "1.478,48" → 1478.48 · "231,08-" e "-231,08" → -231.08 · texto que não é número → null */
export function numeroBr(texto) {
  const t = String(texto ?? '').replace(/\s|R\$|BRL|kWh/gi, '')
  const m = t.match(/^(-?)(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d+))?(-?)$/)
  if (!m) return null
  const v = Number(`${m[2].replace(/\./g, '')}.${m[3] ?? '0'}`)
  return m[1] || m[4] ? -v : v
}

export const semAcento = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
/** Chave de comparação de nomes: sem acento, caixa, pontuação ou espaço repetido. */
export const chaveNome = (s) => semAcento(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** "22/12/2026 16:06" no horário de Fortaleza (UTC−3, sem horário de verão). Data impossível → null. */
export function dataHoraFortaleza(texto) {
  const m = String(texto ?? '').match(/^\s*(\d{2})\/(\d{2})\/(\d{4})[ ,T]+(\d{2}):(\d{2})/)
  if (!m) return null
  const [, d, mes, a, h, min] = m
  const data = new Date(`${a}-${mes}-${d}T${h}:${min}:00-03:00`)
  if (Number.isNaN(data.getTime())) return null
  return diaLocal(data) === `${a}-${mes}-${d}` ? data : null   // 31/02 "vira" março: recusado
}

const FUSO_MS = 3 * 3600 * 1000
/** Dia "AAAA-MM-DD" e mês "AAAA-MM" no horário de Fortaleza. */
export const diaLocal = (data) => new Date(new Date(data).getTime() - FUSO_MS).toISOString().slice(0, 10)
export const mesLocal = (data) => diaLocal(data).slice(0, 7)

export const MES_VALIDO = /^20\d{2}-(0[1-9]|1[0-2])$/
export const ultimoDiaDoMes = (mes) => {
  const [a, m] = mes.split('-').map(Number)
  return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10)
}
/** "22/12/2026" → "2026-12-22" */
export const diaIso = (br) => String(br).split('/').reverse().join('-')
