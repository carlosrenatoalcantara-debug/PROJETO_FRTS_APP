/**
 * emailTemplatesSite.js — e-mails do site institucional e avisos internos.
 *
 * Identidade do site fortesolar.com.br (verde #24533f / #397b62, amarelo #f4bb19).
 * CSS inline e tabelas: é o que Gmail, Outlook e celular renderizam igual.
 * Todo texto vindo do visitante passa por `escapar` — nada vira HTML ou link.
 *
 * Modelos:
 *   templateSolicitacaoEquipe  — nova solicitação do site (simulação, orçamento, contato)
 *   templateConfirmacaoCliente — confirmação ao visitante
 *   templateNotificacaoInterna — aviso interno genérico para módulos do sistema
 */

const COR = { deep: '#24533f', forest: '#397b62', sun: '#f4bb19', ink: '#263c32', muted: '#687a70', line: '#e4ece6', fundo: '#f4f7f2' }
const FONTE = "-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
const SITE = 'https://www.fortesolar.com.br'
const ASSINATURA = 'Energia Inteligente para um futuro melhor.'

export function escapar(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}

/** Data/hora de Brasília, por extenso curto: 12/12/2026 14:05. */
export function dataHoraBrasilia(iso) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' })
}

function moldura({ preheader = '', logoUrl, titulo, corpoHtml, rodapeHtml }) {
  const logo = logoUrl
    ? `<img src="${escapar(logoUrl)}" width="180" alt="Forte Solar" style="display:block;border:0;max-width:180px;height:auto;">`
    : `<span style="font-family:${FONTE};font-size:22px;font-weight:700;color:${COR.forest};">Forte <span style="color:${COR.sun};font-weight:400;">Solar</span></span>`
  return `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapar(titulo)}</title></head>
<body style="margin:0;padding:0;background:${COR.fundo};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapar(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${COR.fundo};padding:24px 12px;">
<tr><td align="center">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid ${COR.line};">
    <tr><td style="background:#ffffff;padding:18px 28px 14px;">${logo}</td></tr>
    <tr><td style="height:5px;line-height:5px;font-size:0;background:${COR.forest};border-bottom:3px solid ${COR.sun};">&nbsp;</td></tr>
    <tr><td style="padding:28px 28px 8px;font-family:${FONTE};color:${COR.ink};">
      <h1 style="margin:0 0 14px;font-size:21px;line-height:1.3;color:${COR.deep};">${escapar(titulo)}</h1>
      ${corpoHtml}
    </td></tr>
    <tr><td style="padding:18px 28px 24px;font-family:${FONTE};border-top:1px solid ${COR.line};">
      <p style="margin:0 0 4px;font-size:14px;font-weight:700;color:${COR.deep};">Forte Solar</p>
      <p style="margin:0 0 10px;font-size:13px;color:${COR.forest};font-style:italic;">${ASSINATURA}</p>
      <p style="margin:0;font-size:12px;line-height:1.5;color:${COR.muted};">${rodapeHtml}</p>
    </td></tr>
  </table>
</td></tr></table>
</body></html>`
}

const p = (html) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;">${html}</p>`

/** Tabela de duas colunas; linhas sem valor não entram. */
function tabela(titulo, linhas) {
  const validas = linhas.filter((l) => l && l.valor !== undefined && l.valor !== null && String(l.valor).trim() !== '')
  if (!validas.length) return ''
  const tr = validas.map((l, i) => `<tr style="background:${i % 2 ? '#ffffff' : '#f8fbf6'};">
      <td style="padding:8px 10px;font-size:13px;color:${COR.muted};width:42%;vertical-align:top;">${escapar(l.rotulo)}</td>
      <td style="padding:8px 10px;font-size:14px;color:${COR.ink};font-weight:600;vertical-align:top;">${l.html ?? escapar(l.valor)}</td></tr>`).join('')
  return `<h2 style="margin:18px 0 8px;font-size:13px;letter-spacing:.06em;text-transform:uppercase;color:${COR.forest};">${escapar(titulo)}</h2>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${COR.line};border-radius:8px;border-collapse:separate;overflow:hidden;">${tr}</table>`
}

const telefoneLegivel = (d) => {
  if (!d) return ''
  const n = d.startsWith('55') && d.length >= 12 ? d.slice(2) : d
  return n.length === 11 ? `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}` : n.length === 10 ? `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}` : d
}

const ASSUNTO = { simulacao: 'Simulação recebida', orcamento: 'Solicitação de orçamento', contato: 'Nova mensagem do site' }

/**
 * E-mail para a equipe. `s` é a saída de `validarSolicitacao(...).dados`.
 */
export function templateSolicitacaoEquipe(s, { logoUrl = null } = {}) {
  const tel = telefoneLegivel(s.cliente.telefone)
  const wa = s.cliente.telefone ? `https://wa.me/${s.cliente.telefone.length <= 11 ? '55' : ''}${s.cliente.telefone}` : null
  const contato = tabela('Interessado', [
    { rotulo: 'Nome', valor: s.cliente.nome },
    { rotulo: 'Telefone', valor: tel, html: wa ? `${escapar(tel)} · <a href="${wa}" style="color:${COR.forest};">WhatsApp</a>` : null },
    { rotulo: 'E-mail', valor: s.cliente.email, html: s.cliente.email ? `<a href="mailto:${escapar(s.cliente.email)}" style="color:${COR.forest};">${escapar(s.cliente.email)}</a>` : null },
    { rotulo: 'Modalidade', valor: s.rotulo },
    { rotulo: 'Data e hora', valor: dataHoraBrasilia(s.recebido_em) },
    { rotulo: 'Origem', valor: s.origem === 'sistema' ? 'Sistema Forte Solar' : 'Site fortesolar.com.br' },
    { rotulo: 'Página', valor: s.pagina },
  ])
  const msg = s.mensagem
    ? `<h2 style="margin:18px 0 8px;font-size:13px;letter-spacing:.06em;text-transform:uppercase;color:${COR.forest};">Mensagem</h2>
       <div style="padding:12px 14px;border-left:4px solid ${COR.sun};background:#fffbea;font-size:14px;line-height:1.6;white-space:pre-line;">${escapar(s.mensagem)}</div>`
    : ''
  const corpoHtml = p(`Chegou uma nova solicitação pelo ${s.origem === 'sistema' ? 'sistema' : 'site'}.${s.cliente.email ? ' Responder a este e-mail fala direto com o interessado.' : ' O interessado não informou e-mail: retorne pelo telefone.'}`)
    + contato
    + tabela('Dados informados', s.entradas)
    + tabela('Resultado preliminar', s.resultado)
    + msg
  const assunto = `${ASSUNTO[s.modelo] ?? 'Nova solicitação'} — ${s.rotulo} — ${s.cliente.nome}`
  const texto = [
    `${s.rotulo} — ${dataHoraBrasilia(s.recebido_em)}`,
    `Nome: ${s.cliente.nome}`, tel ? `Telefone: ${tel}` : null, s.cliente.email ? `E-mail: ${s.cliente.email}` : null,
    s.entradas.length ? '\nDados informados:' : null, ...s.entradas.map((l) => `- ${l.rotulo}: ${l.valor}`),
    s.resultado.length ? '\nResultado preliminar:' : null, ...s.resultado.map((l) => `- ${l.rotulo}: ${l.valor}`),
    s.mensagem ? `\nMensagem:\n${s.mensagem}` : null,
  ].filter((x) => x !== null).join('\n')
  return {
    subject: assunto.replace(/[\r\n]+/g, ' ').slice(0, 180),
    html: moldura({ preheader: `${s.rotulo} de ${s.cliente.nome}`, logoUrl, titulo: ASSUNTO[s.modelo] ?? 'Nova solicitação', corpoHtml, rodapeHtml: 'Aviso automático do sistema Forte Solar. Os valores são os que o interessado informou ou a estimativa preliminar do site — não são proposta.' }),
    text: texto,
  }
}

/** Confirmação ao visitante. Texto fixo; só o primeiro nome vem dele (escapado). */
export function templateConfirmacaoCliente({ nome, rotulo }, { logoUrl = null } = {}) {
  const primeiro = String(nome ?? '').trim().split(/\s+/)[0]?.slice(0, 40) || ''
  const ola = primeiro ? `Olá, ${escapar(primeiro)}.` : 'Olá.'
  const corpoHtml = p(ola)
    + p('Recebemos sua solicitação na Forte Solar.')
    + p('Nossa equipe recebeu os dados da sua simulação e entrará em contato para dar continuidade ao atendimento.')
    + p('Obrigado por escolher a Forte Solar.')
    + `<p style="margin:16px 0 18px;font-size:13px;color:${COR.muted};">Solicitação: ${escapar(rotulo)}</p>`
  return {
    subject: 'Recebemos sua solicitação — Forte Solar',
    html: moldura({ preheader: 'Nossa equipe entrará em contato.', logoUrl, titulo: 'Solicitação recebida', corpoHtml, rodapeHtml: `Você recebeu esta mensagem porque preencheu um formulário em <a href="${SITE}" style="color:${COR.forest};">fortesolar.com.br</a>. Se não foi você, ignore este e-mail.` }),
    text: `${primeiro ? `Olá, ${primeiro}.` : 'Olá.'}\n\nRecebemos sua solicitação na Forte Solar.\nNossa equipe recebeu os dados da sua simulação e entrará em contato para dar continuidade ao atendimento.\nObrigado por escolher a Forte Solar.\n${ASSINATURA}`,
  }
}

/** Aviso interno genérico para os módulos do sistema (CRM, propostas, ...). */
export function templateNotificacaoInterna({ titulo, introducao = '', linhas = [], link = null, rotuloLink = 'Abrir no sistema' }, { logoUrl = null } = {}) {
  const botao = link
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:18px 0;"><tr><td style="border-radius:8px;background:${COR.forest};">
        <a href="${escapar(link)}" style="display:inline-block;padding:11px 22px;font-family:${FONTE};font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;">${escapar(rotuloLink)}</a></td></tr></table>`
    : ''
  const corpoHtml = (introducao ? p(escapar(introducao)) : '') + tabela('Detalhes', linhas) + botao
  return {
    subject: String(titulo).replace(/[\r\n]+/g, ' ').slice(0, 180),
    html: moldura({ preheader: introducao, logoUrl, titulo, corpoHtml, rodapeHtml: 'Aviso interno do sistema Forte Solar.' }),
    text: [titulo, introducao, ...linhas.map((l) => `- ${l.rotulo}: ${l.valor}`), link].filter(Boolean).join('\n'),
  }
}

export default { templateSolicitacaoEquipe, templateConfirmacaoCliente, templateNotificacaoInterna, escapar, dataHoraBrasilia }
