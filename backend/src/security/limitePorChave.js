/**
 * limitePorChave.js — contador em janela deslizante, por chave (IP, e-mail...).
 *
 * Em memória: o backend roda num único processo no Railway. Reiniciar zera,
 * o que é aceitável para freio de abuso. O Map é podado para não crescer sem fim.
 *
 *   const lim = limitePorChave({ max: 5, janelaMs: 15 * 60_000 })
 *   lim.excedeu(chave)  → { ok: true } | { ok: false, espera_s }
 *   lim.registrar(chave); lim.limpar(chave)
 */
import { ipDoCliente } from './ipDoCliente.js'

export function limitePorChave({ max, janelaMs }, relogio = () => Date.now()) {
  const marcas = new Map()
  const recentes = (chave, agora) => (marcas.get(chave) ?? []).filter((t) => agora - t < janelaMs)

  function excedeu(chave) {
    const lista = recentes(chave, relogio())
    if (lista.length < max) return { ok: true }
    return { ok: false, espera_s: Math.max(1, Math.ceil((lista[0] + janelaMs - relogio()) / 1000)) }
  }

  function registrar(chave) {
    const agora = relogio()
    marcas.set(chave, [...recentes(chave, agora), agora])
    if (marcas.size > 10000) {
      for (const [k] of marcas) if (!recentes(k, agora).length) marcas.delete(k)
      if (marcas.size > 10000) marcas.clear()
    }
  }

  return { excedeu, registrar, limpar: (chave) => marcas.delete(chave) }
}

/** Middleware: até `max` requisições por IP na janela; acima disso, 429. */
export function limitarPorIp({ max, janelaMs, mensagem = 'Muitas requisições. Tente novamente em instantes.' }) {
  const lim = limitePorChave({ max, janelaMs })
  return (req, res, next) => {
    const chave = ipDoCliente(req)
    const r = lim.excedeu(chave)
    if (!r.ok) {
      res.set('Retry-After', String(r.espera_s))
      return res.status(429).json({ erro: mensagem, codigo: 'LIMITE', retry_em_s: r.espera_s })
    }
    lim.registrar(chave)
    next()
  }
}
