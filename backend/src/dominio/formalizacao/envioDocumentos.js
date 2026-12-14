/**
 * Envio de documentos ao cliente por e-mail (2026-12-14). Puro: valida e monta a mensagem.
 * O servidor NÃO guarda os arquivos: eles vêm da pasta do projeto (navegador), seguem no e-mail e somem.
 */
const EXT_TIPO = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', svg: 'image/svg+xml',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
}
export const LIMITE_TOTAL_BYTES = 10 * 1024 * 1024
export const LIMITE_ARQUIVOS = 12
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const nomeSeguro = (n) => String(n ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)

/** @returns {{ok:boolean, erros:string[], para?:string, anexos?:{nome,tipo,base64,bytes}[]}} */
export function validarEnvio({ para, arquivos } = {}) {
  const erros = []
  const dest = String(para ?? '').trim()
  if (!EMAIL.test(dest)) erros.push('Informe um e-mail de destino válido.')
  if (!Array.isArray(arquivos) || arquivos.length === 0) erros.push('Escolha ao menos um arquivo.')
  else if (arquivos.length > LIMITE_ARQUIVOS) erros.push(`No máximo ${LIMITE_ARQUIVOS} arquivos por e-mail.`)
  const anexos = []
  let total = 0
  for (const a of Array.isArray(arquivos) ? arquivos.slice(0, LIMITE_ARQUIVOS) : []) {
    const nome = nomeSeguro(a?.nome)
    const ext = nome.includes('.') ? nome.split('.').pop().toLowerCase() : ''
    const base64 = String(a?.base64 ?? '')
    if (!nome || !EXT_TIPO[ext]) { erros.push(`Tipo de arquivo não permitido: ${nome || '(sem nome)'}.`); continue }
    if (!base64 || /[^A-Za-z0-9+/=]/.test(base64)) { erros.push(`Conteúdo inválido: ${nome}.`); continue }
    const bytes = Math.floor((base64.length * 3) / 4) - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0)
    total += bytes
    anexos.push({ nome, tipo: EXT_TIPO[ext], base64, bytes })
  }
  if (total > LIMITE_TOTAL_BYTES) erros.push(`Os arquivos somam ${(total / 1048576).toFixed(1).replace('.', ',')} MB; o limite é 10 MB. Envie em dois e-mails.`)
  return erros.length ? { ok: false, erros } : { ok: true, erros: [], para: dest, anexos }
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

/** Texto padrão; o operador pode trocar a mensagem. */
export function montarMensagem({ clienteNome = null, projetoNome = null, empresaNome = 'Forte Solar', mensagem = null, nomes = [] } = {}) {
  const ola = clienteNome ? `Olá, ${clienteNome.split(' ')[0]}!` : 'Olá!'
  const corpo = String(mensagem ?? '').trim() || `Segue em anexo a documentação${projetoNome ? ` do projeto ${projetoNome}` : ''}.`
  const lista = nomes.length ? `\n\nArquivos:\n${nomes.map((n) => `- ${n}`).join('\n')}` : ''
  const text = `${ola}\n\n${corpo}${lista}\n\nQualquer dúvida, é só responder este e-mail.\n${empresaNome}`
  const html = `<p>${esc(ola)}</p><p>${esc(corpo).replace(/\n/g, '<br>')}</p>${nomes.length ? `<ul>${nomes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}<p>Qualquer dúvida, é só responder este e-mail.<br>${esc(empresaNome)}</p>`
  return { assunto: `Documentação${projetoNome ? ` - ${projetoNome}` : ''} - ${empresaNome}`, text, html }
}
