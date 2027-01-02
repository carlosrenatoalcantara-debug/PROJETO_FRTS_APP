/**
 * listaProjetosEV.check.js — 2027-01-02
 *
 * A lista de projetos EV vem do banco, só da própria organização, e uma falha
 * aparece como erro (antes caía em projetos de exemplo, com status 200).
 *
 *   node backend/src/controllers/__checks__/listaProjetosEV.check.js
 */
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { ProjetoEV } from '../../models/ProjetoEV.js'
import { Cliente } from '../../models/Cliente.js'
import { listarProjetosEV } from '../projetosEVController.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const mongod = await MongoMemoryServer.create()
await mongoose.connect(mongod.getUri())

const empresa_id = new mongoose.Types.ObjectId()
const outra = new mongoose.Types.ObjectId()
const cli = await Cliente.create({ nome: 'Cliente Teste', email: 'c@teste.invalid', empresa_id })
await ProjetoEV.create({ clienteId: cli._id, empresa_id, nome: 'EV real' })
await ProjetoEV.create({ clienteId: cli._id, empresa_id: outra, nome: 'EV de outra' })

const listar = async (auth) => {
  const res = { statusCode: 200, body: null, status(c) { this.statusCode = c; return this }, json(b) { this.body = JSON.parse(JSON.stringify(b)); return this } }
  await listarProjetosEV({ auth, params: {}, query: {}, headers: {} }, res)
  return res
}
const r = await listar({ empresa_id })
ok(r.statusCode === 200 && r.body.length === 1 && r.body[0].nome === 'EV real', 'lista só o projeto real da organização')
ok(r.body[0]?.clienteId?.nome === 'Cliente Teste', 'cliente vem preenchido')
ok((await listar({ empresa_id: new mongoose.Types.ObjectId() })).body.length === 0, 'organização sem projeto: lista vazia, sem exemplo')

const original = ProjetoEV.find
ProjetoEV.find = () => { throw new Error('falha simulada') }
const f = await listar({ empresa_id })
ProjetoEV.find = original
ok(f.statusCode === 500 && !Array.isArray(f.body), 'falha do banco aparece como erro, não como projeto de exemplo')

await mongoose.disconnect()
await mongod.stop()
console.log(falhas ? `\n✗ ${falhas} falha(s)` : '\n✓ tudo certo')
process.exit(falhas ? 1 : 0)
