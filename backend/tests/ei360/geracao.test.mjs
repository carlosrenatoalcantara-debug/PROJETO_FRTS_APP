import test, { before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'

process.env.JWT_SECRET = 'a'.repeat(64)
process.env.JWT_REFRESH_SECRET = 'c'.repeat(64)
process.env.ENCRYPTION_KEY = 'b'.repeat(64)

const { geracaoDoMes, estadoDoEquipamento } = await import('../../src/services/ei360GeracaoService.js')
const { inicioDoDia, somarDias } = await import('../../src/ei360/comum.js')
const { AtivoEquipamento } = await import('../../src/models/AtivoEquipamento.js')
const { Cliente } = await import('../../src/models/Cliente.js')
const { ProjetoFV } = await import('../../src/models/ProjetoFV.js')
const { EI360Connection } = await import('../../src/models/EI360Connection.js')
const { EI360Telemetry } = await import('../../src/models/EI360Telemetry.js')

const A = new mongoose.Types.ObjectId(), B = new mongoose.Types.ObjectId()
const F = 'America/Fortaleza'
const agora = new Date('2026-12-26T14:00:00Z')         // 11h em Fortaleza: o dia 25 está fechado
const coleta = new Date('2026-12-26T10:30:00Z')
const antes = new Date('2026-12-01T00:00:00Z')
let mongod, ana, beto, con

const ativo = (empresa_id, cliente, serie, extra = {}) => AtivoEquipamento.create({
  empresa_id, cliente_id: cliente._id, tipo: 'microinversor', fabricante: 'Deye', numero_serie: serie, status: 'operacional',
  localizacao: 'Usina Um', chave_origem: `ei360:${empresa_id}:DEYE_DIRECT:${serie}`, createdAt: antes, ...extra,
})
const ler = (a, dia, value, extra = {}) => EI360Telemetry.create({
  empresa_id: a.empresa_id, ativo_id: a._id, connection_id: con._id, provider: 'DEYE_DIRECT',
  source_record_id: `${a.numero_serie}:energia-dia:${dia}`, metric: 'generation_energy', reading_kind: 'interval', value, unit: 'kWh',
  measured_at: inicioDoDia(somarDias(dia, 1), F), period_start: inicioDoDia(dia, F), period_end: inicioDoDia(somarDias(dia, 1), F),
  source_timezone: F, collected_at: coleta, connector_version: '1', ...extra,
})
const pedir = (o = {}) => geracaoDoMes(A, { agora, ...o })

before(async () => { mongod = await MongoMemoryServer.create(); await mongoose.connect(mongod.getUri(), { autoIndex: false }) })
after(async () => { await mongoose.disconnect(); await mongod.stop() })
beforeEach(async () => {
  await Promise.all([AtivoEquipamento, Cliente, ProjetoFV, EI360Connection, EI360Telemetry].map((M) => M.deleteMany({})))
  ana = await Cliente.create({ empresa_id: A, nome: 'Ana Fictícia', email: 'a@example.test' })
  beto = await Cliente.create({ empresa_id: A, nome: 'Beto Fictício', email: 'b@example.test' })
  con = await EI360Connection.create({ empresa_id: A, provider: 'DEYE_DIRECT', status: 'active', last_sync_at: coleta, last_sync_status: 'ok' })
})

test('soma os inversores da usina por dia e no mês, sem vazar para o mês vizinho', async () => {
  const [m1, m2] = [await ativo(A, ana, 'M1'), await ativo(A, ana, 'M2')]
  await ler(m1, '2026-11-30', 99)
  await ler(m1, '2026-12-01', 1.1); await ler(m1, '2026-12-25', 5.1)
  await ler(m2, '2026-12-25', 5.2)
  const r = await pedir()
  assert.deepEqual([r.mes, r.dia, r.ultimo_dia, r.usinas.length], ['2026-12', '2026-12-25', '2026-12-25', 1])
  const u = r.usinas[0]
  assert.deepEqual([u.cliente, u.usina, u.dia_kwh, u.mes_kwh, u.parados], ['Ana Fictícia', 'Usina Um', 10.3, 11.4, 0])
  assert.deepEqual(u.dias, { '2026-12-01': { kwh: 1.1, lidos: 1 }, '2026-12-25': { kwh: 10.3, lidos: 2 } })
  const nov = await pedir({ mes: '2026-11' })
  assert.deepEqual([nov.ultimo_dia, nov.usinas[0].mes_kwh, nov.usinas[0].dia_kwh], ['2026-11-30', 99, 10.3])
})

test('o último dia do mês entra no mês certo', async () => {
  await ler(await ativo(A, ana, 'M1'), '2026-10-31', 7)
  assert.equal((await pedir({ mes: '2026-10' })).usinas[0].mes_kwh, 7)
  assert.equal((await pedir({ mes: '2026-11' })).usinas[0].mes_kwh, null)
})

test('conta reconectada: o mesmo dia em duas conexões não soma em dobro', async () => {
  const m = await ativo(A, ana, 'M1')
  await ler(m, '2026-12-25', 8)
  await ler(m, '2026-12-25', 9, { connection_id: new mongoose.Types.ObjectId() })
  assert.equal((await pedir()).usinas[0].mes_kwh, 9)
})

test('paradas: dois dias fechados sem energia; um dia só não conta', async () => {
  const s = {}
  for (const n of ['OK', 'UMDIA', 'ZERO', 'SUMIU', 'ANTIGO', 'NUNCA']) s[n] = await ativo(A, ana, n)
  await ativo(A, ana, 'NOVO', { createdAt: agora })
  await ler(s.OK, '2026-12-25', 3); await ler(s.UMDIA, '2026-12-24', 3)
  await ler(s.ZERO, '2026-12-23', 3); await ler(s.ZERO, '2026-12-24', 0); await ler(s.ZERO, '2026-12-25', 0)
  await ler(s.SUMIU, '2026-12-23', 3); await ler(s.ANTIGO, '2026-05-21', 3)
  const u = (await pedir()).usinas[0]
  assert.deepEqual(Object.fromEntries(u.equipamentos.map((e) => [e.serie, [e.estado, e.ultima_geracao]])), {
    OK: ['ok', '2026-12-25'], UMDIA: ['ok', '2026-12-24'], ZERO: ['sem_gerar', '2026-12-23'], SUMIU: ['sem_dados', '2026-12-23'],
    ANTIGO: ['sem_dados', '2026-05-21'], NUNCA: ['nunca_leu', null], NOVO: ['aguardando', null],
  })
  assert.deepEqual([u.parados, u.sem_leitura], [3, 1])   // nunca lido não é parada
  assert.equal(u.equipamentos.every((e) => e.serie_da_conta), true)
})

test('coleta atrasada avisa e não transforma todo mundo em parada', async () => {
  const m = await ativo(A, ana, 'M1')
  await ler(m, '2026-12-19', 3)
  await EI360Connection.updateOne({ _id: con._id }, { last_sync_at: new Date('2026-12-20T10:30:00Z'), last_sync_status: 'error', last_sync_error: 'Limite.' })
  const r = await pedir()
  assert.deepEqual([r.dia, r.contas[0].atrasada, r.contas[0].erro, r.usinas[0].parados], ['2026-12-19', true, 'Limite.', 0])
})

test('estado: sem conexão, primeira coleta e equipamento fora de uso', () => {
  assert.equal(estadoDoEquipamento({ conexao: null }), 'sem_conexao')
  assert.equal(estadoDoEquipamento({ conexao: { last_sync_at: null } }), 'aguardando')
  assert.equal(estadoDoEquipamento({ emUso: false, conexao: { last_sync_at: coleta } }), 'fora_de_uso')
})

test('equipamento de projeto usa o nome e o cliente do projeto; outra marca não entra', async () => {
  const p = await ProjetoFV.collection.insertOne({ empresa_id: A, clienteId: beto._id, nome: 'Projeto Fictício' })
  const obra = await AtivoEquipamento.create({ empresa_id: A, projeto_id: p.insertedId, tipo: 'inversor', fabricante: 'DEYE', numero_serie: 'P1', createdAt: antes })
  await AtivoEquipamento.create({ empresa_id: A, projeto_id: p.insertedId, tipo: 'inversor', fabricante: 'Kehua', numero_serie: 'K1' })
  await ler(obra, '2026-12-25', 4)
  const r = await pedir()
  assert.deepEqual(r.usinas.map((u) => [u.cliente, u.usina, u.equipamentos.map((e) => e.serie)]), [['Beto Fictício', 'Projeto Fictício', ['P1']]])
  assert.equal(r.usinas[0].equipamentos[0].serie_da_conta, false)
})

test('não mostra dado de outra empresa; mês inválido ou futuro é recusado', async () => {
  const deB = await Cliente.create({ empresa_id: B, nome: 'Cliente de B', email: 'z@example.test' })
  await ler(await ativo(B, deB, 'B1'), '2026-12-25', 50)
  assert.deepEqual((await pedir()).usinas, [])
  for (const mes of ['2027-01', '2026-13', 'x', ['2026-12'], { $ne: 1 }, '']) await assert.rejects(pedir({ mes }), (e) => e.status === 400, JSON.stringify(mes))
})
