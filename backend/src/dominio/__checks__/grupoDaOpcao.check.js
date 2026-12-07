/**
 * grupoDaOpcao.check.js — 2026-12-05
 *
 * Opção única vira "Opção 01" de um grupo (fim do laço Proposta ↔ Orçamento):
 *   1. garantirGrupo converte, é idempotente e não converte ampliação/excluído;
 *   2. rota POST /:id/opcoes/grupo: 409 sem orçamento vivo; converte com
 *      orçamento; outro tenant não vê.
 *
 *   node backend/src/dominio/__checks__/grupoDaOpcao.check.js
 */
import http from 'node:http'
import express from 'express'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { garantirGrupo, ROTULO_OPCAO_1 } from '../../services/grupoDaOpcao.js'
import { garantirGrupoDaOpcao } from '../../controllers/agregadosFvController.js'
import { classificarProjetosFV } from '../../services/rbacRotas.js'
import { ProjetoFV } from '../../models/ProjetoFV.js'
import { Orcamento } from '../../models/Orcamento.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

const mongo = await MongoMemoryServer.create()
await mongoose.connect(mongo.getUri())
const tenant = new mongoose.Types.ObjectId()
const outro = new mongoose.Types.ObjectId()
const ids = Array.from({ length: 6 }, () => new mongoose.Types.ObjectId())
const [simples, ampliacao, excluido, semOrc, comOrc, soCancelado] = ids
await ProjetoFV.collection.insertMany([
  { _id: simples, empresa_id: tenant, nome: 'A' },
  { _id: ampliacao, empresa_id: tenant, nome: 'B', tipo_projeto: 'ampliacao' },
  { _id: excluido, empresa_id: tenant, nome: 'C', excluido: true },
  { _id: semOrc, empresa_id: tenant, nome: 'D' },
  { _id: comOrc, empresa_id: tenant, nome: 'E' },
  { _id: soCancelado, empresa_id: tenant, nome: 'F' },
])
await Orcamento.collection.insertMany([
  { projeto_ref: comOrc, empresa_id: tenant, estado: 'RASCUNHO' },
  { projeto_ref: soCancelado, empresa_id: tenant, estado: 'CANCELADO' },
])

// ── 1. Serviço ──────────────────────────────────────────────────────────────
const r1 = await garantirGrupo({ projetoId: simples, empresaId: tenant })
const d1 = await ProjetoFV.collection.findOne({ _id: simples })
ok(r1.convertido && r1.grupo && String(d1.proposta_grupo_id) === String(r1.grupo), 'converte: grava grupo novo')
ok(d1.opcao_numero === 1 && d1.opcao_rotulo === ROTULO_OPCAO_1 && d1.tipo_projeto === 'opcao', 'vira "Opção 01"')
const r2 = await garantirGrupo({ projetoId: simples, empresaId: tenant })
ok(!r2.convertido && String(r2.grupo) === String(r1.grupo), 'idempotente: 2ª chamada devolve o mesmo grupo')
{
  const r = await garantirGrupo({ projetoId: ampliacao, empresaId: tenant })
  const doc = await ProjetoFV.findById(ampliacao).lean()
  ok(r.convertido && doc.proposta_grupo_id && doc.opcao_numero === 1, 'ampliação vira Opção 01 (proposta, envio e aceite)')
  ok(doc.tipo_projeto === 'ampliacao', 'e continua ampliação')
}
ok((await garantirGrupo({ projetoId: excluido, empresaId: tenant })).motivo === 'EXCLUIDO', 'excluído não converte')
ok((await garantirGrupo({ projetoId: simples, empresaId: outro })).motivo === 'NAO_ENCONTRADO', 'outro tenant não converte')
const [c1, c2] = await Promise.all([
  garantirGrupo({ projetoId: comOrc, empresaId: tenant }),
  garantirGrupo({ projetoId: comOrc, empresaId: tenant }),
])
ok(String(c1.grupo) === String(c2.grupo) && (c1.convertido !== c2.convertido), 'corrida: um converte, o outro herda o grupo')
await ProjetoFV.collection.updateOne({ _id: comOrc }, { $unset: { proposta_grupo_id: 1, opcao_numero: 1, opcao_rotulo: 1, tipo_projeto: 1 } })

// ── 2. Permissão ────────────────────────────────────────────────────────────
const perm = classificarProjetosFV({ method: 'POST', path: '/abc/opcoes/grupo' })
ok(perm.chaves.includes('fv.comercial') && perm.acao === 'editar', 'rota exige editar no comercial')

// ── 3. Rota ─────────────────────────────────────────────────────────────────
let authAtual = { id: 'u-1', nome: 'Maria', empresa_id: tenant }
const app = express()
app.use(express.json())
app.use((req, _res, next) => { req.auth = authAtual; next() })
app.post('/p/:id/opcoes/grupo', garantirGrupoDaOpcao)
const servidor = http.createServer(app)
await new Promise((r) => servidor.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${servidor.address().port}/p`
const post = async (id) => {
  const r = await fetch(`${base}/${id}/opcoes/grupo`, { method: 'POST' })
  return { status: r.status, corpo: await r.json() }
}

const s1 = await post(semOrc)
ok(s1.status === 409 && s1.corpo.codigo === 'SEM_ORCAMENTO', 'sem orçamento → 409 SEM_ORCAMENTO')
ok((await post(soCancelado)).status === 409, 'só orçamento cancelado → 409')
const s2 = await post(comOrc)
ok(s2.status === 200 && s2.corpo.convertido && s2.corpo.proposta_grupo_id, 'com orçamento → converte')
const s3 = await post(comOrc)
ok(s3.status === 200 && !s3.corpo.convertido && String(s3.corpo.proposta_grupo_id) === String(s2.corpo.proposta_grupo_id), 'rota idempotente')
const s4 = await post(simples)
ok(s4.status === 200 && String(s4.corpo.proposta_grupo_id) === String(r1.grupo), 'já agrupado: devolve grupo sem exigir orçamento')
authAtual = { id: 'u-2', nome: 'Intruso', empresa_id: outro }
ok((await post(comOrc)).status === 404, 'outro tenant → 404')

servidor.close()
await mongoose.disconnect()
await mongo.stop()
console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo ok')
process.exit(falhas ? 1 : 0)
