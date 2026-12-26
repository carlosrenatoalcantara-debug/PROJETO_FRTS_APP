/**
 * /api/charge-portal — área do síndico. Fora do login da equipe: só aceita a
 * sessão própria (services/chargePortalService.js). O relatório interno não
 * existe aqui: o tipo do PDF é fixo.
 */
import { Router } from 'express'
import { limitePorChave } from '../security/limitePorChave.js'
import { ipDoCliente } from '../security/ipDoCliente.js'
import * as P from '../services/chargePortalService.js'
import { ErroCharge } from '../services/chargeService.js'
import { enviarPdf } from './charge.js'

const router = Router()
const QUINZE_MIN = 15 * 60 * 1000
export const falhasPorConta = limitePorChave({ max: 5, janelaMs: QUINZE_MIN })
export const falhasPorIp = limitePorChave({ max: 30, janelaMs: QUINZE_MIN })
export const linksPorIp = limitePorChave({ max: 20, janelaMs: 60 * 60 * 1000 })

const tratar = (fn) => async (req, res) => {
  res.set('Cache-Control', 'no-store')
  try { await fn(req, res) } catch (e) {
    if (e instanceof ErroCharge) return res.status(e.status).json({ erro: e.message, codigo: e.codigo })
    if (e?.name === 'CastError') return res.status(404).json({ erro: 'Relatório não encontrado.', codigo: 'RELATORIO_NAO_ENCONTRADO' })
    console.error('[CHARGE-PORTAL]', req.method, e?.name)   // sem a mensagem: pode citar dado pessoal
    return res.status(500).json({ erro: 'Não foi possível concluir agora.', codigo: 'PORTAL_ERRO' })
  }
}
const muitas = (res, espera_s) => res.set('Retry-After', String(espera_s)).status(429).json({ erro: 'Muitas tentativas. Tente novamente em alguns minutos.', codigo: 'LIMITE' })

router.post('/entrar', tratar(async (req, res) => {
  const conta = P.emailLimpo(req.body?.email); const ip = ipDoCliente(req)
  const bloqueio = [falhasPorConta.excedeu(conta), falhasPorIp.excedeu(ip)].find((r) => !r.ok)
  if (bloqueio) return muitas(res, bloqueio.espera_s)
  const token = await P.entrar(req.body ?? {})
  if (!token) {
    falhasPorConta.registrar(conta); falhasPorIp.registrar(ip)
    return res.status(401).json({ erro: 'E-mail ou senha incorretos.', codigo: 'CREDENCIAL' })
  }
  falhasPorConta.limpar(conta)
  res.json({ token })
}))

router.post('/senha', tratar(async (req, res) => {
  const ip = ipDoCliente(req); const r = linksPorIp.excedeu(ip)
  if (!r.ok) return muitas(res, r.espera_s)
  linksPorIp.registrar(ip)
  await P.definirSenha(req.body ?? {})
  res.json({ sucesso: true })
}))

const comSessao = (fn) => tratar(async (req, res) => {
  const acesso = await P.acessoDoToken(req.headers.authorization?.match(/^Bearer (.+)$/)?.[1])
  if (!acesso) return res.status(401).json({ erro: 'Entre novamente.', codigo: 'SESSAO' })
  await fn(req, res, acesso)
})
router.get('/relatorios', comSessao(async (_q, res, a) => res.json(await P.relatoriosDoAcesso(a))))
router.get('/relatorios/:id/pdf', comSessao(async (req, res, a) => enviarPdf(res, a.empresa_id, await P.relatorioParaPdf(a, req.params.id), 'cliente')))

export default router
