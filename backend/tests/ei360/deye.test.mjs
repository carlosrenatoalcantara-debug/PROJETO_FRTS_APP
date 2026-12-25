import test from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { createDeyeClient, montarLogin } from '../../src/ei360/deye/deyeClient.js'
import { createDeyeConnector, criarListarAtivos, diaLocal, inicioDoDia, somarDias } from '../../src/ei360/deye/deyeConnector.js'
import { createConnectorRegistry } from '../../src/ei360/connectorRegistry.js'
import { createEi360TelemetryIngestionService } from '../../src/services/ei360TelemetryIngestion.js'
import { AtivoEquipamento } from '../../src/models/AtivoEquipamento.js'
import { EI360Connection } from '../../src/models/EI360Connection.js'
import { EI360Telemetry } from '../../src/models/EI360Telemetry.js'

const FUSO = 'America/Fortaleza'
const CRED = { regiao: 'us', app_id: 'app-ficticio', app_secret: 'segredo-ficticio', email: 'conta@example.test', password_sha256: 'a'.repeat(64) }
const ok = (corpo) => ({ ok: true, status: 200, json: async () => ({ success: true, code: '1000000', ...corpo }) })

/** API Deye simulada: devolve também o dia de `endAt`, o pior caso da ambiguidade. */
function apiFalsa({ equipamentos = [{ deviceSn: 'sn-1', deviceType: 'INVERTER' }], valor = () => '10.50', unidade = 'kWh', fuso = FUSO, campo = 'time' } = {}) {
  const chamadas = []
  const fetchImpl = async (url, init) => {
    const { pathname } = new URL(url)
    const corpo = JSON.parse(init.body)
    chamadas.push({ url, caminho: pathname, corpo, init })
    if (pathname.endsWith('/account/token')) return ok({ accessToken: 'Bearer tk' })
    if (pathname.endsWith('/device/list')) return ok({ deviceList: equipamentos.slice((corpo.page - 1) * corpo.size, corpo.page * corpo.size) })
    if (pathname.endsWith('/device/measurePoints')) return ok({ timeZone: fuso })
    if (pathname.endsWith('/device/history')) {
      const dataList = []
      for (let d = corpo.startAt; d <= corpo.endAt; d = somarDias(d, 1)) {
        dataList.push({ [campo]: d, itemList: [{ key: 'generation', value: valor(d), unit: unidade }, { key: 'consumption', value: '99', unit: 'kWh' }] })
      }
      return ok({ dataList })
    }
    throw new Error('rota inesperada')
  }
  return { fetchImpl, chamadas }
}
const conector = (api, extra = {}) => createDeyeConnector({
  listarAtivos: async () => [{ _id: 'ativo-1', numero_serie: ' SN-1 ' }],
  criarCliente: (s) => createDeyeClient(s, { fetchImpl: api.fetchImpl, esperar: async () => {} }),
  agora: () => new Date('2026-12-25T15:00:00Z'),   // 12h em Fortaleza
  ...extra,
})
const conexao = { empresa_id: 'e1', cliente_id: null, ativo_id: null }
const buscar = (c, p = {}) => c.fetchTelemetry({ connection: conexao, secrets: CRED, ...p })

test('login: exige região conhecida e senha em SHA-256; não aceita senha em claro', () => {
  assert.equal(montarLogin(CRED).base, 'https://us1-developer.deyecloud.com')
  assert.throws(() => montarLogin({ ...CRED, regiao: 'https://outro.example' }), /Região/)
  assert.throws(() => montarLogin({ ...CRED, regiao: 'constructor' }), /Região/)
  assert.throws(() => montarLogin({ ...CRED, password_sha256: 'minha-senha' }), /SHA-256/)
  assert.throws(() => montarLogin({ ...CRED, email: '' }), /e-mail/)
  assert.equal(montarLogin({ ...CRED, company_id: '96' }).corpo.companyId, 96)
})

test('dias locais: meia-noite de Fortaleza e virada de horário de verão', () => {
  assert.equal(inicioDoDia('2026-12-24', FUSO).toISOString(), '2026-12-24T03:00:00.000Z')
  assert.equal(diaLocal(new Date('2026-12-24T02:59:59Z'), FUSO), '2026-12-23')
  const ini = inicioDoDia('2026-03-08', 'America/New_York'), fim = inicioDoDia('2026-03-09', 'America/New_York')
  assert.equal((fim - ini) / 3600000, 23)
})

test('traz só dias encerrados, sem o dia de hoje, no contrato do EI360', async () => {
  const api = apiFalsa()
  const r = await buscar(conector(api), { since: '2026-12-22T12:00:00Z' })
  assert.deepEqual(r.map((x) => x.source_record_id), ['SN-1:generation:2026-12-22', 'SN-1:generation:2026-12-23', 'SN-1:generation:2026-12-24'])
  assert.equal(r[0].value, 10.5)
  assert.equal(r[0].unit, 'kWh')
  assert.equal(r[0].period_start.toISOString(), '2026-12-22T03:00:00.000Z')
  assert.equal(r[0].period_end.toISOString(), '2026-12-23T03:00:00.000Z')
  assert.ok(api.chamadas.every((c) => !c.caminho.includes('/order/')))
  assert.ok(api.chamadas.every((c) => c.init.redirect === 'error'))
})

test('folga de fechamento: às 3h da manhã o dia anterior ainda não é gravado', async () => {
  const c = conector(apiFalsa(), { agora: () => new Date('2026-12-25T06:00:00Z') })
  const r = await buscar(c, { since: '2026-12-23T12:00:00Z' })
  assert.deepEqual(r.map((x) => x.source_record_id.slice(-10)), ['2026-12-23'])
})

test('período longo é dividido sem repetir nem pular dia', async () => {
  const api = apiFalsa({ campo: 'collectionTime' })
  const r = await buscar(conector(api), { since: '2026-10-01T12:00:00Z' })
  assert.equal(r.length, 85)
  assert.equal(new Set(r.map((x) => x.source_record_id)).size, 85)
  assert.equal(api.chamadas.filter((c) => c.caminho.endsWith('/device/history')).length, 3)
})

test('zero é leitura; vazio não é; MWh vira kWh; unidade estranha é recusada', async () => {
  const desde = { since: '2026-12-24T12:00:00Z' }
  assert.equal((await buscar(conector(apiFalsa({ valor: () => '0' })), desde))[0].value, 0)
  assert.equal((await buscar(conector(apiFalsa({ valor: () => null })), desde)).length, 0)
  assert.equal((await buscar(conector(apiFalsa({ valor: () => '' })), desde)).length, 0)
  assert.equal((await buscar(conector(apiFalsa({ valor: () => '1.2', unidade: 'MWh' })), desde))[0].value, 1200)
  await assert.rejects(buscar(conector(apiFalsa({ unidade: 'kW' })), desde), /unidade/)
  await assert.rejects(buscar(conector(apiFalsa({ valor: () => '-1' })), desde), /valor/)
  await assert.rejects(buscar(conector(apiFalsa({ fuso: 'Lugar/Nenhum' })), desde), /fuso/)
})

test('série repetida não é atribuída; ativo fora da conta e coletor são ignorados', async () => {
  const avisos = []
  const api = apiFalsa({ equipamentos: [{ deviceSn: 'SN-1', deviceType: 'INVERTER' }, { deviceSn: 'SN-2', deviceType: 'INVERTER' }, { deviceSn: 'SN-4', deviceType: 'COLLECTOR' }] })
  const r = await buscar(conector(api, {
    avisar: (c, d) => avisos.push([c, d.quantidade]),
    listarAtivos: async () => [{ _id: 'a', numero_serie: 'SN-1' }, { _id: 'b', numero_serie: 'sn-1' }, { _id: 'c', numero_serie: 'SN-2' }, { _id: 'd', numero_serie: 'SN-3' }, { _id: 'e', numero_serie: 'SN-4' }],
  }), { since: '2026-12-24T12:00:00Z' })
  assert.deepEqual(r.map((x) => x.ativo_id), ['c'])
  assert.deepEqual(avisos, [['SERIE_REPETIDA', 1], ['ATIVO_FORA_DA_CONTA', 2]])
})

test('lista de equipamentos é paginada', async () => {
  const equipamentos = Array.from({ length: 200 }, (_, i) => ({ deviceSn: `X${i}`, deviceType: 'INVERTER' })).concat({ deviceSn: 'SN-1', deviceType: 'INVERTER' })
  assert.equal((await buscar(conector(apiFalsa({ equipamentos })), { since: '2026-12-24T12:00:00Z' })).length, 1)
})

test('erros: repete 429/5xx e rede, não repete 401, e nunca expõe credencial', async () => {
  let n = 0
  const instavel = createDeyeClient(CRED, { esperar: async () => {}, fetchImpl: async (u) => {
    if (u.includes('/token')) return ok({ accessToken: 'tk' })
    n++
    if (n === 1) return { ok: false, status: 429 }
    if (n === 2) throw new Error('rede')
    return ok({ stationList: [] })
  } })
  assert.deepEqual(await instavel.usinas(), [])
  assert.equal(n, 3)

  let m = 0
  const negado = createDeyeClient(CRED, { esperar: async () => {}, fetchImpl: async () => { m++; return { ok: false, status: 401 } } })
  const recusado = createDeyeClient(CRED, { fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ success: false, code: '2101019', msg: 'segredo-ficticio' }) }) })
  for (const c of [negado, recusado]) {
    await assert.rejects(c.usinas(), (e) => {
      for (const s of [CRED.app_id, CRED.app_secret, CRED.email, CRED.password_sha256]) assert.equal(e.message.includes(s), false)
      return e.name === 'DeyeApiError'
    })
  }
  assert.equal(m, 1)
})

test('ingestão completa: grava no ativo certo, não duplica e não cruza empresas', async () => {
  const mongod = await MongoMemoryServer.create()
  try {
    await mongoose.connect(mongod.getUri(), { autoIndex: false })
    await EI360Telemetry.syncIndexes()
    const [empresaA, empresaB, projeto] = Array.from({ length: 3 }, () => new mongoose.Types.ObjectId())
    const [a] = await AtivoEquipamento.create([
      { empresa_id: empresaA, projeto_id: projeto, tipo: 'inversor', numero_serie: 'SN-1' },
      { empresa_id: empresaA, projeto_id: projeto, tipo: 'inversor', numero_serie: null },
      { empresa_id: empresaB, projeto_id: projeto, tipo: 'inversor', numero_serie: 'SN-2' },
    ])
    const con = await EI360Connection.create({ empresa_id: empresaA, provider: 'DEYE_DIRECT', status: 'active' })
    const api = apiFalsa({ equipamentos: ['SN-1', 'SN-2'].map((deviceSn) => ({ deviceSn, deviceType: 'INVERTER' })) })
    const servico = createEi360TelemetryIngestionService({
      Connection: EI360Connection, Asset: AtivoEquipamento, Telemetry: EI360Telemetry,
      connectorRegistry: createConnectorRegistry([createDeyeConnector({
        listarAtivos: criarListarAtivos(AtivoEquipamento),
        criarCliente: () => createDeyeClient(CRED, { fetchImpl: api.fetchImpl }),
        agora: () => new Date('2026-12-25T15:00:00Z'),
      })]),
    })
    const pedido = { empresa_id: empresaA, connection_id: con._id, since: '2026-12-23T12:00:00Z' }
    assert.deepEqual(await servico.ingestConnection(pedido), { received: 2, inserted: 2, duplicates: 0 })
    assert.deepEqual(await servico.ingestConnection(pedido), { received: 2, inserted: 0, duplicates: 2 })
    const gravadas = await EI360Telemetry.find().lean()
    assert.equal(gravadas.length, 2)
    assert.ok(gravadas.every((g) => String(g.ativo_id) === String(a._id) && String(g.empresa_id) === String(empresaA)))
  } finally {
    await mongoose.disconnect()
    await mongod.stop()
  }
})
