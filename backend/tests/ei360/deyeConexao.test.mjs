import test, { before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import express from 'express'
import { MongoMemoryServer } from 'mongodb-memory-server'

process.env.JWT_SECRET = 'a'.repeat(64)
process.env.JWT_REFRESH_SECRET = 'c'.repeat(64)
process.env.ENCRYPTION_KEY = 'b'.repeat(64)

const { default: rotas } = await import('../../src/routes/ei360.js')
const { default: JWTService } = await import('../../src/security/jwt.js')
const { decodificarUsuario, protegerBloco, exigirOrganizacao } = await import('../../src/middleware/rbacMiddleware.js')
const { servicoDeye } = await import('../../src/services/ei360DeyeService.js')
const { salvar: salvarConexaoDeye, estado: estadoDeye, iniciarColeta: iniciarColetaDeye, coletarTodas: coletarTodasDeye } = servicoDeye
const { decryptEi360Secrets } = await import('../../src/services/ei360SecretService.js')
const { DeyeApiError } = await import('../../src/ei360/deye/deyeClient.js')
const { EI360Connection } = await import('../../src/models/EI360Connection.js')
const { EI360Telemetry } = await import('../../src/models/EI360Telemetry.js')
const { AtivoEquipamento } = await import('../../src/models/AtivoEquipamento.js')

const A = new mongoose.Types.ObjectId(), B = new mongoose.Types.ObjectId(), projeto = new mongoose.Types.ObjectId()
const CORPO = { app_id: '202600000000001', app_secret: 'segredo-ficticio-123', email: 'conta@example.test', senha: 'senha-ficticia' }
let mongod, servidor, url

/** Cliente Deye simulado; \`energia\` por dia, mutável entre coletas. */
const cliente = ({ empresas = [{ companyId: 7, companyName: 'Empresa Fictícia' }], energia = () => '10', falha = null, espera = null } = {}) => (s) => ({
  empresas: async () => { if (falha) throw falha; return empresas },
  usinas: async () => [{ id: 1 }],
  equipamentosDasUsinas: async () => { if (falha) throw falha; await espera; return [{ deviceSn: 'SN-1', deviceType: 'INVERTER' }] },
  pontos: async () => ({ timeZone: 'America/Fortaleza' }),
  atuais: async () => { throw new Error('a coleta diária não deve pedir potência') },
  historicoDiario: async (_sn, _t, de, ate) => {
    const l = []
    for (let d = de; d < ate; d = new Date(Date.parse(d) + 86400000).toISOString().slice(0, 10)) l.push({ time: d, itemList: [{ key: 'Production', value: energia(d), unit: 'kWh' }] })
    return l
  },
  segredos: s,
})

before(async () => {
  mongod = await MongoMemoryServer.create()
  await mongoose.connect(mongod.getUri(), { autoIndex: false })
  await EI360Telemetry.syncIndexes()
  const app = express()
  app.use(express.json(), decodificarUsuario)
  app.use('/api/ei360', protegerBloco('fv.engenharia'), exigirOrganizacao, rotas)
  await new Promise((r) => { servidor = app.listen(0, '127.0.0.1', r) })
  url = `http://127.0.0.1:${servidor.address().port}/api/ei360`
})
after(async () => {
  await new Promise((r) => servidor.close(r))
  await mongoose.disconnect()
  await mongod.stop()
})
beforeEach(async () => {
  await Promise.all([EI360Connection, EI360Telemetry, AtivoEquipamento].map((M) => M.deleteMany({})))
  await AtivoEquipamento.create([
    { empresa_id: A, projeto_id: projeto, tipo: 'inversor', numero_serie: 'SN-1' },
    { empresa_id: A, projeto_id: projeto, tipo: 'microinversor' },
    { empresa_id: A, projeto_id: projeto, tipo: 'modulo' },
    { empresa_id: B, projeto_id: projeto, tipo: 'inversor', numero_serie: 'SN-1' },
  ])
})

const chamar = (metodo, caminho, { perfil = 'administrador', empresa = A, corpo } = {}) => fetch(url + caminho, {
  method: metodo,
  headers: {
    'Content-Type': 'application/json',
    ...(perfil ? { Authorization: `Bearer ${new JWTService().generateAccessToken({ sub: new mongoose.Types.ObjectId().toString(), perfil, empresa_id: String(empresa) })}` } : {}),
  },
  body: corpo ? JSON.stringify(corpo) : undefined,
})

test('salva cifrado, sem guardar nem devolver a senha', async () => {
  const r = await salvarConexaoDeye(A, CORPO, { criarCliente: cliente() })
  assert.deepEqual(r, { conta: 'Empresa Fictícia', usinas: 1 })
  const bruto = await EI360Connection.findOne({ empresa_id: A }).select('+secret_ciphertext').lean()
  const s = decryptEi360Secrets(bruto.secret_ciphertext, bruto._id)
  assert.equal(s.company_id, 7)
  assert.equal(s.regiao, 'us')
  assert.match(s.password_sha256, /^[a-f0-9]{64}$/)
  for (const v of [CORPO.senha, CORPO.app_secret, CORPO.email, s.password_sha256]) {
    assert.equal(JSON.stringify(bruto).includes(v), false)
    assert.equal(JSON.stringify(await estadoDeye(A)).includes(v), false)
  }
  assert.deepEqual((await estadoDeye(A)).ativos, { total: 2, com_serie: 1 })
  assert.equal((await estadoDeye(B)).conexao, null)
})

test('salvar de novo troca a credencial, sem segunda conexão', async () => {
  await salvarConexaoDeye(A, CORPO, { criarCliente: cliente() })
  await salvarConexaoDeye(A, { ...CORPO, app_id: '202600000000002' }, { criarCliente: cliente() })
  const todas = await EI360Connection.find({ empresa_id: A }).select('+secret_ciphertext').lean()
  assert.equal(todas.length, 1)
  assert.equal(decryptEi360Secrets(todas[0].secret_ciphertext, todas[0]._id).app_id, '202600000000002')
})

test('credencial recusada, várias empresas e falta de chave: nada é gravado', async () => {
  const recusa = new DeyeApiError('DEYE_RECUSOU', 'x')
  await assert.rejects(salvarConexaoDeye(A, CORPO, { criarCliente: cliente({ falha: recusa }) }), (e) => e.status === 422)
  await assert.rejects(salvarConexaoDeye(A, { ...CORPO, senha: ' ' }, { criarCliente: cliente() }), (e) => e.status === 400)
  const duas = [{ companyId: 7, companyName: 'Um' }, { companyId: 8, companyName: 'Dois' }]
  await assert.rejects(salvarConexaoDeye(A, CORPO, { criarCliente: cliente({ empresas: duas }) }),
    (e) => e.status === 409 && e.extra.empresas.length === 2)
  await assert.rejects(salvarConexaoDeye(A, { ...CORPO, company_id: 99 }, { criarCliente: cliente({ empresas: duas }) }), (e) => e.status === 409)
  const chave = process.env.ENCRYPTION_KEY
  delete process.env.ENCRYPTION_KEY
  try { await assert.rejects(salvarConexaoDeye(A, CORPO, { criarCliente: cliente() }), (e) => e.status === 503) } finally { process.env.ENCRYPTION_KEY = chave }
  assert.equal(await EI360Connection.countDocuments(), 0)
  assert.equal((await salvarConexaoDeye(A, { ...CORPO, company_id: 8 }, { criarCliente: cliente({ empresas: duas }) })).conta, 'Dois')
})

test('coleta: 30 dias na primeira, dia incompleto é completado e nunca diminui', async () => {
  await salvarConexaoDeye(A, CORPO, { criarCliente: cliente() })
  const agora = () => new Date('2026-12-25T10:30:00Z')
  const rodar = async (energia) => (await (await iniciarColetaDeye(A, { criarCliente: cliente({ energia }), agora })).fim)
  const ontem = '2026-12-24'
  const valor = async () => (await EI360Telemetry.findOne({ source_record_id: `SN-1:energia-dia:${ontem}` }).lean()).value

  const um = await rodar((d) => (d === ontem ? '3' : '10'))
  assert.equal(um.resultado.novas, 30)
  assert.equal(await valor(), 3)
  const dois = await rodar(() => '10')
  assert.deepEqual([dois.resultado.novas, dois.resultado.atualizadas], [0, 1])
  assert.equal(await valor(), 10)
  const tres = await rodar(() => '0')
  assert.deepEqual([tres.resultado.novas, tres.resultado.atualizadas], [0, 0])
  assert.equal(await valor(), 10)
  assert.ok(await EI360Telemetry.countDocuments({ empresa_id: A }) === 30)
  assert.equal(await EI360Telemetry.countDocuments({ empresa_id: B }), 0)
})

test('falha da Deye fica registrada para a tela e a rodada segue nas outras empresas', async () => {
  await salvarConexaoDeye(A, CORPO, { criarCliente: cliente() })
  await salvarConexaoDeye(B, CORPO, { criarCliente: cliente() })
  let n = 0
  const r = await coletarTodasDeye({ criarCliente: (s) => cliente(n++ === 0 ? { falha: new DeyeApiError('DEYE_HTTP', 'Deye respondeu HTTP 500.', CORPO.email) } : {})(s) })
  assert.deepEqual(r, { conexoes: 2, falhas: 1 })
  const e = await estadoDeye(A)
  assert.equal(e.conexao.ultimo_status, 'error')
  assert.equal(e.conexao.ultimo_erro, 'Deye respondeu HTTP 500.')
  assert.equal((await estadoDeye(B)).conexao.ultimo_status, 'ok')
})

test('duas coletas ao mesmo tempo: a segunda é recusada', async () => {
  await salvarConexaoDeye(A, CORPO, { criarCliente: cliente() })
  let soltar
  const espera = new Promise((r) => { soltar = r })
  const { fim } = await iniciarColetaDeye(A, { criarCliente: cliente({ espera }) })
  assert.equal((await estadoDeye(A)).conexao.coletando, true)
  await assert.rejects(iniciarColetaDeye(A, {}), (e) => e.status === 409)
  soltar()
  await fim
  assert.equal((await estadoDeye(A)).conexao.coletando, false)
})

test('rotas: ver exige engenharia; mexer exige administrar; remover apaga a credencial', async () => {
  assert.equal((await chamar('GET', '/deye', { perfil: null })).status, 401)
  assert.equal((await chamar('GET', '/deye', { perfil: 'financeiro' })).status, 403)
  assert.equal((await chamar('GET', '/deye', { perfil: 'tecnico' })).status, 200)
  for (const [m, c] of [['PUT', '/deye'], ['DELETE', '/deye'], ['POST', '/deye/coletar']]) {
    for (const perfil of ['engenheiro', 'diretor']) assert.equal((await chamar(m, c, { perfil, corpo: m === 'PUT' ? CORPO : undefined })).status, 403, `${perfil} ${m}`)
  }
  assert.equal((await chamar('PUT', '/deye', { corpo: { senha: 'x' } })).status, 400)
  assert.equal((await chamar('POST', '/deye/coletar')).status, 404)

  await salvarConexaoDeye(A, CORPO, { criarCliente: cliente() })
  assert.equal((await chamar('DELETE', '/deye', { empresa: B })).status, 404)
  assert.equal((await chamar('DELETE', '/deye')).status, 200)
  const c = await EI360Connection.findOne({ empresa_id: A }).select('+secret_ciphertext').lean()
  assert.equal(c.status, 'revoked')
  assert.equal(c.secret_ciphertext, null)
  assert.equal((await (await chamar('GET', '/deye')).json()).conexao, null)
})
