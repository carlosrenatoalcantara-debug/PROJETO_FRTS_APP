import test, { before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import express from 'express'
import { MongoMemoryServer } from 'mongodb-memory-server'

process.env.JWT_SECRET = 'a'.repeat(64)
process.env.JWT_REFRESH_SECRET = 'c'.repeat(64)
process.env.ENCRYPTION_KEY = 'b'.repeat(64)

const { createGrowattConnector, energiaDoDia } = await import('../../src/ei360/growatt/growattConnector.js')
const { GrowattApiError } = await import('../../src/ei360/growatt/growattClient.js')
const { servicoGrowatt } = await import('../../src/services/ei360GrowattService.js')
const { decryptEi360Secrets } = await import('../../src/services/ei360SecretService.js')
const { default: rotas } = await import('../../src/routes/ei360.js')
const { default: JWTService } = await import('../../src/security/jwt.js')
const { decodificarUsuario, protegerBloco, exigirOrganizacao } = await import('../../src/middleware/rbacMiddleware.js')
const { EI360Connection } = await import('../../src/models/EI360Connection.js')
const { EI360Telemetry } = await import('../../src/models/EI360Telemetry.js')
const { AtivoEquipamento } = await import('../../src/models/AtivoEquipamento.js')

const DIA = '2026-12-24'
const TOKEN = 'tokenficticio0123456789'
const l = (hora, eacToday, dia = DIA) => ({ time: `${dia} ${hora}`, eacToday })
const limite = () => new GrowattApiError('GROWATT_LIMITE', 'Limite.')
const agora = () => new Date('2026-12-25T10:30:00Z')   // 7h30 em Fortaleza

// ── Energia do dia ──
test('energia do dia: usa o acumulado final e arredonda o float da origem', () => {
  assert.equal(energiaDoDia([l('17:40:00', 137.10000610351562), l('05:00:00', 0)], DIA), 137.1)
  assert.equal(energiaDoDia([l('05:00:00', 0), l('17:00:00', '0')], DIA), 0)
  assert.equal(energiaDoDia([{ time: `${DIA} 12:00:00`, powerToday: 8 }], DIA), 8)
})
test('energia do dia: descarta o total de ontem repetido ao amanhecer', () => {
  assert.equal(energiaDoDia([l('04:55:00', 140), l('05:00:00', 140), l('05:05:00', 0), l('17:00:00', 60)], DIA), 60)
})
test('energia do dia: contador zerado à noite ou falha à tarde não apaga o dia', () => {
  assert.equal(energiaDoDia([l('06:00:00', 1), l('15:00:00', 90), l('15:05:00', 0), l('17:00:00', 100), l('23:59:00', 0)], DIA), 100)
})
test('energia do dia: sem leitura é nulo; contrato diferente é erro', () => {
  assert.equal(energiaDoDia([], DIA), null)
  assert.throws(() => energiaDoDia([{ time: `${DIA} 10:00:00` }], DIA), GrowattApiError)
  assert.throws(() => energiaDoDia([l('10:00:00', 5, '2026-12-23')], DIA), GrowattApiError)
  assert.throws(() => energiaDoDia([l('10:00:00', -1)], DIA), GrowattApiError)
})

// ── Conector ──
const montar = ({ ativos = [{ _id: 'a1', numero_serie: 'sn-1' }], dia, equipamentos = [{ deviceSn: 'SN-1', deviceType: 'max' }], ...deps } = {}) => {
  const pedidos = [], avisos = {}, esperas = []
  const conector = createGrowattConnector({
    listarAtivos: async () => ativos, agora, esperar: async (ms) => { esperas.push(ms) },
    avisar: (c, { quantidade }) => { avisos[c] = quantidade },
    criarCliente: () => ({
      equipamentos: async () => equipamentos,
      dia: async (sns, tipo, d) => { pedidos.push([d, tipo, sns.join()]); return dia ? dia(sns, tipo, d) : Object.fromEntries(sns.map((s) => [s, [l('17:00:00', 10, d)]])) },
    }),
    ...deps,
  })
  const rodar = (dias = 30) => conector.fetchTelemetry({ connection: { empresa_id: 'e' }, secrets: {}, since: new Date(agora() - dias * 86400000), until: agora() })
  return { rodar, pedidos, avisos, esperas }
}

test('pede do dia mais novo ao mais antigo, só dias encerrados, no horário local', async () => {
  const { rodar, pedidos } = montar()
  const r = await rodar(3)
  assert.deepEqual(pedidos.map((p) => p[0]), ['2026-12-24', '2026-12-23', '2026-12-22'])
  assert.equal(r[0].period_start.toISOString(), '2026-12-24T03:00:00.000Z')
  assert.equal(r[0].period_end.toISOString(), '2026-12-25T03:00:00.000Z')
  assert.equal(r[0].source_record_id, 'SN-1:energia-dia:2026-12-24')
})
test('antes das 6h da manhã, ontem ainda não está fechado', async () => {
  const { rodar, pedidos } = montar({ agora: () => new Date('2026-12-25T08:00:00Z') })
  await rodar(2)
  assert.equal(pedidos[0][0], '2026-12-23')
})
test('relê uma semana e pula o que já foi gravado antes disso', async () => {
  const jaGravados = new Set()
  for (let i = 1; i <= 29; i++) jaGravados.add(`SN-1:energia-dia:${new Date(Date.parse('2026-12-25') - i * 86400000).toISOString().slice(0, 10)}`)
  const { rodar, pedidos } = montar({ jaGravados })
  await rodar()
  assert.deepEqual([pedidos.length, pedidos.at(-1)[0]], [8, '2026-11-25'])   // 7 relidos + o único que falta
})
test('separa por tipo e conta o que ficou de fora', async () => {
  const { rodar, pedidos, avisos } = montar({
    ativos: ['SN-1', 'SN-2', 'SN-3', 'SN-4', 'OUTRA', 'REP', 'REP'].map((numero_serie, i) => ({ _id: `a${i}`, numero_serie })),
    equipamentos: [{ deviceSn: 'SN-1', deviceType: 'max' }, { deviceSn: 'SN-2', deviceType: 'inv' }, { deviceSn: 'SN-3', deviceType: 'sph' }, { deviceSn: 'SN-4', deviceType: 'min' }, { deviceSn: 'NAO-CADASTRADO', deviceType: 'max' }],
  })
  assert.equal((await rodar(1)).length, 2)
  assert.deepEqual(pedidos, [[DIA, 'max', 'SN-1'], [DIA, 'inv', 'SN-2']])
  assert.deepEqual(avisos, { SERIE_REPETIDA: 1, ATIVO_FORA_DA_CONTA: 1, TIPO_SEM_SUPORTE: 2 })
})
test('limite: espera 5 minutos e repete; persistindo, entrega o que já veio', async () => {
  let n = 0
  const um = montar({ dia: (sns, _t, d) => { if (++n === 2) throw limite(); return { [sns[0]]: [l('17:00:00', 10, d)] } } })
  assert.equal((await um.rodar(3)).length, 3)
  assert.ok(um.esperas.includes(305000))
  let m = 0
  const dois = montar({ dia: (sns, _t, d) => { if (++m > 1) throw limite(); return { [sns[0]]: [l('17:00:00', 10, d)] } } })
  assert.equal((await dois.rodar(5)).length, 1)
  assert.deepEqual(dois.avisos, { DIAS_PENDENTES: 4 })
  await assert.rejects(montar({ dia: () => { throw limite() } }).rodar(2), (e) => e.codigo === 'GROWATT_LIMITE')
})
test('resposta com série não pedida ou em outro formato é erro', async () => {
  await assert.rejects(montar({ dia: () => ({ OUTRA: [] }) }).rodar(1), GrowattApiError)
  await assert.rejects(montar({ dia: () => ({ 'SN-1': 'x' }) }).rodar(1), GrowattApiError)
})

// ── Banco e rotas ──
const A = new mongoose.Types.ObjectId(), B = new mongoose.Types.ObjectId(), projeto = new mongoose.Types.ObjectId()
let mongod, servidor, url, dias
const cliente = ({ falha, lista = [{ deviceSn: 'SN-1', deviceType: 'max' }], energia = 10 } = {}) => () => ({
  equipamentos: async () => { if (falha) throw falha; return lista },
  dia: async (sns, _t, d) => { dias.push(d); return { [sns[0]]: [l('17:00:00', energia, d)] } },
})
before(async () => {
  mongod = await MongoMemoryServer.create()
  await mongoose.connect(mongod.getUri(), { autoIndex: false })
  await EI360Telemetry.syncIndexes()
  const app = express()
  app.use(express.json(), decodificarUsuario)
  app.use('/api/ei360', protegerBloco('fv.engenharia'), exigirOrganizacao, rotas)
  await new Promise((r) => { servidor = app.listen(0, '127.0.0.1', r) })
  url = `http://127.0.0.1:${servidor.address().port}/api/ei360/growatt`
})
after(async () => { await new Promise((r) => servidor.close(r)); await mongoose.disconnect(); await mongod.stop() })
beforeEach(async () => {
  dias = []
  await Promise.all([EI360Connection, EI360Telemetry, AtivoEquipamento].map((M) => M.deleteMany({})))
  await AtivoEquipamento.create([A, B].map((empresa_id) => ({ empresa_id, projeto_id: projeto, tipo: 'inversor', numero_serie: 'SN-1' })))
})
const rapido = { esperar: async () => {}, agora }

test('salva o token cifrado e recusa o que não serve', async () => {
  const falhas = [[new GrowattApiError('GROWATT_PERMISSAO', 'x'), 422], [limite(), 429], [new GrowattApiError('GROWATT_HTTP', 'x'), 502]]
  for (const [falha, status] of falhas) await assert.rejects(servicoGrowatt.salvar(A, { token: TOKEN }, { criarCliente: cliente({ falha }) }), (e) => e.status === status)
  await assert.rejects(servicoGrowatt.salvar(A, { token: TOKEN }, { criarCliente: cliente({ lista: [] }) }), (e) => e.codigo === 'SEM_EQUIPAMENTOS')
  await assert.rejects(servicoGrowatt.salvar(A, { token: 'curto' }), (e) => e.status === 400)
  assert.equal(await EI360Connection.countDocuments(), 0)

  assert.deepEqual(await servicoGrowatt.salvar(A, { token: ` ${TOKEN}\n` }, { criarCliente: cliente() }), { conta: 'Conta Growatt', equipamentos: 1 })
  const bruto = await EI360Connection.findOne({ empresa_id: A }).select('+secret_ciphertext').lean()
  assert.equal(decryptEi360Secrets(bruto.secret_ciphertext, bruto._id).token, TOKEN)
  assert.equal((JSON.stringify(bruto) + JSON.stringify(await servicoGrowatt.estado(A))).includes(TOKEN), false)
  assert.equal((await servicoGrowatt.estado(B)).conexao, null)
})
test('coleta grava 30 dias; a seguinte relê só a semana e não diminui', async () => {
  await servicoGrowatt.salvar(A, { token: TOKEN }, { criarCliente: cliente() })
  const rodar = async (energia) => (await (await servicoGrowatt.iniciarColeta(A, { ...rapido, criarCliente: cliente({ energia }) })).fim).resultado
  assert.equal((await rodar(10)).novas, 30)
  dias = []
  assert.equal((await rodar(0)).atualizadas, 0)
  assert.equal(dias.length, 7)
  assert.equal((await rodar(12)).atualizadas, 7)
  assert.equal(await EI360Telemetry.countDocuments({ empresa_id: A }), 30)
  assert.equal(await EI360Telemetry.countDocuments({ empresa_id: B }), 0)
})
test('rotas: ver exige engenharia; mexer exige administrar', async () => {
  const chamar = (method, perfil, c = '') => fetch(url + c, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${new JWTService().generateAccessToken({ sub: String(A), perfil, empresa_id: String(A) })}` },
    body: method === 'PUT' ? '{"token":"curto"}' : undefined,
  }).then((r) => r.status)
  assert.equal(await chamar('GET', 'financeiro'), 403)
  assert.equal(await chamar('GET', 'tecnico'), 200)
  for (const [m, c] of [['PUT', ''], ['DELETE', ''], ['POST', '/coletar']]) assert.equal(await chamar(m, 'engenheiro', c), 403)
  assert.equal(await chamar('PUT', 'administrador'), 400)
  assert.equal(await chamar('DELETE', 'administrador'), 404)
})
