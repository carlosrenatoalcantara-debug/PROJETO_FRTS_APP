/**
 * solicitacaoSiteService.js — serviço central de e-mail da Forte Solar.
 *
 * Usa o transporte que já existe (mailService → API HTTP do ZeptoMail/Zoho;
 * SMTP não sai do Railway). Destino da equipe é FIXO no servidor:
 *   ZOHO_TO_EMAIL (padrão renato@fortesolar.com.br).
 * Remetente: MAIL_FROM (caixa verificada no Zoho). Nenhum chamador escolhe o
 * destino da equipe; a confirmação vai só ao e-mail que o próprio visitante
 * informou, com texto fixo.
 *
 * Para os módulos do sistema: `notificarEquipe({...})` manda um aviso interno.
 * Nenhum módulo chama isso sozinho — cada uso novo é uma decisão explícita.
 */
import { enviarEmail } from './mailService.js'
import { templateSolicitacaoEquipe, templateConfirmacaoCliente, templateNotificacaoInterna } from './emailTemplatesSite.js'
import { urlPublica } from '../config/origens.js'

export const DESTINO_PADRAO = 'renato@fortesolar.com.br'

export function destinoEquipe() {
  const v = String(process.env.ZOHO_TO_EMAIL || '').trim()
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v : DESTINO_PADRAO
}

function logoUrl() {
  try { return urlPublica('/email/logo-forte-solar.png') } catch { return null }
}

/**
 * Envia a solicitação para a equipe e, se der certo, a confirmação ao cliente.
 * @param {object} s  `validarSolicitacao(...).dados`
 * @param {{ enviar?: Function }} [deps]  injeção para teste
 * @returns {Promise<{ equipe: {enviado:boolean, motivo?}, cliente: {enviado:boolean, motivo?} }>}
 */
export async function processarSolicitacao(s, { enviar = enviarEmail } = {}) {
  const logo = logoUrl()
  const paraEquipe = templateSolicitacaoEquipe(s, { logoUrl: logo })
  let equipe
  try {
    equipe = await enviar({ to: destinoEquipe(), subject: paraEquipe.subject, html: paraEquipe.html, text: paraEquipe.text, replyTo: s.cliente.email || null })
  } catch (e) {
    console.error(`[site] e-mail da equipe falhou (${s.tipo}): ${e?.message ?? e}`)
    equipe = { enviado: false, motivo: 'falha no envio' }
  }
  // Sem a equipe saber, não prometemos contato ao cliente.
  if (!equipe?.enviado) return { equipe, cliente: { enviado: false, motivo: 'equipe não recebeu' } }
  if (!s.cliente.email) return { equipe, cliente: { enviado: false, motivo: 'sem e-mail' } }

  const conf = templateConfirmacaoCliente({ nome: s.cliente.nome, rotulo: s.rotulo }, { logoUrl: logo })
  let cliente
  try {
    cliente = await enviar({ to: s.cliente.email, subject: conf.subject, html: conf.html, text: conf.text, replyTo: destinoEquipe() })
  } catch (e) {
    console.error(`[site] confirmação ao cliente falhou (${s.tipo}): ${e?.message ?? e}`)
    cliente = { enviado: false, motivo: 'falha no envio' }
  }
  return { equipe, cliente }
}

/**
 * Aviso interno para a equipe, a partir de qualquer módulo autorizado.
 * @param {{ titulo: string, introducao?: string, linhas?: {rotulo,valor}[], link?: string, rotuloLink?: string, replyTo?: string }} aviso
 */
export async function notificarEquipe(aviso, { enviar = enviarEmail } = {}) {
  const m = templateNotificacaoInterna(aviso, { logoUrl: logoUrl() })
  return enviar({ to: destinoEquipe(), subject: m.subject, html: m.html, text: m.text, replyTo: aviso.replyTo ?? null })
}

export default { processarSolicitacao, notificarEquipe, destinoEquipe }
