import test, { before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'

process.env.JWT_SECRET = 'a'.repeat(64)
process.env.JWT_REFRESH_SECRET = 'c'.repeat(64)
process.env.ENCRYPTION_KEY = 'b'.repeat(64)

const { absorverVinculo, equipamentosParaVincular, esquecerContas, sugerirCliente, vincular } = await import('../../src/services/ei360VinculoService.js')
const { servicoDeye } = await import('../../src/services/ei360DeyeService.js')
const { servicoGrowatt } = await import('../../src/services/ei360GrowattService.js')
const { AtivoEquipamento } = await import('../../src/models/AtivoEquipamento.js')
const { Cliente } = await import('../../src/models/Cliente.js')
const { EI360Connection } = await import('../../src/models/EI360Connection.js')
const { EI360Telemetry } = await import('../../src/models/EI360Telemetry.js')

const A = new mongoose.Types.ObjectId(), B = new mongoose.Types.ObjectId()
const D = 'DEYE_DIRECT'
let mongod, ana, beto, deB, chamadas
const conta = (itens) => ({ provider: D, nome: 'Deye', equipamentosDaConta: async () => { chamadas++; if (itens instanceof Error) throw itens; return itens } })
const padrao = [
  { serie: 'sn-1', tipo: 'inversor', usina: 'ANA FICTICIA' },
  { serie: 'SN-2', tipo: 'microinversor', usina: 'Ana Fictícia Praia' },
  { serie: 'SN-3', tipo: 'inversor', usina: 'Outra' },
]
const servicos = [conta(padrao)]
const pedir = (serie, c) => ({ provider: D, serie, cliente_id: String(c._id) })

before(async () => {
  mongod = await MongoMemoryServer.create()
  await mongoose.connect(mongod.getUri(), { autoIndex: false })
})
after(async () => { await mongoose.disconnect(); await mongod.stop() })
beforeEach(async () => {
  chamadas = 0; esquecerContas(A); esquecerContas(B)
  await Promise.all([AtivoEquipamento, Cliente, EI360Connection, EI360Telemetry].map((M) => M.deleteMany({})))
  ;[ana, beto, deB] = await Promise.all([[A, 'Ana Fictícia'], [A, 'Beto Fictício'], [B, 'Cliente de B']].map(([empresa_id, nome], i) => Cliente.create({ empresa_id, nome, email: `c${i}@example.test` })))
})

test('sugestão: ignora acento e palavra comum, não chuta em empate nem por um nome só', () => {
  const c = [{ id: '1', nome: 'José da Silva Araújo' }, { id: '2', nome: 'Maria Souza' }, { id: '3', nome: 'Rui Lima A' }, { id: '4', nome: 'Rui Lima B' }, { id: '5', nome: 'Cinthia' }]
  assert.deepEqual(sugerirCliente('Usina MARIA de souza 02', c), { cliente_id: '2', certa: true })
  assert.deepEqual(sugerirCliente('Jose Araujo', c), { cliente_id: '1', certa: false })
  assert.deepEqual(sugerirCliente('Cinthia', c), { cliente_id: '5', certa: false })
  for (const u of ['Rui Lima', 'Silva', 'Cinthia Rocha', '', 'Usina 01']) assert.equal(sugerirCliente(u, c), null, u)
})

test('lista: sugere, guarda por 10 minutos e não mostra dado de outra empresa', async () => {
  const r = await equipamentosParaVincular(A, { servicos })
  assert.deepEqual(r.equipamentos.map((e) => [e.serie, e.vinculado, e.sugestao?.certa ?? null]), [['SN-1', false, true], ['SN-2', false, false], ['SN-3', false, null]])
  assert.deepEqual(r.clientes.map((c) => c.nome), ['Ana Fictícia', 'Beto Fictício'])
  assert.deepEqual(Object.keys(r.clientes[0]).sort(), ['cidade', 'id', 'nome'])
  await equipamentosParaVincular(A, { servicos })
  assert.equal(chamadas, 1)
  await equipamentosParaVincular(A, { servicos, atualizar: true })
  assert.equal(chamadas, 2)
})

test('falha de um fabricante não derruba a lista nem fica guardada', async () => {
  const seguro = Object.assign(new Error('Limite.'), { seguro: true })
  const r = await equipamentosParaVincular(A, { servicos: [conta(padrao), { ...conta(seguro), nome: 'Growatt' }, { ...conta(new Error('segredo')), nome: 'X' }] })
  assert.equal(r.equipamentos.length, 3)
  assert.deepEqual(r.falhas, [{ fabricante: 'Growatt', erro: 'Limite.' }, { fabricante: 'X', erro: 'Falha ao consultar a conta.' }])
  assert.equal((await equipamentosParaVincular(A, { servicos })).falhas.length, 0)
})

test('vincula sem duplicar, troca o cliente e pede releitura de 30 dias', async () => {
  await EI360Connection.create({ empresa_id: A, provider: D, status: 'active', last_sync_at: new Date() })
  assert.deepEqual(await vincular(A, [pedir('sn-1', ana), pedir('SN-2', ana)], { servicos, usuario: 'x@example.test' }), { novos: 2, alterados: 0, de_projeto: 0 })
  assert.deepEqual(await vincular(A, [pedir('SN-1', beto)], { servicos }), { novos: 0, alterados: 1, de_projeto: 0 })
  const ativos = await AtivoEquipamento.find({ empresa_id: A }).sort({ numero_serie: 1 }).lean()
  assert.deepEqual(ativos.map((a) => [a.numero_serie, a.tipo, String(a.cliente_id), a.projeto_id, a.status, a.localizacao]), [
    ['SN-1', 'inversor', String(beto._id), null, 'operacional', 'ANA FICTICIA'], ['SN-2', 'microinversor', String(ana._id), null, 'operacional', 'Ana Fictícia Praia']])
  assert.equal(ativos[0].historico.length, 2)
  assert.equal((await EI360Connection.findOne({ empresa_id: A })).reler_tudo, true)
  assert.equal((await equipamentosParaVincular(A, { servicos })).equipamentos.filter((e) => e.vinculado).length, 2)
  // o documento continua válido para quem salva por outro caminho
  const doc = await AtivoEquipamento.findOne({ numero_serie: 'SN-1' }); doc.observacoes = 'ok'; await doc.save()
  await assert.rejects(AtivoEquipamento.create({ empresa_id: A, tipo: 'inversor' }), /projeto_id/)
})

test('recusa: cliente de outra empresa, série fora da conta, lista vazia ou id inválido', async () => {
  for (const [itens, status] of [[[pedir('SN-1', deB)], 404], [[pedir('NAO-EXISTE', ana)], 409], [[], 400], [null, 400],
    [[{ provider: D, serie: 'SN-1', cliente_id: { $ne: null } }], 400], [[{ provider: D, serie: 'SN-1', cliente_id: 'x' }], 400]]) {
    await assert.rejects(vincular(A, itens, { servicos }), (e) => e.status === status)
  }
  assert.equal(await AtivoEquipamento.countDocuments(), 0)
})

test('equipamento de projeto mantém o cliente do projeto', async () => {
  await AtivoEquipamento.create({ empresa_id: A, projeto_id: new mongoose.Types.ObjectId(), cliente_id: ana._id, tipo: 'inversor', numero_serie: 'SN-1' })
  assert.deepEqual(await vincular(A, [pedir('SN-1', beto)], { servicos }), { novos: 0, alterados: 0, de_projeto: 1 })
  assert.equal((await equipamentosParaVincular(A, { servicos })).equipamentos[0].de_projeto, true)
  assert.equal(await AtivoEquipamento.countDocuments(), 1)
})

test('série lida em obra absorve o vínculo e leva as leituras', async () => {
  await vincular(A, [pedir('SN-1', ana)], { servicos })
  const v = await AtivoEquipamento.findOne({ numero_serie: 'SN-1' })
  const con = new mongoose.Types.ObjectId()
  await EI360Telemetry.create({ empresa_id: A, ativo_id: v._id, connection_id: con, provider: D, source_record_id: 'x', metric: 'generation_energy', reading_kind: 'interval', value: 1, unit: 'kWh', measured_at: new Date(), collected_at: new Date(), connector_version: '1' })
  const obra = await AtivoEquipamento.create({ empresa_id: A, projeto_id: new mongoose.Types.ObjectId(), tipo: 'inversor', numero_serie: 'SN-1' })
  await absorverVinculo(v._id, obra)
  assert.equal(await AtivoEquipamento.countDocuments(), 1)
  assert.equal(String((await EI360Telemetry.findOne()).ativo_id), String(obra._id))
  await absorverVinculo(obra._id, obra)   // equipamento de projeto nunca é apagado
  assert.equal(await AtivoEquipamento.countDocuments(), 1)
})

test('cada fabricante lista só geradores; Deye traz o nome da usina', async () => {
  const deye = () => ({
    empresas: async () => [], usinas: async () => [{ id: 1, name: 'Usina Um' }],
    equipamentosDasUsinas: async () => [{ deviceSn: 'D1', deviceType: 'INVERTER', stationId: 1 }, { deviceSn: 'D2', deviceType: 'MICRO_INVERTER', stationId: 1 }, { deviceSn: 'L', deviceType: 'COLLECTOR', stationId: 1 }],
  })
  const growatt = () => ({ equipamentos: async () => [{ deviceSn: 'G1', deviceType: 'max' }, { deviceSn: 'G2', deviceType: 'sph' }] })
  assert.equal(await servicoDeye.equipamentosDaConta(A, { criarCliente: deye }), null)
  await servicoDeye.salvar(A, { app_id: '1', app_secret: 's', email: 'e@example.test', senha: 'x' }, { criarCliente: deye })
  await servicoGrowatt.salvar(A, { token: 'tokenficticio0123456789' }, { criarCliente: growatt })
  assert.deepEqual(await servicoDeye.equipamentosDaConta(A, { criarCliente: deye }), [{ serie: 'D1', tipo: 'inversor', usina: 'Usina Um', usina_id: '1' }, { serie: 'D2', tipo: 'microinversor', usina: 'Usina Um', usina_id: '1' }])
  assert.deepEqual(await servicoGrowatt.equipamentosDaConta(A, { criarCliente: growatt }), [{ serie: 'G1', tipo: 'inversor', usina: '', usina_id: '' }])
})
