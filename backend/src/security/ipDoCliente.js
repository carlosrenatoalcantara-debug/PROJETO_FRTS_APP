/**
 * ipDoCliente.js — IP do visitante para os limites por IP.
 *
 * O app chega ao Railway pelo rewrite da Vercel. Lá, `req.ip` (trust proxy)
 * devolvia o IP da BORDA da Vercel (ex.: 18.230.x, 54.20.x), comum a muita
 * gente: um limite "por IP" virava limite de todo mundo — 30 senhas erradas de
 * um travariam o login de todos.
 *
 * Medido em produção (2026-12-13), mandando cabeçalhos falsos pela Vercel:
 *   • `x-vercel-proxied-for` → IP do visitante; valor falso do cliente IGNORADO;
 *   • `x-vercel-forwarded-for` → IP do visitante, mas ACEITA valor do cliente;
 *   • `x-real-ip`, X-Forwarded-For → borda da Vercel.
 * Por isso só o primeiro vale.
 *
 * Quem chama o Railway direto pode inventar esse cabeçalho — como já podia com
 * o X-Forwarded-For. Por isso os limites sensíveis também contam por conta.
 */
import net from 'node:net'

const CABECALHOS = ['x-vercel-proxied-for']

export function ipDoCliente(req) {
  for (const nome of CABECALHOS) {
    const valor = String(req.headers?.[nome] ?? '').split(',')[0].trim()
    if (net.isIP(valor)) return valor
  }
  return req.ip || req.socket?.remoteAddress || 'sem-ip'
}
