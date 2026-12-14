/**
 * mailService.js — P0-AUTH-MAIL-01 (FASE 2)
 *
 * Camada de transporte de e-mail via API HTTP do ZeptoMail (Zoho). Lê credenciais
 * ESTRITAMENTE de variáveis de ambiente — nenhum segredo no código.
 *
 *   ZEPTOMAIL_TOKEN=<Send Mail token do Mail Agent>
 *   MAIL_FROM=Forte Solar <nao-responda@fortesolar.com.br>   (remetente verificado)
 *   ZEPTOMAIL_API=https://cpaas.zoho.com/v1.1/email          (opcional; troca de região)
 *
 * POR QUE NÃO SMTP: o egress do Railway descarta as portas 25/465/587 (medido no
 * console do container: FAIL nas três, OK em 443). Nenhuma credencial SMTP funciona
 * de lá — só API HTTP na 443.
 *
 * Degrada com segurança: sem token, `enviarEmail` não lança — retorna
 * { enviado:false, motivo } — para que dev/homolog e os fluxos funcionem mesmo sem
 * credenciais, sem quebrar a request.
 */
import crypto from 'crypto'
import { enviarPorZohoMail, zohoMailApiConfigurado } from './zohoMailApi.js'

const API   = process.env.ZEPTOMAIL_API || 'https://cpaas.zoho.com/v1.1/email'
const TOKEN = process.env.ZEPTOMAIL_TOKEN || null
const FROM  = process.env.MAIL_FROM || process.env.SMTP_FROM || null

const TIMEOUT_MS = 15000

/**
 * O console do Zoho exibe o token já com o prefixo `Zoho-enczapikey `. Aceitar as
 * duas formas evita um 401 cuja única causa é a colagem ter vindo com o prefixo.
 */
function cabecalhoAutorizacao() {
  const t = String(TOKEN || '').trim()
  return /^Zoho-enczapikey\s/i.test(t) ? t : `Zoho-enczapikey ${t}`
}

export function smtpConfigurado() {
  return !!(TOKEN && FROM) || zohoMailApiConfigurado()
}

/** `Nome <endereco@dominio>` ou `endereco@dominio` → { address, name? }. */
function parseRemetente(valor) {
  const m = String(valor || '').match(/^\s*(.*?)\s*<\s*([^>]+)\s*>\s*$/)
  if (m) return m[1] ? { address: m[2], name: m[1] } : { address: m[2] }
  return { address: String(valor || '').trim() }
}

/**
 * Hosts conhecidos da API. O console mudou de `api.zeptomail.com` para
 * `cpaas.zoho.com` e contas antigas seguem atendidas pelo endereço antigo; um
 * token válido no host errado devolve 401, igual a um token inválido. O envio
 * usa `API`; só o diagnóstico percorre a lista para distinguir os dois casos.
 */
const HOSTS_CONHECIDOS = [
  'https://cpaas.zoho.com/v1.1/email',
  'https://api.zeptomail.com/v1.1/email',
  'https://api.zeptomail.eu/v1.1/email',
  'https://api.zeptomail.in/v1.1/email',
]

/** POST autenticado no ZeptoMail, com timeout. Devolve { status, corpo }. */
async function chamarApi(payload, endpoint = API) {
  const ac = new AbortController()
  const t = setTimeout(() => ac.abort(), TIMEOUT_MS)
  try {
    const r = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: cabecalhoAutorizacao(),
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
      signal: ac.signal,
    })
    let corpo = null
    try { corpo = await r.json() } catch { corpo = null }
    return { status: r.status, corpo }
  } finally {
    clearTimeout(t)
  }
}

/**
 * Teste do canal de envio — NÃO envia e-mail.
 *
 * Manda um payload deliberadamente vazio: com token válido o ZeptoMail responde
 * 400 (corpo inválido) sem enviar nada; com token inválido responde 401. É o que
 * separa "credencial errada" de "credencial certa" sem gastar um envio.
 *
 * @returns {Promise<{ok:boolean, api?, motivo?, erro?}>}
 */
export async function verificarTransporte() {
  if (!TOKEN) return { ok: false, motivo: 'ZEPTOMAIL_TOKEN não definido' }
  if (!FROM)  return { ok: false, motivo: 'MAIL_FROM não definido' }
  // Tamanho do token, nunca o valor: é o que separa uma colagem truncada de um
  // token simplesmente errado, sem expor a credencial.
  const tamanhoToken = String(TOKEN).trim().replace(/^Zoho-enczapikey\s+/i, '').length

  try {
    const { status, corpo } = await chamarApi({})
    if (status === 400) return { ok: true, api: API, remetente: FROM }
    if (status === 401 || status === 403) {
      // Antes de culpar o token, descobrir se ele é válido em outro host.
      const alternativas = []
      for (const host of HOSTS_CONHECIDOS) {
        if (host === API) continue
        try {
          const r = await chamarApi({}, host)
          if (r.status === 400) alternativas.push(host)
        } catch { /* host inacessível: não é resposta sobre o token */ }
      }
      if (alternativas.length) {
        return {
          ok: false,
          api: API,
          erro: `Token válido, mas em outro host. Defina ZEPTOMAIL_API=${alternativas[0]}`,
          status,
          tamanho_token: tamanhoToken,
        }
      }
      return {
        ok: false,
        api: API,
        erro: 'Token recusado em todos os hosts conhecidos do ZeptoMail',
        status,
        tamanho_token: tamanhoToken,
      }
    }
    return { ok: false, api: API, erro: corpo?.message || `HTTP ${status}`, status, tamanho_token: tamanhoToken }
  } catch (e) {
    return { ok: false, api: API, erro: e.name === 'AbortError' ? 'Timeout na API' : e.message }
  }
}

/**
 * Envia um e-mail. Não lança quando o canal não está configurado.
 * `replyTo` (opcional): endereço que recebe a resposta.
 * @returns {Promise<{enviado:boolean, messageId?, motivo?}>}
 */
export async function enviarEmail({ to, subject, html, text, replyTo = null, anexos = [] }) {
  // Anexos (2026-12-14): só o ZeptoMail leva (base64 no corpo). Sem ele, não envia sem os arquivos em silêncio.
  if (anexos.length && !(TOKEN && FROM)) return { enviado: false, motivo: 'Envio com anexos exige o ZeptoMail configurado' }
  if (!smtpConfigurado()) {
    console.warn(`[mailService] canal de e-mail não configurado — e-mail para ${to} NÃO enviado ("${subject}")`)
    return { enviado: false, motivo: 'Canal de e-mail não configurado' }
  }

  // Sem ZeptoMail (ou com ele recusando, ex.: créditos esgotados), usa a API do Zoho Mail.
  if (!(TOKEN && FROM)) return enviarPorZohoMail({ to, subject, html, text })
  try {
    return await enviarPeloZeptoMail({ to, subject, html, text, replyTo, anexos })
  } catch (e) {
    if (anexos.length || !zohoMailApiConfigurado()) throw e
    console.warn(`[mailService] ${e.message} — tentando pela API do Zoho Mail`)
    return enviarPorZohoMail({ to, subject, html, text })
  }
}

async function enviarPeloZeptoMail({ to, subject, html, text, replyTo, anexos = [] }) {

  const payload = {
    from: parseRemetente(FROM),
    to: [{ email_address: { address: String(to) } }],
    subject,
    ...(html ? { htmlbody: html } : {}),
    ...(text ? { textbody: text } : {}),
    // Responder vai para quem pediu (ex.: visitante do site), não para o remetente automático.
    ...(replyTo ? { reply_to: [{ address: String(replyTo) }] } : {}),
    ...(anexos.length ? { attachments: anexos.map((a) => ({ name: a.nome, mime_type: a.tipo, content: a.base64 })) } : {}),
  }

  const { status, corpo } = await chamarApi(payload)
  if (status !== 200 && status !== 201) {
    // A mensagem do ZeptoMail entra no erro; o token nunca é registrado.
    // O ZeptoMail devolve o erro em `error: { code, message, details: [{ code, message }] }`.
    const e = corpo?.error
    const det = Array.isArray(e?.details) ? e.details.map((d) => [d?.code, d?.message].filter(Boolean).join(' ')).join('; ') : ''
    const detalhe = [`HTTP ${status}`, e?.code, e?.message, det, corpo?.data?.message, corpo?.message].filter(Boolean).join(' — ')
    throw new Error(`ZeptoMail recusou o envio: ${detalhe}`)
  }
  return { enviado: true, messageId: corpo?.request_id || null }
}

// ─── Tokens de acesso (convite/reset) ─────────────────────────────────────────

/** Gera um token bruto (enviado por e-mail) + seu hash (persistido no banco). */
export function gerarToken() {
  const raw = crypto.randomBytes(32).toString('hex')
  const hash = hashToken(raw)
  return { raw, hash }
}

/** SHA-256 do token bruto — só o hash é guardado no Atlas. */
export function hashToken(raw) {
  return crypto.createHash('sha256').update(String(raw)).digest('hex')
}
