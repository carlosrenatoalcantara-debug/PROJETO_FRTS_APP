/**
 * zohoMailApi.js — envio pela API do Zoho Mail (caixa da organização), usado como
 * reserva quando o ZeptoMail (créditos) recusa o envio.
 *
 * Só variáveis de ambiente, nenhum segredo no código:
 *   ZOHO_MAIL_CLIENT_ID, ZOHO_MAIL_CLIENT_SECRET, ZOHO_MAIL_REFRESH_TOKEN
 *   ZOHO_MAIL_DC=com            (opcional: com | eu | in | com.au | jp)
 *   ZOHO_MAIL_FROM=<endereço>   (opcional; padrão: endereço principal da conta)
 *
 * O remetente é sempre uma caixa da organização: a API não aceita `reply_to`.
 * Egress na 443, portanto funciona no Railway.
 */

const TIMEOUT_MS = 15000
const dc = () => process.env.ZOHO_MAIL_DC || 'com'

const cache = { token: null, expira: 0, conta: null }

export function zohoMailApiConfigurado() {
  return !!(process.env.ZOHO_MAIL_CLIENT_ID && process.env.ZOHO_MAIL_CLIENT_SECRET && process.env.ZOHO_MAIL_REFRESH_TOKEN)
}

async function http(url, opcoes = {}) {
  const ac = new AbortController()
  const t = setTimeout(() => ac.abort(), TIMEOUT_MS)
  try {
    const r = await fetch(url, { ...opcoes, signal: ac.signal })
    let corpo = null
    try { corpo = await r.json() } catch { corpo = null }
    return { status: r.status, corpo }
  } finally {
    clearTimeout(t)
  }
}

async function tokenDeAcesso() {
  if (cache.token && Date.now() < cache.expira) return cache.token
  const { status, corpo } = await http(`https://accounts.zoho.${dc()}/oauth/v2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: process.env.ZOHO_MAIL_CLIENT_ID,
      client_secret: process.env.ZOHO_MAIL_CLIENT_SECRET,
      refresh_token: process.env.ZOHO_MAIL_REFRESH_TOKEN,
    }),
  })
  if (status !== 200 || !corpo?.access_token) {
    throw new Error(`Zoho Mail: token recusado (HTTP ${status}${corpo?.error ? ` — ${corpo.error}` : ''})`)
  }
  cache.token = corpo.access_token
  cache.expira = Date.now() + Math.max(60, (corpo.expires_in || 3600) - 120) * 1000
  return cache.token
}

async function conta(token) {
  if (cache.conta) return cache.conta
  const { status, corpo } = await http(`https://mail.zoho.${dc()}/api/accounts`, {
    headers: { Authorization: `Zoho-oauthtoken ${token}` },
  })
  const c = corpo?.data?.[0]
  if (status !== 200 || !c?.accountId) throw new Error(`Zoho Mail: conta não encontrada (HTTP ${status})`)
  cache.conta = { id: c.accountId, endereco: process.env.ZOHO_MAIL_FROM || c.primaryEmailAddress }
  return cache.conta
}

const escapar = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

/** @returns {Promise<{enviado:true, messageId:string|null}>} — lança se o Zoho recusar. */
export async function enviarPorZohoMail({ to, subject, html, text }) {
  const token = await tokenDeAcesso()
  const c = await conta(token)
  const { status, corpo } = await http(`https://mail.zoho.${dc()}/api/accounts/${c.id}/messages`, {
    method: 'POST',
    headers: { Authorization: `Zoho-oauthtoken ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      fromAddress: c.endereco,
      toAddress: String(to),
      subject,
      content: html || `<pre style="font-family:inherit">${escapar(text || '')}</pre>`,
      mailFormat: 'html',
    }),
  })
  if (status !== 200 || corpo?.status?.code !== 200) {
    if (status === 401) cache.token = null
    const d = [`HTTP ${status}`, corpo?.status?.description, corpo?.data?.errorCode, corpo?.data?.moreInfo].filter(Boolean).join(' — ')
    throw new Error(`Zoho Mail recusou o envio: ${d}`)
  }
  return { enviado: true, messageId: corpo?.data?.messageId || null }
}
