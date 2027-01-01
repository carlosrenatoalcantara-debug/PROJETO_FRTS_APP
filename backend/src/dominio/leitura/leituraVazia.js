/**
 * leituraVazia.js — a leitura trouxe o nome do equipamento e nenhum número.
 *
 * Caso real (Osda ODA575-36V-MH, 2026-12-21): os rótulos da tabela são desenho,
 * o Gemini devolveu só o modelo e isso ficou em cache — toda leitura seguinte
 * repetia o vazio em 0,1 s. Leitura assim não é guardada nem reaproveitada.
 */
const ELETRICO = /^(voc|vmp|isc|imp|pmax|pmpp|potencia|corrente|tensao|capacidade)(_|$)/i
const numero = (v) => (typeof v === 'number' ? Number.isFinite(v) : typeof v === 'string' && /\d/.test(v))

/** Há ao menos um valor elétrico em qualquer nível do objeto lido? */
export function temDadoEletrico(o, nivel = 0) {
  if (!o || typeof o !== 'object' || nivel > 6) return false
  return Object.entries(o).some(([k, v]) => (v && typeof v === 'object' ? temDadoEletrico(v, nivel + 1) || (Array.isArray(v) && ELETRICO.test(k) && v.some(numero)) : ELETRICO.test(k) && numero(v)))
}
