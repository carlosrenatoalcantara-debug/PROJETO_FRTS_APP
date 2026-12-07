/**
 * especificacoesFonteUnica.check.js — 2026-12-07
 *
 * `especificacoes` é a fonte única do equipamento; `specs_canonicas` é só a
 * projeção dela. Este check trava o furo que sobrava: update por query
 * (findByIdAndUpdate / updateOne / updateMany) pula o pre('save') e deixava a
 * projeção com o valor antigo.
 *
 *   node backend/src/dominio/__checks__/especificacoesFonteUnica.check.js
 */
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { Equipamento, updateTocaEspecificacoes } from '../../models/Equipamento.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

ok(updateTocaEspecificacoes({ $set: { 'especificacoes.voc': 50 } }), 'detecta $set de campo de especificacoes')
ok(updateTocaEspecificacoes({ especificacoes: {} }), 'detecta troca inteira de especificacoes')
ok(!updateTocaEspecificacoes({ $set: { 'aprovacao_tecnica.status': 'aprovado' } }), 'ignora update que não mexe em especificacoes')
ok(!updateTocaEspecificacoes(null), 'update vazio não reprojeta')

const mongod = await MongoMemoryServer.create()
await mongoose.connect(mongod.getUri())
try {
  const mod = await Equipamento.create({ tipo: 'modulo', fabricante: 'Fictícia', modelo: 'M-600',
    especificacoes: { potencia_wp: 600, voc: 49.5, vmp: 41.2, isc: 15.3, imp: 14.6 } })
  ok(mod.specs_canonicas?.voc_v === 49.5, `save projeta (voc_v = ${mod.specs_canonicas?.voc_v})`)

  await Equipamento.findByIdAndUpdate(mod._id, { $set: { 'especificacoes.voc': 50.1 } })
  let d = await Equipamento.findById(mod._id).lean()
  ok(d.specs_canonicas?.voc_v === 50.1, `findByIdAndUpdate reprojeta (voc_v = ${d.specs_canonicas?.voc_v})`)

  await Equipamento.updateOne({ _id: mod._id }, { $set: { 'especificacoes.coef_temp_voc': -0.26 } })
  d = await Equipamento.findById(mod._id).lean()
  ok(d.specs_canonicas?.coef_temp_voc_pct_c === -0.26, 'updateOne reprojeta (coef. Voc)')

  const inv = await Equipamento.create({ tipo: 'inversor', fabricante: 'Fictícia', modelo: 'I-5K',
    especificacoes: { potencia_kw: 5, tensao_max_entrada: 600, tensao_mppt_min: 90, tensao_mppt_max: 550, n_mppts: 2 } })
  await Equipamento.updateMany({ _id: { $in: [inv._id] } }, { $set: { 'especificacoes.tensao_mppt_min': 120 } })
  d = await Equipamento.findById(inv._id).lean()
  ok(d.specs_canonicas?.mppt_min_v === 120, `updateMany reprojeta inversor (mppt_min_v = ${d.specs_canonicas?.mppt_min_v})`)

  const antes = (await Equipamento.findById(inv._id).lean()).specs_canonicas
  await Equipamento.updateOne({ _id: inv._id }, { $set: { ativo: false } })
  const depois = (await Equipamento.findById(inv._id).lean()).specs_canonicas
  ok(JSON.stringify(antes) === JSON.stringify(depois), 'update sem especificacoes não mexe na projeção')
} finally {
  await mongoose.disconnect()
  await mongod.stop()
}

console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo')
process.exit(falhas ? 1 : 0)
