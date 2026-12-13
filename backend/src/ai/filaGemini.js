/**
 * filaGemini.js — 2026-12-12
 *
 * Toda leitura de PDF pelo Gemini passa por aqui: uma de cada vez, com um
 * intervalo mínimo entre elas. O plano gratuito limita pedidos e tokens POR
 * MINUTO; mandar 10 fichas seguidas estourava o limite e a leitura voltava
 * vazia. Na fila, a 10ª ficha espera — não falha.
 *
 * Intervalo em GEMINI_INTERVALO_MS (padrão 4 s).
 */

let cauda = Promise.resolve()
let ultimaSaida = 0

export const intervaloGemini = () => {
  const n = Number(process.env.GEMINI_INTERVALO_MS)
  return Number.isFinite(n) && n >= 0 ? n : 4000
}

const dormir = (ms) => new Promise((r) => setTimeout(r, ms))

/** Executa `fn` na vez dela. Erro de uma chamada não trava as seguintes. */
export function naFilaGemini(fn, { intervaloMs = intervaloGemini() } = {}) {
  const vez = cauda.then(async () => {
    const espera = ultimaSaida + intervaloMs - Date.now()
    if (espera > 0) await dormir(espera)
    try { return await fn() } finally { ultimaSaida = Date.now() }
  })
  cauda = vez.catch(() => {})
  return vez
}

/** 429 / cota / RESOURCE_EXHAUSTED. */
export const ehErroDeCota = (e) => /\b429\b|quota|RESOURCE_EXHAUSTED|too many requests|rate limit/i.test(String(e?.message ?? e ?? ''))

/** Segundos que o Google pede para esperar ("retryDelay":"37s" / "retry in 37s"); null se não disser. */
export function esperaPedidaMs(e) {
  const txt = `${e?.message ?? ''} ${JSON.stringify(e?.errorDetails ?? '')}`
  const m = txt.match(/retry(?:Delay)?["':\s]*(?:in\s*)?"?(\d+(?:\.\d+)?)\s*s/i)
  return m ? Math.ceil(Number(m[1]) * 1000) + 1000 : null
}
