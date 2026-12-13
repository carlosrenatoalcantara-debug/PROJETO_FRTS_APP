/**
 * limiteSolicitacoesSite.js — freio do formulário público (em memória).
 *
 * Três janelas, todas deslizantes:
 *   • por IP:     1 a cada 20 s e no máximo 5 em 10 min;
 *   • por e-mail: no máximo 3 por hora (protege o endereço de terceiros);
 *   • total:      no máximo 40 por hora — a cota diária do ZeptoMail (100/dia
 *                 até a validação da conta) não pode acabar num ataque.
 * Um único processo no Railway: memória basta. Reiniciar zera — aceitável.
 */
const MIN = 60 * 1000
const REGRAS = Object.freeze({
  ip: { intervaloMs: 20 * 1000, janelaMs: 10 * MIN, max: 5 },
  email: { janelaMs: 60 * MIN, max: 3 },
  total: { janelaMs: 60 * MIN, max: 40 },
})

export function criarLimitador(regras = REGRAS, relogio = () => Date.now()) {
  const marcas = { ip: new Map(), email: new Map(), total: [] }
  const recentes = (lista, janela, agora) => (lista ?? []).filter((t) => agora - t < janela)

  /** @returns {{ ok: true } | { ok: false, motivo: string, espera_s: number }} */
  function verificar({ ip, email }) {
    const agora = relogio()
    const doIp = recentes(marcas.ip.get(ip), regras.ip.janelaMs, agora)
    if (doIp.length && agora - doIp[doIp.length - 1] < regras.ip.intervaloMs) {
      return { ok: false, motivo: 'Aguarde alguns segundos antes de enviar de novo.', espera_s: Math.ceil((regras.ip.intervaloMs - (agora - doIp[doIp.length - 1])) / 1000) }
    }
    if (doIp.length >= regras.ip.max) return { ok: false, motivo: 'Muitas solicitações em pouco tempo. Tente mais tarde ou fale pelo WhatsApp.', espera_s: Math.ceil((regras.ip.janelaMs - (agora - doIp[0])) / 1000) }
    const doEmail = recentes(marcas.email.get(email), regras.email.janelaMs, agora)
    if (doEmail.length >= regras.email.max) return { ok: false, motivo: 'Já recebemos solicitações deste e-mail. Nossa equipe entrará em contato.', espera_s: Math.ceil((regras.email.janelaMs - (agora - doEmail[0])) / 1000) }
    const total = recentes(marcas.total, regras.total.janelaMs, agora)
    if (total.length >= regras.total.max) return { ok: false, motivo: 'Recebemos muitas solicitações agora. Tente mais tarde ou fale pelo WhatsApp.', espera_s: 600 }
    return { ok: true }
  }

  function registrar({ ip, email }) {
    const agora = relogio()
    marcas.ip.set(ip, [...recentes(marcas.ip.get(ip), regras.ip.janelaMs, agora), agora])
    marcas.email.set(email, [...recentes(marcas.email.get(email), regras.email.janelaMs, agora), agora])
    marcas.total = [...recentes(marcas.total, regras.total.janelaMs, agora), agora]
    // Faxina ocasional para o Map não crescer sem fim.
    if (marcas.ip.size > 5000) for (const [k, v] of marcas.ip) if (!recentes(v, regras.ip.janelaMs, agora).length) marcas.ip.delete(k)
    if (marcas.email.size > 5000) for (const [k, v] of marcas.email) if (!recentes(v, regras.email.janelaMs, agora).length) marcas.email.delete(k)
  }

  return { verificar, registrar }
}

export const limitadorSite = criarLimitador()
export { REGRAS }
