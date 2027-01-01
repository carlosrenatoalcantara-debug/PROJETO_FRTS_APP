/**
 * arvoreMpptSafira.check.js — 2027-01-01
 * Ficha lida com nº de MPPTs e strings soltos vira a árvore MPPT → strings,
 * na proposta nova, na de cadastro existente e nas que já estavam na fila.
 *   node backend/src/dominio/__checks__/arvoreMpptSafira.check.js
 */
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { propostaNova, montarProposta, comArvoreMppt } from '../safira/safira.js'

let falhas = 0
const ok = (c, m) => { console.log(`${c ? '✓' : '✗ FALHOU'} ${m}`); if (!c) falhas++ }
const ESP = { potencia_kw: 8, n_mppts: 2, tipo_topologia: 'STRING', entradas_por_mppt: [1, 2], corrente_max_por_mppt: 16, corrente_isc_max: 20, tensao_max_entrada: 550, corrente_ac_saida: 36.4, fases: 1, tensao_ac: '220' }
const nova = (esp, modelo = 'XX-8K-S') => propostaNova({ tipo: 'inversor', fabricante: 'Solis', modelo, especificacoes: esp })
const arvore = (p) => p.campos.find((c) => c.key === 'grupos_mppt')
const SOLTOS = ['n_mppts', 'entradas_por_mppt', 'strings_por_mppt', 'corrente_max_por_mppt', 'corrente_isc_max']

const a = nova(ESP)
ok(arvore(a)?.proposto.map((g) => g.strings_por_mppt).join('/') === '1/2' && !a.campos.some((c) => SOLTOS.includes(c.key)), 'MPPT 1 com 1 string e MPPT 2 com 2: árvore, sem campos soltos')
ok(arvore(a).proposto[0].corrente_max_mppt === null && arvore(a).proposto[1].corrente_max_mppt === 16, 'uma corrente só para MPPTs diferentes: o menor fica em branco, sem inventar')
const b = nova({ ...ESP, entradas_por_mppt: '1/1 2/2' })
ok(arvore(b)?.proposto[0].mppts === 2 && arvore(b).proposto[0].strings_por_mppt === null && b.alertas.some((x) => /strings "1\/1 2\/2", corrente "16"/.test(x)), 'strings ilegíveis: 2 MPPTs em branco e o aviso do que foi lido')
ok(!arvore(nova({ potencia_kw: 2, tipo_topologia: 'MICRO', entradas: 4, n_mppts: 4, corrente_ac_saida: 9 })), 'micro não tem árvore')
const eq = (esp) => ({ _id: new mongoose.Types.ObjectId(), tipo: 'inversor', fabricante: 'Solis', modelo: 'XX-8K-S', especificacoes: esp })
const comp = (esp, ficha = ESP) => montarProposta(eq(esp), { obrigatorios: [], complementares: [] }, { especificacoes: ficha, modelo_ficha: 'XX-8K-S' })
ok(arvore(comp({ potencia_kw: 8 }))?.situacao === 'novo', 'cadastro sem MPPTs: árvore nova')
const dif = arvore(comp({ ...ESP, entradas_por_mppt: [1, 1] }))
ok(dif?.situacao === 'diverge' && dif.atual[0].mppts === 2, 'cadastro com outra distribuição: mostra como diferença')
ok(!arvore(comp({ ...ESP, tensao_max_entrada: 600 })), 'MPPTs iguais: não cria diferença')
ok(!arvore(comp({ potencia_kw: 8, n_mppts: 2 }, { potencia_kw: 8, corrente_isc_max: 20 })), 'ficha que só completa um campo do cadastro: segue campo a campo')
ok(comArvoreMppt(a) === a, 'quem já tem a árvore não muda')

const srv = await MongoMemoryServer.create()
await mongoose.connect(srv.getUri())
const { SafiraProposta } = await import('../../models/Safira.js')
const { Equipamento } = await import('../../models/Equipamento.js')
const { listarPropostas, aprovarProposta } = await import('../../services/safiraService.js')
const tenta = async (f) => { try { await f(); return null } catch (e) { return e.codigo ?? e.message } }
// Como a fila antiga foi gravada: campos soltos.
const antiga = await SafiraProposta.create({ ...b, alertas: [], campos: SOLTOS.filter((k) => ESP[k]).concat('potencia_kw').map((k) => ({ key: k, label: k, atual: null, proposto: k === 'entradas_por_mppt' ? '1/1 2/2' : ESP[k], situacao: 'novo' })) })
const [vista] = await listarPropostas({ status: 'pendente' })
ok(arvore(vista) && !vista.campos.some((c) => SOLTOS.includes(c.key)), 'pendência antiga já aparece com a árvore')
const chaves = vista.campos.map((c) => c.key)
ok(await tenta(() => aprovarProposta(antiga._id, chaves, 'eu')) === 'SEM_CAMPOS' && await Equipamento.countDocuments() === 0, 'sem preencher as strings não aprova')
const certos = [{ mppts: 1, strings_por_mppt: 1, corrente_max_mppt: 16, isc_max_mppt: 20 }, { mppts: 1, strings_por_mppt: 2, corrente_max_mppt: 32, isc_max_mppt: 40 }]
await aprovarProposta(antiga._id, chaves, 'eu', { valores: { grupos_mppt: certos } })
const e = (await Equipamento.findOne().lean()).especificacoes
ok(e.grupos_mppt.length === 2 && e.n_mppts === 2 && String(e.entradas_por_mppt) === '1,2' && e.corrente_max_por_mppt === 32, `corrigido na árvore: cadastro certo (${JSON.stringify(e.entradas_por_mppt)})`)
// O que a pessoa digitou numa tela antiga: "1/1 2/2" não pode virar 4 MPPTs.
const t = await SafiraProposta.create({ ...nova(ESP, 'XX-9K-S') })
ok(await tenta(() => aprovarProposta(t._id, ['n_mppts', 'entradas_por_mppt', 'potencia_kw'], 'eu', { valores: { entradas_por_mppt: '1/1 2/2' } })) === 'SEM_CAMPOS', 'tela antiga com strings ilegíveis: recusa, não grava errado')
await aprovarProposta(t._id, ['n_mppts', 'entradas_por_mppt', 'potencia_kw'], 'eu', { valores: { entradas_por_mppt: '2/1' } })
ok(String((await Equipamento.findOne({ modelo: 'XX-9K-S' }).lean()).especificacoes.entradas_por_mppt) === '2,1', 'tela antiga com "2/1": grava a correção')
await mongoose.disconnect(); await srv.stop()
console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo')
process.exit(falhas ? 1 : 0)
