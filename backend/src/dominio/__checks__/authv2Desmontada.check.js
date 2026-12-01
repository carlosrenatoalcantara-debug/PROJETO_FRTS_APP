/**
 * authv2Desmontada.check.js — /api/authv2/registrar era anônima e devolvia token
 * de administrador, assinado com o segredo das sessões reais (2026-11-25).
 *
 * Trava duas coisas: nenhuma montagem volta a usar esse router ou o controller; e
 * os tokens que ele emitiu (sem `sub`) não abrem nada, nem antes de vencerem.
 *
 *   node backend/src/dominio/__checks__/authv2Desmontada.check.js
 */
import http from 'node:http'
import path from 'node:path'
import crypto from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import express from 'express'
import jsonwebtoken from 'jsonwebtoken'

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
let falhas = 0
function ok(cond, nome) {
  if (!cond) falhas++
  console.log(`${cond ? '  ok   ' : '  FALHA'} ${nome}`)
}

// ── Nada monta a rota ───────────────────────────────────────────────────────
{
  const server = readFileSync(path.join(SRC, 'server.js'), 'utf8')
    .split(/\r?\n/).filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')
  ok(!/authv2/i.test(server), 'server.js não importa nem monta authv2')
  ok(/app\.use\('\/api\/auth',\s*rotasAuthSegura\)/.test(server), 'o login em uso continua montado')

  const importam = readdirSync(SRC, { recursive: true }).map((f) => String(f).replace(/\\/g, '/'))
    .filter((f) => f.endsWith('.js') && !f.includes('__checks__') && f !== 'routes/authv2.js')
    .filter((f) => /(?:from|import\()\s*['"][^'"]*(?:authv2|authController)\.js['"]/.test(readFileSync(path.join(SRC, f), 'utf8')))
  ok(importam.length === 0, `ninguém mais importa o router ou o controller${importam.length ? ` — ${importam.join(', ')}` : ''}`)
}

// ── Tokens já emitidos ──────────────────────────────────────────────────────
// Segredos só deste processo: nada do .env entra aqui.
process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex')
process.env.JWT_REFRESH_SECRET = crypto.randomBytes(48).toString('hex')
const { decodificarUsuario, protegerModulo, exigirOrganizacao } = await import('../../middleware/rbacMiddleware.js')
const { authenticateToken } = await import('../../security/auth-middleware.js')
const { default: JWTService } = await import('../../security/jwt.js')
const { MODULOS } = await import('../../services/rbac.js')

const app = express()
app.use(decodificarUsuario)
for (const m of MODULOS) app.use(`/${m}`, protegerModulo(m), (_q, r) => r.json({ ok: true }))
app.use('/tenant', protegerModulo('fv'), exigirOrganizacao, (_q, r) => r.json({ ok: true }))
app.use('/sessao', authenticateToken, (q, r) => r.json({ sub: q.user.sub }))
const servidor = http.createServer(app)
await new Promise((pronto) => servidor.listen(0, '127.0.0.1', pronto))
const chamar = async (metodo, rota, token) => (await fetch(`http://127.0.0.1:${servidor.address().port}${rota}`, {
  method: metodo, headers: { Authorization: `Bearer ${token}` },
})).status

const assinar = (corpo) => jsonwebtoken.sign(corpo, process.env.JWT_SECRET, { expiresIn: '7d' })
const base = { email: 'a@b.test', perfil: 'administrador' }
const RECUSADOS = {
  'authv2 sem empresa': { ...base, userId: 'u1', empresa_id: null },
  'authv2 com empresa': { ...base, userId: 'u1', empresa_id: 'empresa-check' },
  'sub vazio': { ...base, sub: '', empresa_id: 'empresa-check' },
  'sub em branco': { ...base, sub: '  ', empresa_id: 'empresa-check' },
  'sub que não é texto': { ...base, sub: { $ne: null }, empresa_id: 'empresa-check' },
}
for (const [nome, corpo] of Object.entries(RECUSADOS)) {
  // Montado à mão: a biblioteca recusa assinar `sub` que não seja texto.
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const agora = Math.floor(Date.now() / 1000)
  const cabeca = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ ...corpo, iat: agora, exp: agora + 600 })}`
  const t = typeof corpo.sub === 'object'
    ? `${cabeca}.${crypto.createHmac('sha256', process.env.JWT_SECRET).update(cabeca).digest('base64url')}`
    : assinar(corpo)
  const abertas = []
  for (const m of [...MODULOS, 'tenant']) {
    for (const metodo of ['GET', 'POST', 'DELETE']) {
      if (await chamar(metodo, `/${m}`, t) !== 401) abertas.push(`${metodo} /${m}`)
    }
  }
  const sessao = await chamar('GET', '/sessao', t)
  ok(abertas.length === 0 && sessao === 403, `${nome}: recusado em todos os módulos e em authenticateToken${abertas.length ? ` — abertas: ${abertas.join(', ')}` : ''}`)
}

// ── Sessão legítima ─────────────────────────────────────────────────────────
{
  const jwt = new JWTService()
  const par = jwt.generateTokenPair({ id: 'u1', email: 'a@b.test', role: 'administrador', empresa_id: 'empresa-check' })
  const d = jwt.verifyRefreshToken(par.refreshToken)
  const renovado = jwt.generateAccessToken({ sub: d.sub, email: d.email, role: d.role, empresa_id: d.empresa_id })
  for (const [nome, t] of [['login', par.accessToken], ['renovação', renovado]]) {
    const status = []
    for (const m of [...MODULOS, 'tenant', 'sessao']) status.push(await chamar('GET', `/${m}`, t))
    ok(status.every((s) => s === 200), `token de ${nome} abre módulos, organização e sessão`)
  }
  const vencido = jsonwebtoken.sign({ sub: 'u1', role: 'administrador' }, process.env.JWT_SECRET, { expiresIn: -10 })
  ok(await chamar('GET', '/sessao', vencido) === 401, 'token vencido segue 401, para o frontend renovar')
}
servidor.closeAllConnections()
servidor.close()

console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo ok')
process.exit(falhas ? 1 : 0)
