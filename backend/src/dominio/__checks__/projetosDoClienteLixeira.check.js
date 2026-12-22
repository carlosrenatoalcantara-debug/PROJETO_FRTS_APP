/**
 * projetosDoClienteLixeira.check.js — 2026-12-22
 *
 * Projeto mandado para a lixeira some da ficha do cliente (e da lista de
 * clientes), em vez de voltar ao recarregar. Dados fictícios.
 *
 *   node backend/src/dominio/__checks__/projetosDoClienteLixeira.check.js
 */
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { ProjetoFV } from '../../models/ProjetoFV.js'
import { listarProjetosFVPorCliente } from '../../controllers/projetosFVController.js'

let falhas = 0
const ok = (c, m) => { if (c) console.log('  ok  ', m); else { falhas++; console.log('  FALHA', m) } }
const srv = await MongoMemoryServer.create()
await mongoose.connect(srv.getUri())
try {
  const clienteId = new mongoose.Types.ObjectId()
  const empresa_id = new mongoose.Types.ObjectId()
  await ProjetoFV.collection.insertMany([
    { clienteId, empresa_id, nome: 'Sistema FV', createdAt: new Date('2026-11-15') },
    { clienteId, empresa_id, nome: 'Ampliação - Sistema FV', excluido: true, excluido_em: new Date(), createdAt: new Date('2026-12-06') },
  ])
  let corpo = null; let status = 200
  const res = { status(s) { status = s; return this }, json(b) { corpo = b; return this } }
  await listarProjetosFVPorCliente({ params: { clienteId: String(clienteId) }, auth: { empresa_id }, query: {} }, res)
  ok(status === 200 && Array.isArray(corpo), `lista responde (status ${status})`)
  ok(corpo?.length === 1 && corpo[0].nome === 'Sistema FV', 'projeto na lixeira não aparece')
} finally { await mongoose.disconnect(); await srv.stop() }
console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo ok'); process.exit(falhas ? 1 : 0)
