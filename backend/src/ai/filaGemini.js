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

/** Uso desde que o servidor subiu: pedidos e tokens (o "pensamento" também é cobrado como saída). */
const uso = { pedidos: 0, entrada: 0, saida: 0 }
export function registrarUsoGemini(meta) {
  const n = (v) => (Number.isFinite(v) && v > 0 ? v : 0)
  uso.pedidos++
  uso.entrada += n(meta?.promptTokenCount)
  uso.saida += n(meta?.candidatesTokenCount) + n(meta?.thoughtsTokenCount)
}
export const usoGemini = () => ({ ...uso })

/**
 * Estimativa em reais. Preço de tabela do 2.5 Flash por milhão de tokens (US$ 0,30 entrada,
 * US$ 2,50 saída) com dólar a R$ 6; ajustável por ambiente. O valor cobrado é o do Google.
 */
export function custoEstimado({ entrada = 0, saida = 0 } = {}, env = process.env) {
  const v = (k, padrao) => { const n = Number(env[k]); return env[k] && Number.isFinite(n) && n >= 0 ? n : padrao }
  const reais = ((entrada * v('GEMINI_USD_ENTRADA', 0.3) + saida * v('GEMINI_USD_SAIDA', 2.5)) / 1e6) * v('DOLAR_ESTIMADO', 6)
  return Math.round(reais * 100) / 100
}
