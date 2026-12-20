/**
 * retencaoDados.js — LGPD 2026-12-20
 *
 * IP é dado pessoal. Guardamos o IP de quem abre o link da proposta e o das
 * requisições (AuditLog) pelo prazo mínimo do Marco Civil da Internet (art. 15:
 * registros de acesso a aplicação por 6 meses) e depois apagamos SÓ o IP — o
 * registro (data, contagem, quem do sistema fez o quê) continua.
 *
 * Fora daqui, de propósito: o IP do ACEITE da proposta (evidência do contrato,
 * base legal de execução de contrato — art. 7º, V).
 */
import { ProjetoFV } from '../models/ProjetoFV.js'
import { AuditLog } from '../models/AuditLog.js'

export const PRAZO_IP_DIAS = 180
const DIA_MS = 24 * 60 * 60 * 1000

export function limiteRetencao(agora = new Date(), dias = PRAZO_IP_DIAS) {
  return new Date(agora.getTime() - dias * DIA_MS)
}

/** Puro: a lista de acessos de um link com o IP apagado nos antigos. */
export function anonimizarAcessos(acessos, agora = new Date(), dias = PRAZO_IP_DIAS) {
  if (!Array.isArray(acessos)) return []
  const limite = limiteRetencao(agora, dias).getTime()
  return acessos.map((a) => {
    const t = a?.timestamp ? new Date(a.timestamp).getTime() : NaN
    return Number.isFinite(t) && t < limite && a.ip ? { ...a, ip: null } : a
  })
}

/** Apaga os IPs vencidos no banco. Nunca lança; devolve o que mudou. */
export async function anonimizarIpsAntigos({ agora = new Date(), dias = PRAZO_IP_DIAS } = {}) {
  const limite = limiteRetencao(agora, dias)
  const r = { propostas: 0, auditoria: 0 }
  try {
    const p = await ProjetoFV.updateMany(
      { 'governanca.comercial.compartilhamentos.tracking.acessos': { $elemMatch: { timestamp: { $lt: limite }, ip: { $ne: null } } } },
      { $set: { 'governanca.comercial.compartilhamentos.$[].tracking.acessos.$[a].ip': null } },
      { arrayFilters: [{ 'a.timestamp': { $lt: limite }, 'a.ip': { $ne: null } }] },
    )
    r.propostas = p.modifiedCount ?? 0
  } catch (e) { console.error('⚠️ Retenção: IPs de propostas não anonimizados:', e.message) }
  try {
    const a = await AuditLog.updateMany({ timestamp: { $lt: limite }, ip: { $ne: null } }, { $set: { ip: null } })
    r.auditoria = a.modifiedCount ?? 0
  } catch (e) { console.error('⚠️ Retenção: IPs da auditoria não anonimizados:', e.message) }
  if (r.propostas || r.auditoria) console.log(`🧹 Retenção LGPD: IP apagado em ${r.propostas} projeto(s) e ${r.auditoria} registro(s) de auditoria`)
  return r
}
