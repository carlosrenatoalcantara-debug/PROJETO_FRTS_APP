/**
 * safiraOrfaos.check.js — 2026-12-22
 *
 * Placa de projeto apontando para cadastro que sumiu: a Safira sugere o
 * cadastro do catálogo e religa só o id, com registro. Dados fictícios.
 *
 *   node backend/src/dominio/__checks__/safiraOrfaos.check.js
 */
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { sugestaoParaOrfao, sugestaoParaInversorOrfao, chaveDoInversor } from '../safira/orfaos.js'
import { Equipamento } from '../../models/Equipamento.js'
import { ProjetoFV } from '../../models/ProjetoFV.js'
import { listarOrfaos, religar } from '../../services/safiraUnificar.js'

let falhas = 0
const ok = (c, m) => { if (c) console.log('  ok  ', m); else { falhas++; console.log('  FALHA', m) } }
const mod = (_id, fabricante, modelo, w) => ({ _id, fabricante, modelo, especificacoes: { potencia_wp: w } })

console.log('sugestaoParaOrfao (puro)')
const cat = [mod('a', 'Canadian Solar', 'CS3W-455MS', 455), mod('b', 'Trina Solar', 'TSM-DE18-550W', 550), mod('c', 'Trina Solar', 'TSM-DE18-545W', 545),
  mod('d', 'Sirius', 'SIRIUS-HD144P-545', 545), mod('e', 'Sirius Energias Renováveis', 'SIRIUS-HD144P-545', 545), mod('f', 'Jinko', 'JKM460M-60HL4-V', 460)]
let s = sugestaoParaOrfao({ marca: 'JINKO', modelo: 'JKM460M-60HL4-V' }, cat)
ok(s.nivel === 'mesmo_modelo' && s.equipamento._id === 'f', 'mesmo código → mesmo_modelo')
s = sugestaoParaOrfao({ marca: 'CANADIAN SOLAR HIKU CS3W-455MS', modelo: 'HIKU CS3W-455MS (35MM)', potencia_w: 3 }, cat)
ok(s.equipamento?._id === 'a', 'nome comercial e "(35MM)" fora; potência 3 (lixo) ignorada')
s = sugestaoParaOrfao({ marca: 'Trina Solar', modelo: 'TALLMAX TSM-DE18', potencia_w: 550 }, cat)
ok(s.nivel === 'provavel' && s.equipamento._id === 'b', 'TALLMAX TSM-DE18 550 W → TSM-DE18-550W (provável)')
s = sugestaoParaOrfao({ marca: 'Trina Solar', modelo: 'TALLMAX TSM-DE18' }, cat)
ok(s.equipamento === null, 'sem potência, família com várias potências → nenhum')
s = sugestaoParaOrfao({ marca: 'SIRIUS', modelo: 'SIRIUS-HD144P-545' }, cat)
ok(s.equipamento === null && s.candidatos === 2, 'dois cadastros iguais no catálogo → operador escolhe')
s = sugestaoParaOrfao({ marca: 'JINKO', modelo: 'JKM460M-60HL4-V', potencia_w: 470 }, cat)
ok(s.equipamento === null, 'potência diferente → nenhum')

console.log('sugestaoParaInversorOrfao (puro)')
const ci = [{ _id: 'd8', modelo: 'SUN-8K-G03' }, { _id: 'd8g', modelo: 'SUN-8K-G' }, { _id: 'k1', modelo: 'SPI20K-B X2' }, { _id: 'r1', modelo: 'ABC-100K' }, { _id: 'r2', modelo: 'ABC100K' }]
ok(chaveDoInversor('SUN 8K-g03') === chaveDoInversor('SUN-8K-G03'), 'chave ignora espaço, hífen e caixa')
ok(sugestaoParaInversorOrfao({ modelo: 'sun 8k g03' }, ci).equipamento?._id === 'd8', 'mesmo código com grafia diferente casa')
ok(sugestaoParaInversorOrfao({ modelo: 'SUN-8K-G03' }, ci).nivel === 'mesmo_modelo', 'idêntico = mesmo_modelo')
ok(sugestaoParaInversorOrfao({ modelo: 'SUN-8K-G' }, ci).equipamento?._id === 'd8g', 'G e G03 não se confundem (família muda por letra)')
ok(sugestaoParaInversorOrfao({ modelo: 'SUN-8K-G @220' }, ci).nivel === 'provavel', 'sufixo @220 casa, mas pede conferência')
ok(sugestaoParaInversorOrfao({ modelo: 'TECH SPI20K-B X2' }, ci).equipamento?._id === 'k1', '"TECH" não conta')
ok(sugestaoParaInversorOrfao({ modelo: 'SUN-10K-G' }, ci).equipamento === null, 'parecido não serve')
ok(sugestaoParaInversorOrfao({ modelo: 'abc 100k' }, ci).candidatos === 2, 'dois iguais no catálogo: nenhum (unificar antes)')

{
  const { projetoHistorico: h } = await import('../safira/projetoHistorico.js')
  const o = { origem: { tipo: 'import_solarmarket' } }
  ok(h(o) && h({ ...o, status: 'proposta' }) && h({ ...o, status: 'perdido', homologacao: { status: 'rascunho', status_homologacao: 'nao_iniciado' } }), 'SolarMarket sem venda marcada: histórico')
  ok(![{ status: 'aprovado' }, { status: 'concluido' }, { homologacao: { status: 'enviado' } }, { homologacao: { status_homologacao: 'em_preparacao' } }, { conexao: { conectada_em: new Date() } },
    { governanca: { comercial: { workflow_status: 'ASSINADO' } } }, { governanca: { comercial: { workflow_status: 'EM_ANALISE', cenarios_governanca: { a: { workflow_status: 'APROVADO' } } } } }].some((x) => h({ ...o, ...x })), 'aprovado, homologação, rede ou assinatura: projeto de verdade')
  ok(!h({ status: 'rascunho' }) && !h({ origem: { tipo: 'manual' } }) && !h(null), 'projeto criado no app nunca é histórico')
}
console.log('listarOrfaos / religar (Mongo em memória)')
const srv = await MongoMemoryServer.create()
await mongoose.connect(srv.getUri())
try {
  const [j] = await Equipamento.collection.insertMany([{ tipo: 'modulo', fabricante: 'Jinko', modelo: 'JKM460M-60HL4-V', especificacoes: { potencia_wp: 460 }, ativo: true }]).then((r) => Object.values(r.insertedIds))
  const sumiu = new mongoose.Types.ObjectId()
  const p1 = new mongoose.Types.ObjectId(); const p2 = new mongoose.Types.ObjectId()
  await ProjetoFV.collection.insertMany([
    { _id: p1, nome: 'Projeto A', equipamentos: { paineis: [{ equipamento_id: sumiu, marca: 'JINKO', modelo: 'JKM460M-60HL4-V', quantidade: 10 }] } },
    { _id: p2, nome: 'Projeto B', arranjos: [{ paineis: [{ equipamento_id: String(sumiu), id: String(sumiu), modelo: 'JKM460M-60HL4-V', quantidade: 4 }] }] },
  ])
  const l = await listarOrfaos()
  ok(l.length === 1 && l[0].projetos === 2 && l[0].sugestao?._id === String(j), 'lista agrupa por id sumido e sugere o Jinko')
  let r = await religar({ deId: String(sumiu), paraId: String(j) })
  ok(r.simulado && r.referencias.ProjetoFV === 2, 'simulação conta 2 projetos e não grava')
  ok((await ProjetoFV.collection.findOne({ _id: p1 })).equipamentos.paineis[0].equipamento_id.equals(sumiu), 'simulação não mexeu')
  let erro = null; try { await religar({ deId: String(j), paraId: String(j), simular: false }) } catch (e) { erro = e.codigo ?? e.code ?? e.message }
  ok(/NAO_E_ORFAO/.test(String(erro)), 'id que existe no catálogo é recusado (caminho é Unificar)')
  r = await religar({ deId: String(sumiu), paraId: String(j), simular: false, por: 'teste' })
  const a = await ProjetoFV.collection.findOne({ _id: p1 }); const b = await ProjetoFV.collection.findOne({ _id: p2 })
  ok(r.trocados === 2, 'religou 2 projetos')
  ok(a.equipamentos.paineis[0].equipamento_id.equals(j) && a.equipamentos.paineis[0].quantidade === 10, 'ObjectId trocado, quantidade intacta')
  ok(b.arranjos[0].paineis[0].equipamento_id === String(j) && b.arranjos[0].paineis[0].id === String(j), 'texto continua texto')
  ok((await mongoose.connection.collection('safira_religacoes').countDocuments({ de_id: String(sumiu), feita_por: 'teste' })) === 1, 'registro da religação gravado')
  ok((await listarOrfaos()).length === 0, 'nada mais órfão')
  // Arquivo do SolarMarket × projeto de verdade (2027-01-01)
  const velho = new mongoose.Types.ObjectId()
  const sm = (nome, extra = {}) => ({ nome, origem: { tipo: 'import_solarmarket' }, equipamentos: { paineis: [{ equipamento_id: velho, marca: 'XX', modelo: 'XX-500-AB', quantidade: 1 }] }, ...extra })
  await ProjetoFV.collection.insertMany([sm('S1'), sm('S2')])
  ok((await listarOrfaos())[0].historico === true, 'só orçamento do SolarMarket usa: histórico')
  await ProjetoFV.collection.updateOne({ nome: 'S2' }, { $set: { status: 'aprovado' } })
  const mis = (await listarOrfaos())[0]
  ok(mis.historico === false && mis.projetos === 2, 'um dos projetos aprovado no app: volta a ser pendência')
  await ProjetoFV.collection.deleteMany({ nome: /^S/ })
  // Inversor: equipamentos.inversor (SolarMarket, objeto) e micros do arranjo.
  const [d8] = await Equipamento.collection.insertMany([{ tipo: 'inversor', fabricante: 'Deye', modelo: 'SUN-8K-G03', especificacoes: { potencia_kw: 8 }, ativo: true }]).then((x) => Object.values(x.insertedIds))
  const sumiuInv = new mongoose.Types.ObjectId(); const sumiuMicro = new mongoose.Types.ObjectId()
  const p3 = new mongoose.Types.ObjectId()
  await ProjetoFV.collection.insertMany([
    { _id: p3, nome: 'Projeto C', equipamentos: { inversor: { equipamento_id: sumiuInv, fabricante: 'Deye', modelo: 'SUN-8K-G03', quantidade: 1 } } },
    { nome: 'Projeto D', arranjos: [{ configuracao_eletrica: { micros: [{ equipamento_id: String(sumiuMicro), modelo: 'MICRO-QQ', quantidade: 3 }] } }] },
  ])
  const li = await listarOrfaos({ tipo: 'inversor' })
  ok(li.length === 2, 'inversor do SolarMarket e micro do arranjo entram na lista de inversores')
  ok(li.find((o) => o.id === String(sumiuInv))?.sugestao?._id === String(d8), 'sugere o Deye do catálogo')
  ok(li.find((o) => o.id === String(sumiuMicro))?.sugestao === null, 'micro sem cadastro fica sem sugestão')
  ok((await listarOrfaos()).length === 0, 'a lista de placas não mistura inversor')
  r = await religar({ deId: String(sumiuInv), paraId: String(d8), simular: false, por: 'teste' })
  const c = await ProjetoFV.collection.findOne({ _id: p3 })
  ok(r.trocados === 1 && c.equipamentos.inversor.equipamento_id.equals(d8) && c.equipamentos.inversor.quantidade === 1, 'religar troca o inversor do SolarMarket e mantém a quantidade')
} finally { await mongoose.disconnect(); await srv.stop() }
console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo ok'); process.exit(falhas ? 1 : 0)
