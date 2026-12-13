/**
 * ipDoCliente.js — IP do visitante para os limites por IP.
 *
 * O app chega ao Railway pelo rewrite da Vercel. Lá, `req.ip` (trust proxy)
 * devolvia o IP da BORDA da Vercel (ex.: 18.230.x, 54.20.x), comum a muita
 * gente: um limite "por IP" virava limite de todo mundo — 30 senhas erradas de
 * um travariam o login de todos. A Vercel repassa o IP do visitante em
 * `x-real-ip` (e `x-vercel-forwarded-for`); lê-se esse primeiro.
 *
 * Quem chama o Railway direto pode inventar esse cabeçalho — como já podia com
 * o X-Forwarded-For. Por isso os limites sensíveis também contam por conta.
 */
import net from 'node:net'

const CABECALHOS = ['x-real-ip', 'x-vercel-forwarded-for']

export function ipDoCliente(req) {
  // DIAGNÓSTICO TEMPORÁRIO (2026-12-13): só com este user-agent; sai no próximo commit.
  if (req.headers?.['user-agent'] === 'diagnostico-ip-frts') {
    const h = Object.fromEntries(Object.entries(req.headers).filter(([k]) => /ip|forward|vercel|client|via/i.test(k)))
    console.log('[diagnostico-ip]', JSON.stringify({ h, reqIp: req.ip, socket: req.socket?.remoteAddress }))
  }
  for (const nome of CABECALHOS) {
    const valor = String(req.headers?.[nome] ?? '').split(',')[0].trim()
    if (net.isIP(valor)) return valor
  }
  return req.ip || req.socket?.remoteAddress || 'sem-ip'
}
