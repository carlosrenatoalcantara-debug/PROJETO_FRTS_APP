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
import {
  numeroLimpo, normalizarNumerosEspecificacoes, normalizarNumerosNoUpdate, numerosComoTexto,
  CAMPOS_NUMERICOS, NUMERICOS_DO_ESQUEMA, numerosInvalidos, mensagemNumerosInvalidos,
  descartarNumerosInvalidos, descartarNumerosInvalidosNoUpdate,
} from '../catalogo/numerosEspecificacoes.js'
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

// ── só número (2026-12-22) ──
ok(['strings_max_mppt', 'corrente_max_por_entrada', 'oversizing_max', 'dc_ac_ratio_max', 'capacidade_kwh', 'corrente_a'].every((k) => CAMPOS_NUMERICOS.has(k)),
  'CAMPOS_NUMERICOS inclui os campos "number" do esquema da tela (e os nomes antigos)')
ok(!NUMERICOS_DO_ESQUEMA.has('tensao_v') && !NUMERICOS_DO_ESQUEMA.has('frequencia_hz') && NUMERICOS_DO_ESQUEMA.has('corrente_max_por_mppt'),
  'tensao_v (texto no EV) e frequencia_hz (texto) fora; corrente_max_por_mppt dentro')

const inv = numerosInvalidos('inversor', {
  potencia_kw: '18 A', n_mppts: '2', tensao_max_entrada: 1100, corrente_max_por_mppt: '25/12.5', peso_kg: '1.000',
  tensao_ac: '220/380', frequencia_hz: '50/60', thdi: '<3%', fator_potencia: '>0.99', strings_por_mppt: '2/2', entradas_por_mppt: [2, 2],
  dc_ac_ratio_max: 'alto', eficiencia_maxima: '',
})
ok(JSON.stringify(inv.map((i) => i.campo).sort()) === JSON.stringify(['corrente_max_por_mppt', 'dc_ac_ratio_max', 'peso_kg', 'potencia_kw']),
  'inválidos: "18 A", "25/12.5", "1.000" e nome antigo com texto; número limpo, vazio e texto de propósito passam')
ok(mensagemNumerosInvalidos(inv).includes('Potência nominal (kW): "18 A" não é número.'), 'mensagem diz o campo e o valor')
ok(numerosInvalidos('estrutura', { potencia_kw: 'x' }).length === 0 && numerosInvalidos('otimizador', { voc: 'x' }).length === 0,
  'tipo sem esquema não é validado (não cai no esquema do inversor)')
ok(numerosInvalidos('carregador_ev', { fases: 'tri', tensao_v: '220/380' }).length === 0, 'EV: fases e tensão são texto')
ok(numerosInvalidos('modulo', { potencia_wp: true, voc: [49] }).length === 2, 'booleano e array em campo numérico são inválidos')
const desc = descartarNumerosInvalidos('modulo', { potencia_wp: 550, voc: '≈49', dimensoes: '2279x1134' })
ok(desc.descartados.length === 1 && !('voc' in desc.especificacoes) && desc.especificacoes.dimensoes === '2279x1134', 'descarte tira só o campo inválido')

const up = { $set: { 'especificacoes.potencia_kw': '1.000', 'especificacoes.corrente_max_por_mppt': '25/12.5', 'especificacoes.tensao_ac': '220/380', 'especificacoes.tensao_v': 'x' } }
const du = descartarNumerosInvalidosNoUpdate(up)
ok(du.length === 1 && !('especificacoes.potencia_kw' in up.$set) && up.$set['especificacoes.corrente_max_por_mppt'] === '25/12.5'
  && up.$set['especificacoes.tensao_ac'] === '220/380' && up.$set['especificacoes.tensao_v'] === 'x',
  'update: descarta número inválido; corrente "25/12.5" fica para os grupos; texto e chave ambígua intactos')
const up2 = { especificacoes: { peso_kg: '40 kg', n_mppts: 2 } }
ok(descartarNumerosInvalidosNoUpdate(up2).length === 1 && up2.especificacoes.n_mppts === 2 && !('peso_kg' in up2.especificacoes), 'update com especificacoes inteiro')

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

  // Caminho automático: grava sem o campo inválido.
  const auto = await Equipamento.create({ tipo: 'modulo', fabricante: 'Fab', modelo: 'M-550',
    especificacoes: { potencia_wp: 550, voc: '49,6', isc: '14 A' } })
  d = await Equipamento.collection.findOne({ _id: auto._id })
  ok(d.especificacoes.voc === 49.6 && !('isc' in d.especificacoes), 'save automático: "49,6" vira número, "14 A" não é gravado')

  await Equipamento.updateOne({ _id: auto._id }, { $set: { 'especificacoes.imp': '13.2A', 'especificacoes.vmp': '41.2' } })
  d = await Equipamento.collection.findOne({ _id: auto._id })
  ok(d.especificacoes.vmp === 41.2 && !('imp' in d.especificacoes), 'updateOne automático: descarta só o inválido')

  // Corrente diferente por MPPT em texto: vai para os grupos e o campo único vira número.
  const assim = await Equipamento.create({ tipo: 'inversor', fabricante: 'Fab', modelo: 'INV-2M',
    especificacoes: { tipo_topologia: 'STRING', potencia_kw: 10, n_mppts: 2, entradas_por_mppt: '2/1', corrente_max_por_mppt: '25/12.5', corrente_isc_max: 32 } })
  d = await Equipamento.collection.findOne({ _id: assim._id })
  ok(d.especificacoes.corrente_max_por_mppt === 25 && JSON.stringify(d.especificacoes.grupos_mppt.map((g) => g.corrente_max_mppt)) === '[25,12.5]',
    'save: "25/12.5" fica nos grupos (25 e 12,5) e o campo único vira 25')

  await Equipamento.updateOne({ _id: assim._id }, { $set: { 'especificacoes.corrente_max_por_mppt': '24/18' } })
  d = await Equipamento.collection.findOne({ _id: assim._id })
  ok(d.especificacoes.corrente_max_por_mppt === 24 && JSON.stringify(d.especificacoes.grupos_mppt.map((g) => g.corrente_max_mppt)) === '[24,18]',
    'updateOne: "24/18" vai para os grupos e o campo único vira número')

  // 3 MPPTs e só 2 correntes: os grupos não aproveitam; o texto não fica.
  await Equipamento.updateOne({ _id: eq._id }, { $set: { 'especificacoes.corrente_max_por_mppt': '24/18' } })
  d = await Equipamento.collection.findOne({ _id: eq._id })
  ok(!('corrente_max_por_mppt' in d.especificacoes), 'updateOne: corrente em texto que os grupos não usam é descartada')

  // Rota do operador: 400 com o campo.
  const ctrl = await import('../../controllers/equipamentosController.js')
  const resp = () => { const r = { code: 200, body: null }; r.status = (c) => { r.code = c; return r }; r.json = (b) => { r.body = b; return r }; return r }
  let res = resp()
  await ctrl.criarEquipamento({ body: { tipo: 'modulo', fabricante: 'Fab', modelo: 'M-600', especificacoes: { potencia_wp: '600 W' } } }, res)
  ok(res.code === 400 && res.body.codigo === 'NUMERO_INVALIDO' && res.body.campos[0] === 'potencia_wp', 'POST do operador: 400 NUMERO_INVALIDO com o campo')
  ok(await Equipamento.countDocuments({ modelo: 'M-600' }) === 0, 'POST recusado não grava nada')
  res = resp()
  await ctrl.atualizarEquipamento({ params: { id: String(eq._id) }, body: { especificacoes: { ...d.especificacoes, corrente_max_por_mppt: '25/12.5' } } }, res)
  ok(res.code === 400 && res.body.campos.includes('corrente_max_por_mppt'), 'PUT do operador: corrente "25/12.5" recusada (use os grupos)')
  res = resp()
  await ctrl.atualizarEquipamento({ params: { id: String(eq._id) }, body: { especificacoes: { ...d.especificacoes, frequencia_hz: '50/60', peso_kg: '28' } } }, res)
  d = await Equipamento.collection.findOne({ _id: eq._id })
  ok(res.code === 200 && d.especificacoes.frequencia_hz === '50/60' && d.especificacoes.peso_kg === 28, 'PUT do operador: "50/60" aceito como texto, "28" vira número')
} finally { await mongoose.disconnect(); await srv.stop() }

console.log(falhas ? `\n${falhas} falha(s)` : '\nOK')
process.exit(falhas ? 1 : 0)
