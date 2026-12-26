/** Forte Charge — CPF/CNPJ do titular da conta de luz (função pura). Aceita o CNPJ alfanumérico (2026). */
const valor = (c) => c.charCodeAt(0) - 48
const digito = (base, pesos) => { const r = [...base].reduce((t, c, i) => t + valor(c) * pesos[i], 0) % 11; return r < 2 ? 0 : 11 - r }
const pesosCnpj = (n) => Array.from({ length: n }, (_, i) => ((n - 1 - i) % 8) + 2)
const pesosCpf = (n) => Array.from({ length: n }, (_, i) => n + 1 - i)

/** Só os caracteres do documento, ou null se for inválido. */
export function documentoValido(texto) {
  const d = String(texto ?? '').toUpperCase().replace(/[.\-/\s]/g, '')
  const regra = /^\d{11}$/.test(d) ? pesosCpf : /^[A-Z\d]{12}\d{2}$/.test(d) ? pesosCnpj : null
  if (!regra || new Set(d).size === 1) return null
  const n = d.length - 2
  const d1 = digito(d.slice(0, n), regra(n))
  return d.endsWith(`${d1}${digito(d.slice(0, n) + d1, regra(n + 1))}`) ? d : null
}
