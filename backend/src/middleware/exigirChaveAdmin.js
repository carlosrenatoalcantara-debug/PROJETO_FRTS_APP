/**
 * exigirChaveAdmin.js — /api/admin/* (scripts de manutenção) exige o cabeçalho
 * `x-admin-key` igual a ADMIN_API_KEY, em TODAS as rotas.
 *
 * Antes: 2 das 9 rotas não pediam chave, uma aceitava a chave em `?key=` (vai
 * parar em log de proxy) e a comparação era `!==` (vaza tempo). Sem
 * ADMIN_API_KEY configurada (ou curta demais), a área fica fechada.
 */
import crypto from 'node:crypto'

export function exigirChaveAdmin(req, res, next) {
  const esperada = process.env.ADMIN_API_KEY || ''
  if (esperada.length < 16) {
    return res.status(503).json({ erro: 'Área administrativa desativada (ADMIN_API_KEY ausente).' })
  }
  const recebida = String(req.headers['x-admin-key'] || '')
  const a = crypto.createHash('sha256').update(recebida).digest()
  const b = crypto.createHash('sha256').update(esperada).digest()
  if (!recebida || !crypto.timingSafeEqual(a, b)) {
    return res.status(403).json({ erro: 'Acesso negado - header x-admin-key obrigatório' })
  }
  next()
}
