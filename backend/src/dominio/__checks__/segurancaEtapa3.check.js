/**
 * segurancaEtapa3.check.js — 2026-12-26 (auditoria, etapa 3)
 *
 *   1. corpo grande só com sessão; sem sessão, 401 (que faz o frontend renovar);
 *   2. Sair invalida o refresh token no servidor, só o daquela sessão;
 *   3. instalação de outra organização não é lida, alterada nem apagada.
 *
 *   node backend/src/dominio/__checks__/segurancaEtapa3.check.js
 */
process.env.JWT_SECRET ||= 'check-acesso-0123456789-0123456789-0123456789'
process.env.JWT_REFRESH_SECRET ||= 'check-renovacao-0123456789-0123456789-01234567'
import http from 'node:http'
import { readFileSync } from 'node:fs'
import express from 'express'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'

const { default: JWTService } = await import('../../security/jwt.js')
const { decodificarUsuario } = await import('../../middleware/rbacMiddleware.js')
const { corpoPorSessao } = await import('../../middleware/corpoPorSessao.js')
const { default: rotasAuth } = await import('../../routes/auth-security.js')
const { default: rotasInstalacoes } = await import('../../routes/instalacoes.js')
const { default: User } = await import('../../models/User.js')
const { Instalacao } = await import('../../models/Instalacao.js')
const { ProjetoFV } = await import('../../models/ProjetoFV.js')
const { SessaoRevogada } = await import('../../models/SessaoRevogada.js')

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

const mongo = await MongoMemoryServer.create()
await mongoose.connect(mongo.getUri())
await SessaoRevogada.init()
const app = express()
app.use(decodificarUsuario)
app.use(corpoPorSessao())
app.use('/auth', rotasAuth)
app.use('/instalacoes', rotasInstalacoes)
app.post('/eco', (req, res) => res.json({ tamanho: JSON.stringify(req.body).length }))
app.use((err, _req, res, _next) => res.status(err.status || 500).json({ erro: err.message }))
const srv = http.createServer(app)
await new Promise((r) => srv.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${srv.address().port}`
const chamar = async (metodo, rota, corpo, token, extra = {}) => {
  const r = await fetch(base + rota, {
    method: metodo, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: corpo === undefined ? undefined : (typeof corpo === 'object' && !extra.duplex ? JSON.stringify(corpo) : corpo), ...extra,
  })
  return { status: r.status, json: await r.json().catch(() => null) }
}

const jwt = new JWTService()
const empA = String(new mongoose.Types.ObjectId())
const empB = String(new mongoose.Types.ObjectId())
const uid = new mongoose.Types.ObjectId()
await User.collection.insertOne({ _id: uid, email: 'check@exemplo.invalid', ativo: true })
const par = (empresa_id, n = 0) => jwt.generateTokenPair({ id: String(uid), email: 'check@exemplo.invalid', role: 'admin', permissions: [`s${n}`], empresa_id })
const A = par(empA)
const B = par(empB)

console.log('\n── 1 · tamanho do corpo')
const grande = { x: 'a'.repeat(3 * 1024 * 1024) }
let r = await chamar('POST', '/eco', grande, A.accessToken)
ok(r.status === 200 && r.json.tamanho > 3e6, 'com sessão: 3 MB passa')
r = await chamar('POST', '/eco', grande)
ok(r.status === 401 && r.json?.codigo === 'NAO_AUTENTICADO', `sem sessão: 3 MB recusado com 401 (${r.status})`)
r = await chamar('POST', '/eco', grande, 'token.falso.aqui')
ok(r.status === 401, 'token falso não libera corpo grande')
r = await chamar('POST', '/eco', { x: 1 })
ok(r.status === 200, 'sem sessão: corpo pequeno segue passando')
const fluxo = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(JSON.stringify(grande))); c.close() } })
r = await chamar('POST', '/eco', fluxo, null, { duplex: 'half' })
ok(r.status === 413, `sem tamanho declarado também para em 1 MB (${r.status})`)
const server = readFileSync(new URL('../../server.js', import.meta.url), 'utf8')
ok(server.indexOf('app.use(decodificarUsuario)') < server.indexOf('app.use(corpoPorSessao())')
  && server.includes('app.use(corpoPorSessao())') && !/^app\.use\(express\.json/m.test(server), 'server.js usa o limite por sessão')

console.log('\n── 2 · Sair')
const outroAparelho = par(empA, 1)
r = await chamar('POST', '/auth/refresh', { refreshToken: A.refreshToken })
ok(r.status === 200 && r.json.accessToken, 'antes de sair: renova')
r = await chamar('POST', '/auth/logout', { refreshToken: A.refreshToken })
ok(r.status === 200, 'Sair funciona sem o access token')
r = await chamar('POST', '/auth/refresh', { refreshToken: A.refreshToken })
ok(r.status === 401 && r.json.code === 'SESSION_REVOKED', 'depois de sair: não renova mais')
r = await chamar('POST', '/auth/refresh', { refreshToken: outroAparelho.refreshToken })
ok(r.status === 200, 'outro aparelho segue conectado')
r = await chamar('POST', '/auth/logout', { refreshToken: A.refreshToken })
ok(r.status === 200 && await SessaoRevogada.countDocuments() === 1, 'sair duas vezes não falha nem duplica')
await chamar('POST', '/auth/logout', { refreshToken: 'lixo' })
await chamar('POST', '/auth/logout', { refreshToken: { $ne: null } })
ok(await SessaoRevogada.countDocuments() === 1, 'token inválido não grava nada')
const reg = await SessaoRevogada.findOne().lean()
ok(!JSON.stringify(reg).includes(A.refreshToken) && reg.expira_em > new Date(), 'guarda só o hash, com validade')

console.log('\n── 3 · instalações por organização')
const nova = async (empresa_id) => (await Instalacao.collection.insertOne({ empresa_id, geradores: [] })).insertedId
const daA = await nova(new mongoose.Types.ObjectId(empA))
const legada = await nova(null)
await ProjetoFV.collection.insertOne({ nome: 'x', empresa_id: new mongoose.Types.ObjectId(empA), instalacao_ref: legada })
ok((await chamar('GET', `/instalacoes/${daA}`, undefined, A.accessToken)).status === 200, 'dona lê')
for (const m of ['GET', 'PUT', 'DELETE']) {
  ok((await chamar(m, `/instalacoes/${daA}`, m === 'PUT' ? { geradores: [] } : undefined, B.accessToken)).status === 404, `outra organização: ${m} dá 404`)
}
ok(await Instalacao.countDocuments({ _id: daA }) === 1, 'a instalação continua lá')
ok((await chamar('GET', `/instalacoes/${legada}`, undefined, A.accessToken)).status === 200, 'antiga sem dono: lida por quem tem o projeto')
ok((await chamar('GET', `/instalacoes/${legada}`, undefined, B.accessToken)).status === 404, 'antiga sem dono: 404 para os demais')
await chamar('PUT', `/instalacoes/${daA}`, { empresa_id: empB }, A.accessToken)
ok(String((await Instalacao.findById(daA).lean()).empresa_id) === empA, 'o corpo não troca a organização')

srv.close(); await mongoose.disconnect(); await mongo.stop()
console.log(falhas ? `\n✗ ${falhas} falha(s)` : '\n✓ tudo certo')
process.exit(falhas ? 1 : 0)
