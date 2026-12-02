/**
 * trilhasExecucao.check.js — 2026-12-01
 *
 * Trilhas paralelas depois do aceite (Financeiro, Homologação, Engenharia):
 *   1. domínio: valida trilha/passo/data (nunca futura) e marca/desmarca;
 *   2. permissão: ler = qualquer área do projeto; marcar = bloco da trilha;
 *   3. rota: só a opção aceita tem trilhas; marcação grava autor e histórico;
 *      desmarcar remove do estado mas fica no histórico; outro tenant não vê.
 *
 *   node backend/src/dominio/__checks__/trilhasExecucao.check.js
 */
import http from 'node:http'
import express from 'express'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { validarMarcacao, aplicarMarcacao, situacaoDasTrilhas, blocoDaTrilha } from '../trilhas/trilhasExecucao.js'
import { classificarProjetosFV } from '../../services/rbacRotas.js'
import { obterTrilhas, marcarPassoDaTrilha } from '../../controllers/trilhasController.js'
import { ProjetoFV } from '../../models/ProjetoFV.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

// ── 1. Domínio ──────────────────────────────────────────────────────────────
const agora = new Date('2026-12-01T15:00:00Z')
ok(!validarMarcacao({ trilha: 'x', passo: 'pedido', feito: true, agora }).ok, 'trilha desconhecida recusada')
ok(!validarMarcacao({ trilha: 'homologacao', passo: 'parte1', feito: true, agora }).ok, 'passo de outra trilha recusado')
ok(!validarMarcacao({ trilha: 'homologacao', passo: 'pedido', feito: 'sim', agora }).ok, '`feito` precisa ser booleano')
ok(!validarMarcacao({ trilha: 'homologacao', passo: 'pedido', feito: true, data: '2026-12-05', agora }).ok, 'data futura recusada')
ok(!validarMarcacao({ trilha: 'homologacao', passo: 'pedido', feito: true, data: 'abc', agora }).ok, 'data inválida recusada')
ok(validarMarcacao({ trilha: 'homologacao', passo: 'pedido', feito: true, data: '2026-12-02', agora }).ok, 'amanhã em UTC (fuso) aceito')
ok(validarMarcacao({ trilha: 'homologacao', passo: 'pedido', feito: true, agora }).data.getTime() === agora.getTime(), 'sem data = agora')
const m1 = aplicarMarcacao({}, { trilha: 'engenharia', passo: 'instalacao', feito: true, data: agora, por: 'u1', porNome: 'Ana', agora })
ok(m1.estado.engenharia.instalacao.por_nome === 'Ana' && m1.evento.feito === true, 'marcar grava autor e evento')
const m2 = aplicarMarcacao(m1.estado, { trilha: 'engenharia', passo: 'instalacao', feito: false, por: 'u2', agora })
ok(!m2.estado.engenharia.instalacao && m2.evento.feito === false, 'desmarcar remove do estado e gera evento')
const sit = situacaoDasTrilhas(m1.estado)
ok(sit.length === 3 && sit[2].passos.find((p) => p.chave === 'instalacao').feito
  && !sit[2].passos.find((p) => p.chave === 'comissionamento').feito, 'situação traz as 3 trilhas com estado por passo')
ok(blocoDaTrilha('financeiro') === 'financeiro' && blocoDaTrilha('homologacao') === 'fv.homologacao'
  && blocoDaTrilha('engenharia') === 'fv.engenharia', 'bloco dono de cada trilha')

// ── 2. Permissão ────────────────────────────────────────────────────────────
const ler = classificarProjetosFV({ method: 'GET', path: '/abc/trilhas' })
ok(ler.modo === 'qualquer' && ler.acao === 'visualizar' && ler.chaves.includes('financeiro'), 'ler: qualquer área ou financeiro')
for (const [t, b] of [['financeiro', 'financeiro'], ['homologacao', 'fv.homologacao'], ['engenharia', 'fv.engenharia']]) {
  const c = classificarProjetosFV({ method: 'PUT', path: `/abc/trilhas/${t}/x` })
  ok(c.chaves[0] === b && c.modo === 'todos' && c.acao === 'editar', `marcar ${t} exige editar em ${b}`)
}
ok(classificarProjetosFV({ method: 'PUT', path: '/abc/trilhas/inventada/x' }).chaves[0] === 'fv.cadastro', 'trilha desconhecida cai no cadastro')

// ── 3. Rota ─────────────────────────────────────────────────────────────────
const mongo = await MongoMemoryServer.create()
await mongoose.connect(mongo.getUri())
const tenant = new mongoose.Types.ObjectId()
const outro = new mongoose.Types.ObjectId()
const aceita = new mongoose.Types.ObjectId()
const irma = new mongoose.Types.ObjectId()
await ProjetoFV.collection.insertMany([
  { _id: aceita, empresa_id: tenant, proposta_aceite: { aceita: true } },
  { _id: irma, empresa_id: tenant, proposta_aceite: { aceita: false } },
])

let authAtual = { id: 'u-1', nome: 'Maria', empresa_id: tenant }
const app = express()
app.use(express.json())
app.use((req, _res, next) => { req.auth = authAtual; next() })
app.get('/p/:id/trilhas', obterTrilhas)
app.put('/p/:id/trilhas/:trilha/:passo', marcarPassoDaTrilha)
const servidor = http.createServer(app)
await new Promise((r) => servidor.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${servidor.address().port}/p`
const put = async (id, t, p, corpo) => {
  const r = await fetch(`${base}/${id}/trilhas/${t}/${p}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) })
  return { status: r.status, corpo: await r.json() }
}

const g0 = await (await fetch(`${base}/${irma}/trilhas`)).json()
ok(g0.liberado === false && g0.trilhas.length === 3, 'opção não aceita: trilhas listadas, mas fechadas')
ok((await put(irma, 'homologacao', 'pedido', { feito: true })).status === 409, 'opção não aceita não marca')
ok((await put(aceita, 'homologacao', 'pedido', { feito: true, data: '2099-01-01' })).status === 400, 'data futura → 400')

const r1 = await put(aceita, 'homologacao', 'pedido', { feito: true, data: '2026-11-20', observacao: 'protocolo 123' })
const passo = r1.corpo.trilhas.find((t) => t.chave === 'homologacao').passos.find((p) => p.chave === 'pedido')
ok(r1.status === 200 && r1.corpo.liberado && passo.feito && passo.por_nome === 'Maria'
  && new Date(passo.feito_em).toISOString().startsWith('2026-11-20') && passo.observacao === 'protocolo 123',
  'opção aceita marca com data, autor e observação')
await put(aceita, 'engenharia', 'instalacao', { feito: true })
await put(aceita, 'homologacao', 'pedido', { feito: false })
const doc = await ProjetoFV.findById(aceita).lean()
ok(!doc.trilhas_execucao.homologacao.pedido && doc.trilhas_execucao.engenharia.instalacao, 'desmarcar não afeta outra trilha')
ok(doc.trilhas_historico.length === 3 && doc.trilhas_historico[2].feito === false, 'histórico guarda marcar e desmarcar')

authAtual = { id: 'u-2', nome: 'Intruso', empresa_id: outro }
ok((await fetch(`${base}/${aceita}/trilhas`)).status === 404, 'outro tenant não vê')

servidor.close()
await mongoose.disconnect()
await mongo.stop()
console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo ok')
process.exit(falhas ? 1 : 0)
