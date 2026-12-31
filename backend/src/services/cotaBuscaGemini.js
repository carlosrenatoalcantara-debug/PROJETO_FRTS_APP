/**
 * cotaBuscaGemini.js — trava de custo da busca do Google pelo Gemini (2026-12-31).
 *
 * No nível pago o Google dá uma cota GRÁTIS de buscas por mês (5.000 em
 * 12/2026, compartilhada entre os modelos Gemini 3+) e cobra cada busca além
 * dela. Decisão do usuário: nada sai pago sem ele mandar. Então:
 *   · cada busca feita é contada no mês (Contador "gemini_busca:AAAA-MM");
 *   · chegou na cota → o Gemini deixa de buscar até o mês virar (os outros
 *     buscadores seguem); GEMINI_BUSCA_PAGA=sim libera passar da cota;
 *   · equipamento de baixa prioridade (inversor de rede que não existe na
 *     região) só vai à busca enquanto sobra folga (RESERVA) — o resto da
 *     cota fica para o que é usado.
 * Cota em GEMINI_BUSCA_COTA_MES (padrão 5000). Falha do banco não trava a busca.
 */
import { Contador } from '../models/Contador.js'

export const COTA_PADRAO = 5000
/** Fração da cota guardada para os equipamentos prioritários. */
export const RESERVA = 0.2

export const chaveDoMes = (agora = new Date()) => `gemini_busca:${agora.toISOString().slice(0, 7)}`

export function cotaDoMes(env = process.env) {
  const n = Number(env.GEMINI_BUSCA_COTA_MES)
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : COTA_PADRAO
}
export const buscaPagaLiberada = (env = process.env) => /^(sim|1|true)$/i.test(String(env.GEMINI_BUSCA_PAGA ?? '').trim())

/** Situação pura (testável): pode buscar? sobra folga para o que não é prioridade? */
export function situacaoCota(usadas, { cota = COTA_PADRAO, paga = false } = {}) {
  const u = Number.isFinite(usadas) && usadas > 0 ? usadas : 0
  return {
    usadas: u, cota, restantes: Math.max(0, cota - u),
    podeBuscar: paga || u < cota,
    folgaParaBaixaPrioridade: u < cota * (1 - RESERVA),
  }
}

export async function lerCota({ agora = new Date(), env = process.env } = {}) {
  let usadas = 0
  try { usadas = await Contador.valor(chaveDoMes(agora)) } catch (e) { console.warn('[cota-busca] leitura falhou:', e?.message) }
  return situacaoCota(usadas, { cota: cotaDoMes(env), paga: buscaPagaLiberada(env) })
}

/** Soma as buscas que o Google fez numa resposta (cada consulta é cobrada). */
export async function registrarBuscas(n, { agora = new Date() } = {}) {
  const q = Number.isInteger(n) && n > 0 ? n : 1
  try { return await Contador.somar(chaveDoMes(agora), q) } catch (e) { console.warn('[cota-busca] registro falhou:', e?.message); return null }
}
