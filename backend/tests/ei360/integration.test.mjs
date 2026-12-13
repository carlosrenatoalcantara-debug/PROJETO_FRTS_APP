import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import express from 'express'

process.env.JWT_SECRET = 'a'.repeat(64)
process.env.JWT_REFRESH_SECRET = 'c'.repeat(64)
process.env.ENCRYPTION_KEY = 'b'.repeat(64)

let mongod
let server
let empresaA
let empresaB
let ativoA
let ativoB
let projetoA
let projetoB
let clienteA
let clienteB
let ProjetoFV
let router
let auth
let JWTService
let Connection
let Telemetry
let Asset
let registryFactory
let ingestionFactory
let encryptSecrets

before(async () => {
  mongod = await MongoMemoryServer.create()
  await mongoose.connect(mongod.getUri(), { autoIndex: false })

  ;({ default: Connection } = await import('../../src/models/EI360Connection.js'))
  ;({ default: Telemetry } = await import('../../src/models/EI360Telemetry.js'))
  ;({ default: Asset } = await import('../../src/models/AtivoEquipamento.js'))
  ;({ ProjetoFV } = await import('../../src/models/ProjetoFV.js'))
  ;({ default: router } = await import('../../src/routes/ei360.js'))
  ;({ default: JWTService } = await import('../../src/security/jwt.js'))
  const rbac = await import('../../src/middleware/rbacMiddleware.js')
  ;({ createConnectorRegistry: registryFactory } = await import('../../src/ei360/connectorRegistry.js'))
  ;({ createEi360TelemetryIngestionService: ingestionFactory } = await import('../../src/services/ei360TelemetryIngestion.js'))
  ;({ encryptEi360Secrets: encryptSecrets } = await import('../../src/services/ei360SecretService.js'))
  auth = { decodificarUsuario: rbac.decodificarUsuario, protegerBloco: rbac.protegerBloco, exigirOrganizacao: rbac.exigirOrganizacao }

  // Cria apenas índices EI360 no Mongo efêmero; nunca aponta para um banco real.
  await Promise.all([Connection.syncIndexes(), Telemetry.syncIndexes()])

  const Empresa = (await import('../../src/models/Empresa.js')).default
  // O model Empresa também exporta por nome em algumas versões do módulo.
  const empresaModel = Empresa || (await import('../../src/models/Empresa.js')).Empresa
  const Cliente = (await import('../../src/models/Cliente.js')).Cliente
  const empresaARecord = await empresaModel.create({ nome: 'EI360 Teste A' })
  const empresaBRecord = await empresaModel.create({ nome: 'EI360 Teste B' })
  empresaA = empresaARecord._id
  empresaB = empresaBRecord._id

  clienteA = await Cliente.create({ empresa_id: empresaA, nome: 'Cliente EI360 A', email: 'ei360-a@example.test' })
  clienteB = await Cliente.create({ empresa_id: empresaB, nome: 'Cliente EI360 B', email: 'ei360-b@example.test' })
  projetoA = await ProjetoFV.create({ empresa_id: empresaA, clienteId: clienteA._id, nome: 'Projeto EI360 A' })
  projetoB = await ProjetoFV.create({ empresa_id: empresaB, clienteId: clienteB._id, nome: 'Projeto EI360 B' })
  ativoA = await Asset.create({ empresa_id: empresaA, projeto_id: projetoA._id, cliente_id: clienteA._id, tipo: 'medidor', fabricante: 'Teste' })
  ativoB = await Asset.create({ empresa_id: empresaB, projeto_id: projetoB._id, cliente_id: clienteB._id, tipo: 'medidor', fabricante: 'Teste' })

  const app = express()
  app.use(express.json())
  app.use(auth.decodificarUsuario)
  app.use('/api/ei360', auth.protegerBloco('fv.engenharia'), auth.exigirOrganizacao, router)
  await new Promise((resolve) => { server = app.listen(0, resolve) })
})

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve))
  if (mongoose.connection.readyState) await mongoose.disconnect()
  if (mongod) await mongod.stop()
})

function tokenFor(empresaId, perfil = 'visualizador') {
  const jwt = new JWTService()
  const payload = { sub: new mongoose.Types.ObjectId().toString(), perfil }
  if (empresaId != null) payload.empresa_id = String(empresaId)
  return jwt.generateAccessToken(payload)
}

async function request(path, { empresaId = empresaA, perfil = 'visualizador', token = true } = {}) {
  const address = server.address()
  const headers = token ? { Authorization: `Bearer ${tokenFor(empresaId, perfil)}` } : {}
  return fetch(`http://127.0.0.1:${address.port}/api/ei360${path}`, { headers })
}

const sampleReading = (ativoId) => ({
  ativo_id: String(ativoId),
  source_record_id: 'reading-001',
  metric: 'generation_energy',
  reading_kind: 'interval',
  value: 2.4,
  unit: 'kWh',
  measured_at: '2026-12-13T12:00:00.000Z',
  period_start: '2026-12-13T11:00:00.000Z',
  period_end: '2026-12-13T12:00:00.000Z',
  source_timezone: 'America/Sao_Paulo',
})

test('EI360 com Express e Mongo efêmero: RBAC, conexões, tenants, ingestão, dedupe e histórico', async (t) => {
  await t.test('rotas reais exigem autenticação e permissão/tenant compatíveis com a matriz FV', async () => {
    assert.equal((await request('/status', { token: false })).status, 401)
    assert.equal((await request('/status', { perfil: 'financeiro' })).status, 403)
    assert.equal((await request('/status', { empresaId: null })).status, 403)
  })

  await t.test('suporta várias conexões por empresa, fabricante e ativo existente sem duplicar cadastros', async () => {
    const projectA = ativoA.projeto_id
    const first = new Connection({
      empresa_id: empresaA, cliente_id: clienteA._id, ativo_id: ativoA._id,
      provider: 'TUYA', provider_account_ref: 'account-1', status: 'active',
    })
    first.secret_ciphertext = encryptSecrets({ api_token: 'fake-secret' }, first._id)
    await first.save()
    const second = await Connection.create({
      empresa_id: empresaA, ativo_id: ativoA._id, provider: 'SOLARZ',
      provider_account_ref: 'account-2', status: 'pending',
    })
    const third = await Connection.create({
      empresa_id: empresaA, provider: 'TUYA', provider_account_ref: 'account-3',
      status: 'pending',
    })

    assert.equal(await Connection.countDocuments({ empresa_id: empresaA }), 3)
    assert.equal(String(ativoA.projeto_id), String(projectA))
    assert.equal((await Connection.findById(first._id).select('+secret_ciphertext')).secret_ciphertext.includes('fake-secret'), false)
    assert.equal(String(second.ativo_id), String(ativoA._id))
    assert.equal(String(third.empresa_id), String(empresaA))
  })

  await t.test('isola conexões entre duas empresas e não retorna segredo por padrão', async () => {
    const owned = await Connection.findOne({ empresa_id: empresaA, provider: 'TUYA', status: 'active' })
    const foreignLookup = await Connection.findOne({ _id: owned._id, empresa_id: empresaB })
    assert.equal(foreignLookup, null)
    const defaultProjection = await Connection.findById(owned._id)
    assert.equal(defaultProjection.secret_ciphertext, undefined)
    assert.equal(JSON.stringify(defaultProjection).includes('fake-secret'), false)
  })

  await t.test('ingestão valida posse, é idempotente e preserva consulta histórica ligada ao projeto existente via ativo', async () => {
    const connection = await Connection.findOne({ empresa_id: empresaA, provider: 'TUYA' })
    const registry = registryFactory([{
      provider: 'TUYA',
      version: 'integration-test',
      fetchTelemetry: async () => [sampleReading(ativoA._id), sampleReading(ativoA._id)],
    }])
    const ingestion = ingestionFactory({ Connection, Asset, Telemetry, connectorRegistry: registry })
    const firstRun = await ingestion.ingestConnection({ empresa_id: empresaA, connection_id: connection._id })
    assert.deepEqual(firstRun, { received: 2, inserted: 1, duplicates: 1 })
    const secondRun = await ingestion.ingestConnection({ empresa_id: empresaA, connection_id: connection._id })
    assert.deepEqual(secondRun, { received: 2, inserted: 0, duplicates: 2 })

    const assetIds = (await Asset.find({ empresa_id: empresaA, projeto_id: ativoA.projeto_id }).distinct('_id'))
    const history = await Telemetry.find({
      empresa_id: empresaA, ativo_id: { $in: assetIds },
      measured_at: { $gte: new Date('2026-12-13T00:00:00.000Z'), $lte: new Date('2026-12-14T00:00:00.000Z') },
    }).lean()
    assert.equal(history.length, 1)
    assert.equal(String(history[0].ativo_id), String(ativoA._id))
    assert.equal(history[0].empresa_id.toString(), empresaA.toString())
    assert.ok(ativoA.projeto_id instanceof mongoose.Types.ObjectId)
  })

  await t.test('recusa conexão de outro tenant e ativo externo antes de persistir', async () => {
    const connection = await Connection.findOne({ empresa_id: empresaA, provider: 'TUYA' })
    const registry = registryFactory([{
      provider: 'TUYA', fetchTelemetry: async () => [sampleReading(ativoB._id)],
    }])
    const ingestion = ingestionFactory({ Connection, Asset, Telemetry, connectorRegistry: registry })

    await assert.rejects(
      ingestion.ingestConnection({ empresa_id: empresaB, connection_id: connection._id }),
      (error) => error.code === 'EI360_CONNECTION_NOT_FOUND' && error.status === 404,
    )
    const before = await Telemetry.countDocuments({})
    await assert.rejects(
      ingestion.ingestConnection({ empresa_id: empresaA, connection_id: connection._id }),
      (error) => error.code === 'EI360_ASSET_OUT_OF_SCOPE' && error.status === 403,
    )
    assert.equal(await Telemetry.countDocuments({}), before)
  })
})
