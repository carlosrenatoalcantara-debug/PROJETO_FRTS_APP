/**
 * 🔐 Secure Authentication Routes
 * JWT + bcrypt + Rate Limiting + Audit Logging
 */

import express from 'express'
import mongoose from 'mongoose'
import { JWTService, AuditLogger, ValidationService } from '../security/index.js'
import { createRateLimiter, authenticateToken } from '../security/auth-middleware.js'
import User from '../models/User.js'
import { SessaoRevogada } from '../models/SessaoRevogada.js'
import { hashToken, gerarToken, enviarEmail } from '../services/mailService.js'
import { templateReset } from '../services/emailTemplates.js'
import { urlPublica } from '../config/origens.js'
import { limitePorChave } from '../security/limitePorChave.js'
import { ipDoCliente } from '../security/ipDoCliente.js'

const router = express.Router()
const jwtService = new JWTService()
const auditLogger = new AuditLogger()

// Freio do login, por FALHA (login certo não conta): por conta, que não dá
// para falsificar, e por IP. O limite antigo contava todo login por IP — o
// escritório inteiro sai pelo mesmo IP e travava com 5 entradas em 15 min —
// e era contornável trocando o X-Forwarded-For (trust proxy).
const QUINZE_MIN = 15 * 60 * 1000
export const falhasPorConta = limitePorChave({ max: 5, janelaMs: QUINZE_MIN })
export const falhasPorIp = limitePorChave({ max: 30, janelaMs: QUINZE_MIN })
const emailNormalizado = (e) => String(e ?? '').trim().toLowerCase()
function freioLogin(req, res, next) {
  const conta = falhasPorConta.excedeu(emailNormalizado(req.body?.email))
  const ip = falhasPorIp.excedeu(ipDoCliente(req))
  const bloqueio = !conta.ok ? conta : (!ip.ok ? ip : null)
  if (!bloqueio) return next()
  res.set('Retry-After', String(bloqueio.espera_s))
  return res.status(429).json({
    success: false,
    error: 'Muitas tentativas. Tente novamente em alguns minutos.',
    code: 'RATE_LIMIT_EXCEEDED',
    retryAfter: bloqueio.espera_s,
  })
}
void createRateLimiter

/**
 * POST /auth/login
 * Login com email e senha
 */
router.post('/login', freioLogin, async (req, res, next) => {
  try {
    const { email, password } = req.body

    // ✅ Validar entrada
    if (!ValidationService.isValidEmail(email) || !password) {
      auditLogger.logAuthFailure({
        email: email || 'invalid',
        reason: 'INVALID_INPUT',
        ip: ipDoCliente(req),
        userAgent: req.get('user-agent'),
      })
      return res.status(400).json({
        success: false,
        error: 'Email e senha são obrigatórios',
        code: 'INVALID_INPUT',
      })
    }

    // A força da senha NÃO é validada aqui. Esta é a verificação de uma senha
    // já existente, não a definição de uma nova: aplicar a política de
    // complexidade no login rejeitaria com 400 a senha CORRETA de qualquer
    // usuário cadastrado antes da política — antes mesmo de consultar o banco.
    // A política continua valendo onde a senha é definida (registro e reset).

    // FAIL-CLOSED: sem banco não há como verificar credencial. Nunca autenticar
    // por fallback — é exatamente assim que o bloco demo removido abaixo
    // concedia sessão de administrador sem consultar o MongoDB.
    if (mongoose.connection.readyState !== 1) {
      auditLogger.logAuthFailure({
        email, reason: 'DB_OFFLINE', ip: ipDoCliente(req), userAgent: req.get('user-agent'),
      })
      return res.status(503).json({
        success: false,
        error: 'Serviço de autenticação indisponível.',
        code: 'DB_OFFLINE',
      })
    }

    // Resposta única para inexistente / senha errada / inativo: distingui-las
    // permitiria enumerar usuários. O motivo real vai só para a auditoria.
    const negarCredencial = (reason) => {
      falhasPorConta.registrar(emailNormalizado(email))
      falhasPorIp.registrar(ipDoCliente(req))
      auditLogger.logAuthFailure({ email, reason, ip: ipDoCliente(req), userAgent: req.get('user-agent') })
      return res.status(401).json({
        success: false,
        error: 'Credenciais inválidas',
        code: 'INVALID_CREDENTIALS',
      })
    }

    const user = await User.findOne({ email })
    if (!user) return negarCredencial('USER_NOT_FOUND')
    if (user.ativo === false) return negarCredencial('USER_INACTIVE')

    const senhaValida = await user.compararSenha(password)
    if (!senhaValida) return negarCredencial('INVALID_PASSWORD')

    // M-4: sem organização o token não abre nenhum dado de negócio
    // (exigirOrganizacao devolveria 403 em toda rota TENANT). Recusar aqui, com
    // código próprio, é mais honesto que entregar uma sessão que não funciona.
    if (user.empresa_id == null) {
      auditLogger.logAuthFailure({
        email, reason: 'TENANT_AUSENTE', ip: ipDoCliente(req), userAgent: req.get('user-agent'),
      })
      return res.status(403).json({
        success: false,
        error: 'Usuário sem organização vinculada. Contate o administrador.',
        code: 'TENANT_AUSENTE',
      })
    }

    falhasPorConta.limpar(emailNormalizado(email))
    user.ultimo_login = new Date()
    await user.save()

    // `role` alimenta o RBAC: decodificarUsuario lê `d.perfil || d.role` e
    // normalizarPerfil converte para o perfil da matriz.
    const { accessToken, refreshToken, expiresIn } = jwtService.generateTokenPair({
      id: user._id.toString(),
      email: user.email,
      role: user.perfil,
      permissions: [],
      empresa_id: user.empresa_id,   // SSOT-P3 — M-4: vem do usuário, nunca inventado
    })

    // 📋 Log de sucesso
    auditLogger.logAuthSuccess({
      userId: user._id.toString(),
      email: user.email,
      method: 'password',
      ip: ipDoCliente(req),
      userAgent: req.get('user-agent'),
    })

    // ✅ Retornar tokens
    res.json({
      success: true,
      accessToken,
      refreshToken,
      expiresIn,
      user: {
        id: user._id.toString(),
        email: user.email,
        nome: user.nome,
        role: user.perfil,
      },
    })
  } catch (error) {
    auditLogger.logError(error, {
      endpoint: '/auth/login',
      ip: ipDoCliente(req),
    })
    next(error)
  }
})

/**
 * POST /auth/refresh
 * Renovar access token usando refresh token
 */
router.post('/refresh', async (req, res) => {
  try {
    const { refreshToken } = req.body

    if (!refreshToken) {
      return res.status(401).json({
        success: false,
        error: 'Refresh token não fornecido',
        code: 'NO_REFRESH_TOKEN',
      })
    }

    // ✅ Validar refresh token
    const decoded = jwtService.verifyRefreshToken(refreshToken)

    // Conta desativada ou excluída não renova: antes, o refresh de 7 dias
    // seguia emitindo acesso para quem já tinha sido desligado. Banco fora do
    // ar: renova (mesma regra do authenticateToken), para não derrubar a equipe.
    if (mongoose.connection.readyState === 1) {
      const u = await User.findById(decoded.sub).select('ativo').lean().catch(() => null)
      if (!u || u.ativo === false) {
        return res.status(401).json({ success: false, error: 'Usuário inativo', code: 'USER_INACTIVE' })
      }
      // Sessão encerrada pelo Sair não renova.
      if (await SessaoRevogada.exists({ hash: hashToken(refreshToken) })) {
        return res.status(401).json({ success: false, error: 'Sessão encerrada', code: 'SESSION_REVOKED' })
      }
    }

    // ✅ Gerar novo access token
    const newAccessToken = jwtService.generateAccessToken({
      sub: decoded.sub,
      email: decoded.email,
      role: decoded.role,
      permissions: decoded.permissions,
      empresa_id: decoded.empresa_id ?? null,   // SSOT-P3 — M-4: propaga no refresh
    })

    res.json({
      success: true,
      accessToken: newAccessToken,
      expiresIn: 900, // 15 minutos
    })
  } catch (error) {
    console.error('[AUTH] Refresh token error:', error.message)
    res.status(401).json({
      success: false,
      error: 'Refresh token inválido ou expirado',
      code: 'INVALID_REFRESH_TOKEN',
    })
  }
})

/**
 * GET /auth/verify
 * Verificar se token é válido
 */
router.get('/verify', authenticateToken, (req, res) => {
  res.json({
    success: true,
    message: 'Token válido',
    user: {
      id: req.user.sub,
      email: req.user.email,
      role: req.user.role,
    },
  })
})

/**
 * POST /auth/logout — { refreshToken }
 * Encerra ESTA sessão no servidor: o refresh token deixa de renovar. Quem prova
 * a posse é o próprio refresh token (assinatura conferida), e não o access
 * token, que costuma já ter vencido na hora de sair. O access token emitido
 * vale até o fim dos seus 15 minutos. Outros aparelhos seguem conectados.
 */
router.post('/logout', async (req, res) => {
  let sessao
  try {
    sessao = jwtService.verifyRefreshToken(req.body?.refreshToken)
  } catch {
    // Vencido, ausente ou inválido: já não renova nada.
    return res.json({ success: true, message: 'Sessão já encerrada' })
  }
  try {
    const hash = hashToken(req.body.refreshToken)
    await SessaoRevogada.updateOne({ hash }, { $setOnInsert: { hash, expira_em: new Date(sessao.exp * 1000) } }, { upsert: true })
  } catch (error) {
    if (error?.code !== 11000) {   // 11000 = dois cliques em Sair ao mesmo tempo
      console.error('[AUTH] Logout:', error.message)
      return res.status(503).json({ success: false, error: 'Não foi possível encerrar a sessão no servidor', code: 'LOGOUT_FAILED' })
    }
  }
  auditLogger.logAuthSuccess({ userId: sessao.sub, email: sessao.email, method: 'logout', ip: ipDoCliente(req) })
  return res.json({ success: true, message: 'Logout realizado com sucesso' })
})

/**
 * POST /auth/reset-password — "Esqueci a senha" da tela de login (público).
 * A tela já chamava esta rota, que não existia. Resposta SEMPRE igual, exista
 * ou não a conta (não revela quem é usuário). Envia o mesmo e-mail do reset
 * feito pelo administrador: link de uso único, 30 minutos.
 */
export const pedidosResetPorIp = limitePorChave({ max: 5, janelaMs: 60 * 60 * 1000 })
export const pedidosResetPorConta = limitePorChave({ max: 3, janelaMs: 60 * 60 * 1000 })
const RESPOSTA_RESET = { success: true, mensagem: 'Se o e-mail estiver cadastrado, enviaremos um link para redefinir a senha.' }
router.post('/reset-password', async (req, res) => {
  try {
    const email = emailNormalizado(req.body?.email)
    if (!ValidationService.isValidEmail(email)) {
      return res.status(400).json({ success: false, error: 'Informe um e-mail válido.', code: 'INVALID_INPUT' })
    }
    const ip = ipDoCliente(req)
    const lim = !pedidosResetPorIp.excedeu(ip).ok ? pedidosResetPorIp.excedeu(ip) : pedidosResetPorConta.excedeu(email)
    if (!lim.ok) {
      res.set('Retry-After', String(lim.espera_s))
      return res.status(429).json({ success: false, error: 'Muitos pedidos. Tente novamente mais tarde.', code: 'RATE_LIMIT_EXCEEDED' })
    }
    pedidosResetPorIp.registrar(ip)
    pedidosResetPorConta.registrar(email)
    if (mongoose.connection.readyState !== 1) {
      return res.status(503).json({ success: false, error: 'Serviço indisponível. Tente mais tarde.', code: 'DB_OFFLINE' })
    }

    const user = await User.findOne({ email })
    if (!user || user.ativo === false || user.empresa_id == null) {
      auditLogger.logAuthFailure({ email, reason: 'RESET_SEM_CONTA', ip, userAgent: req.get('user-agent') })
      return res.json(RESPOSTA_RESET)
    }
    const { raw, hash } = gerarToken()
    user.reset_token_hash = hash
    user.reset_token_expira = new Date(Date.now() + 30 * 60 * 1000)
    user.reset_token_usado = false
    user.reset_token_tipo = 'reset'
    await user.save()   // a senha atual segue valendo até o link ser usado

    const tpl = templateReset({ nome: user.nome, link: urlPublica(`/redefinir-senha?token=${raw}`), validadeMinutos: 30 })
    try {
      await enviarEmail({ to: user.email, subject: tpl.subject, html: tpl.html })
      auditLogger.logAuthSuccess({ userId: user._id.toString(), email: user.email, method: 'password_reset_request', ip })
    } catch (e) {
      console.error('[AUTH] reset-password: e-mail não saiu:', e.message)
    }
    return res.json(RESPOSTA_RESET)
  } catch (error) {
    console.error('[AUTH] reset-password:', error.message)
    return res.status(500).json({ success: false, error: 'Não foi possível processar o pedido.' })
  }
})

/**
 * POST /auth/redefinir-senha — P0-AUTH-MAIL-01 (público)
 * Consome o token enviado por e-mail (convite/reset) e define a nova senha.
 * Token de uso único: validado por hash, expiração e flag `usado`.
 */
export const tentativasRedefinirPorIp = limitePorChave({ max: 20, janelaMs: 60 * 60 * 1000 })
router.post('/redefinir-senha', async (req, res) => {
  try {
    const ipRedef = ipDoCliente(req)
    if (!tentativasRedefinirPorIp.excedeu(ipRedef).ok) {
      return res.status(429).json({ success: false, error: 'Muitas tentativas. Tente mais tarde.', code: 'RATE_LIMIT_EXCEEDED' })
    }
    tentativasRedefinirPorIp.registrar(ipRedef)
    const { token, novaSenha } = req.body || {}
    if (!token || !novaSenha) {
      return res.status(400).json({ success: false, error: 'token e novaSenha são obrigatórios', code: 'INVALID_INPUT' })
    }
    const pwd = ValidationService.validatePassword(novaSenha)
    if (!pwd.isValid) {
      return res.status(400).json({ success: false, error: 'Senha fraca. Requer: 12+ chars, maiúscula, minúscula, número, caractere especial', feedback: pwd.feedback, code: 'WEAK_PASSWORD' })
    }
    if (mongoose.connection.readyState !== 1) {
      return res.status(503).json({ success: false, error: 'Banco indisponível', code: 'DB_OFFLINE' })
    }

    const user = await User.findOne({ reset_token_hash: hashToken(token) })
    if (!user || user.reset_token_usado || !user.reset_token_expira || user.reset_token_expira < new Date()) {
      return res.status(400).json({ success: false, error: 'Link inválido ou expirado. Solicite um novo.', code: 'INVALID_TOKEN' })
    }

    user.senha_hash = novaSenha      // pre('save') do User aplica o hash bcrypt
    user.reset_token_usado = true
    user.reset_token_hash = null
    user.reset_token_expira = null
    user.ativo = true                // ativa a conta no primeiro acesso (convite)
    await user.save()

    auditLogger.logAuthSuccess({ userId: user._id.toString(), email: user.email, method: 'password_reset_consume', ip: ipDoCliente(req) })
    res.json({ success: true, message: 'Senha redefinida com sucesso. Você já pode entrar.' })
  } catch (error) {
    console.error('[AUTH] redefinir-senha:', error.message)
    res.status(500).json({ success: false, error: 'Não foi possível redefinir a senha.' })
  }
})

export default router
