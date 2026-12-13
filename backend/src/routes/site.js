/**
 * /api/site — entrada PÚBLICA do site institucional (fortesolar.com.br).
 *
 * Montada ANTES do CORS global: o site não é o app e não recebe credenciais.
 * Aqui o CORS é próprio, sem cookies, só para as origens do site
 * (SITE_ORIGENS, padrão www e raiz de fortesolar.com.br), só POST.
 *
 *   POST /api/site/solicitacoes  { tipo, cliente:{nome,email,telefone}, entradas[], resultado[], mensagem?, pagina?, iniciado_em?, site_url? }
 *   → 200 { ok:true, equipe_notificada, confirmacao_enviada }
 *   → 400 dados inválidos | 403 origem | 429 limite | 502 e-mail não saiu
 *
 * Não grava no banco. Não aceita destinatário. Corpo máximo 20 KB.
 */
import express, { Router } from 'express'
import { validarSolicitacao } from '../dominio/site/solicitacaoSite.js'
import { limitadorSite } from '../services/limiteSolicitacoesSite.js'
import { processarSolicitacao } from '../services/solicitacaoSiteService.js'
import { normalizarOrigem } from '../config/origens.js'
import { ipDoCliente } from '../security/ipDoCliente.js'

const PADRAO = ['https://www.fortesolar.com.br', 'https://fortesolar.com.br']

export function origensDoSite() {
  const extra = String(process.env.SITE_ORIGENS || '').split(',').map(normalizarOrigem).filter(Boolean)
  return new Set([...PADRAO, ...extra])
}

const router = Router()

// CORS só deste bloco. Origem fora da lista: sem cabeçalho e 403 no POST.
router.use((req, res, next) => {
  const origem = req.headers.origin
  const permitida = origem && origensDoSite().has(origem)
  if (permitida) {
    res.set('Access-Control-Allow-Origin', origem)
    res.set('Vary', 'Origin')
    res.set('Access-Control-Allow-Methods', 'POST, OPTIONS')
    res.set('Access-Control-Allow-Headers', 'Content-Type')
    res.set('Access-Control-Max-Age', '600')
  }
  if (req.method === 'OPTIONS') return res.status(permitida ? 204 : 403).end()
  res.set('Cache-Control', 'no-store')
  // Navegador sempre manda Origin em POST cross-site; sem ela (curl, robô) não passa.
  if (!permitida) return res.status(403).json({ ok: false, codigo: 'ORIGEM_NAO_AUTORIZADA', erro: 'Origem não autorizada.' })
  next()
})

router.use(express.json({ limit: '20kb' }))

router.post('/solicitacoes', async (req, res) => {
  const v = validarSolicitacao(req.body)
  if (!v.ok) return res.status(400).json({ ok: false, codigo: 'DADOS_INVALIDOS', erros: v.erros })
  // Robô: responde como sucesso e não envia nada.
  if (v.robo) return res.json({ ok: true, equipe_notificada: true, confirmacao_enviada: true })

  const chave = { ip: ipDoCliente(req), email: v.dados.cliente.email || `tel:${v.dados.cliente.telefone}` }
  const lim = limitadorSite.verificar(chave)
  if (!lim.ok) {
    res.set('Retry-After', String(lim.espera_s))
    return res.status(429).json({ ok: false, codigo: 'LIMITE', erro: lim.motivo })
  }
  limitadorSite.registrar(chave)

  const r = await processarSolicitacao(v.dados)
  if (!r.equipe?.enviado) {
    return res.status(502).json({ ok: false, codigo: 'EMAIL_NAO_ENVIADO', erro: 'Não conseguimos registrar agora. Fale com a gente pelo WhatsApp.' })
  }
  return res.json({ ok: true, equipe_notificada: true, confirmacao_enviada: !!r.cliente?.enviado })
})

// JSON malformado ou corpo grande demais: resposta curta, sem pilha.
router.use((err, _req, res, _next) => {
  const status = err?.type === 'entity.too.large' ? 413 : 400
  res.status(status).json({ ok: false, codigo: status === 413 ? 'CORPO_GRANDE' : 'JSON_INVALIDO', erro: 'Solicitação inválida.' })
})

export default router
