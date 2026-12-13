/**
 * numerosCatalogo.check.js — 2026-12-12
 *
 * Número do catálogo gravado como texto ("2" + 1 = "21") vira número na
 * gravação (save e updates) e na migração. Texto com informação fica.
 *
 *   node backend/src/dominio/__checks__/numerosCatalogo.check.js
 */
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { numeroLimpo, normalizarNumerosEspecificacoes, normalizarNumerosNoUpdate, numerosComoTexto } from '../catalogo/numerosEspecificacoes.js'
import { setDoEquipamento } from '../../../scripts/normalizar-numeros-catalogo.mjs'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

// ── puro ──
ok(numeroLimpo('20') === 20 && numeroLimpo(' 18,5 ') === 18.5 && numeroLimpo('-0.29') === -0.29, '"20", "18,5", "-0.29" viram número')
ok([numeroLimpo('2/2'), numeroLimpo('220/380'), numeroLimpo('< 3'), numeroLimpo('48 e 30'), numeroLimpo(''), numeroLimpo(20)].every((x) => x === null), 'texto com informação, vazio e número já número: não mexe')
ok(numeroLimpo('1.000') === null && numeroLimpo('1,000') === null, '"1.000" é ambíguo (milhar ou decimal): não converte')

const esp = { strings_por_mppt: '2', corrente_max_por_mppt: '20', tensao_ac: '220/380', dimensoes: '2279', modelo_variante: '3000', n_mppts: 2 }
const r = normalizarNumerosEspecificacoes(esp)
ok(r.especificacoes.strings_por_mppt === 2 && r.especificacoes.corrente_max_por_mppt === 20, 'Solplanet/Growatt: "2" e "20" viram número')
ok(r.especificacoes.tensao_ac === '220/380', '"220/380" fica')
ok(r.especificacoes.dimensoes === '2279' && r.especificacoes.modelo_variante === '3000', 'campo de texto não é tocado mesmo com dígitos')
ok(esp.strings_por_mppt === '2', 'não altera o objeto recebido')
ok(r.especificacoes.strings_por_mppt + 1 === 3, 'a soma agora dá 3, não "21"')
ok(numerosComoTexto(r.especificacoes).length === 0, 'depois de normalizar, nenhum número-em-texto')

const u = { $set: { 'especificacoes.corrente_max_por_mppt': '32', 'especificacoes.strings_por_mppt': '2/1', nome: '5' } }
ok(normalizarNumerosNoUpdate(u) === 1 && u.$set['especificacoes.corrente_max_por_mppt'] === 32 && u.$set['especificacoes.strings_por_mppt'] === '2/1' && u.$set.nome === '5', 'update por dot-notation: só o número limpo')
const u2 = { especificacoes: { n_mppts: '3' } }
ok(normalizarNumerosNoUpdate(u2) === 1 && u2.especificacoes.n_mppts === 3, 'update com especificacoes inteiro')

const m = setDoEquipamento({ especificacoes: { strings_por_mppt: '1', corrente_max_por_mppt: '20', tensao_ac: '220' } })
ok(m && m.$set['especificacoes.strings_por_mppt'] === 1 && m.$set['especificacoes.tensao_ac'] === 220 && m.convertidos.length === 3, 'migração: $set por campo')
ok(setDoEquipamento({ especificacoes: { strings_por_mppt: '2/2', n_mppts: 2 } }) === null, 'migração: nada a fazer → null')

// ── banco ──
const srv = await MongoMemoryServer.create()
await mongoose.connect(srv.getUri())
try {
  const { Equipamento } = await import('../../models/Equipamento.js')
  const eq = await Equipamento.create({ tipo: 'inversor', fabricante: 'Solplanet', modelo: 'ASW9100-S',
    especificacoes: { potencia_kw: 9.1, n_mppts: 2, strings_por_mppt: '1', corrente_max_por_mppt: '20', tensao_ac: '220/380' } })
  let d = await Equipamento.collection.findOne({ _id: eq._id })
  ok(d.especificacoes.strings_por_mppt === 1 && d.especificacoes.corrente_max_por_mppt === 20, 'create grava número')
  ok(d.especificacoes.tensao_ac === '220/380', 'create mantém texto com informação')

  await Equipamento.findByIdAndUpdate(eq._id, { $set: { 'especificacoes.corrente_isc_max': '25' } })
  d = await Equipamento.collection.findOne({ _id: eq._id })
  ok(d.especificacoes.corrente_isc_max === 25, 'findByIdAndUpdate grava número')

  await Equipamento.updateOne({ _id: eq._id }, { $set: { 'especificacoes.n_mppts': '3' } })
  d = await Equipamento.collection.findOne({ _id: eq._id })
  ok(d.especificacoes.n_mppts === 3, 'updateOne grava número')

  const doc = await Equipamento.findById(eq._id)
  doc.especificacoes = { ...doc.especificacoes, tensao_max_entrada: '600' }
  doc.markModified('especificacoes')
  await doc.save()
  d = await Equipamento.collection.findOne({ _id: eq._id })
  ok(d.especificacoes.tensao_max_entrada === 600, 'save de edição grava número')
} finally { await mongoose.disconnect(); await srv.stop() }

console.log(falhas ? `\n${falhas} falha(s)` : '\nOK')
process.exit(falhas ? 1 : 0)
