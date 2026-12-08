/**
 * folhaNula.check.js — 2026-12-08
 *
 * Projeto novo nasce com `homologacao.folha = null`. Escolher o "Motivo da
 * solicitação" dava "Cannot create field 'atualizado_em' in element {folha: null}".
 *
 *   node backend/src/dominio/__checks__/folhaNula.check.js
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..')
const rota = readFileSync(path.join(RAIZ, 'backend/src/routes/homologacao.js'), 'utf8')
ok(!/'homologacao\.folha\.atualizado_em'/.test(rota), 'PUT /folha não grava dentro de folha nula por dot-notation')
ok(/await garantirFolha\(filtroPedido\)/.test(rota), 'pedido ao comercial garante a folha antes de gravar')

const srv = await MongoMemoryServer.create()
await mongoose.connect(srv.getUri())
try {
  const { ProjetoFV } = await import('../../models/ProjetoFV.js')
  const { insertedId: a } = await ProjetoFV.collection.insertOne({ nome: 'A', homologacao: { folha: null } })
  const { insertedId: b } = await ProjetoFV.collection.insertOne({ nome: 'B' })
  let erro = null
  try { await ProjetoFV.updateOne({ _id: a }, { $set: { 'homologacao.folha.atualizado_em': new Date() } }) } catch (e) { erro = e }
  ok(/Cannot create field/.test(erro?.message ?? ''), 'reproduz o erro antigo (dot-notation em folha nula)')
  for (const id of [a, b]) {
    const atual = await ProjetoFV.findOne({ _id: id }, { 'homologacao.folha': 1 }).lean()
    const folha = { ...(atual.homologacao?.folha ?? {}), dados: { motivo: 'x' }, atualizado_em: new Date() }
    const tem = atual.homologacao && typeof atual.homologacao === 'object'
    await ProjetoFV.updateOne({ _id: id }, { $set: tem ? { 'homologacao.folha': folha } : { homologacao: { folha } } })
    const depois = await ProjetoFV.collection.findOne({ _id: id })
    ok(depois.homologacao?.folha?.dados?.motivo === 'x', `grava a folha (${tem ? 'folha nula' : 'sem homologacao'})`)
  }
} finally { await mongoose.disconnect(); await srv.stop() }

console.log(falhas ? `\n${falhas} falha(s)` : '\nOK')
process.exit(falhas ? 1 : 0)
