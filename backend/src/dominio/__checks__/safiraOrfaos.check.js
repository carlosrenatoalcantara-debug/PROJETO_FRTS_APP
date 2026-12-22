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
import { sugestaoParaOrfao } from '../safira/orfaos.js'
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
} finally { await mongoose.disconnect(); await srv.stop() }
console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo ok'); process.exit(falhas ? 1 : 0)
