/**
 * certificadosEquipamento.check.js — 2026-12-26
 *
 *   1. regra: monofásico exige INMETRO; trifásico aceita IEC; módulo exige INMETRO;
 *   2. a leitura entende o que as fichas trazem (textos reais do catálogo);
 *   3. gravar, listar e retirar certificado, com PDF na fila e em família;
 *   4. salvar o cadastro com dados antigos não apaga certificado.
 *
 *   node backend/src/controllers/__checks__/certificadosEquipamento.check.js
 */
import http from 'node:http'
import express from 'express'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { avaliarCertificacao, lerCertificacoes, normasNoTexto, temFichaTecnica } from '../../dominio/catalogo/certificacao.js'
import { planoUnificacao } from '../../dominio/safira/integridade.js'
import { CertificadoPdfPendente } from '../../models/CertificadoPdfPendente.js'
import { FichaPdfPendente } from '../../models/FichaPdfPendente.js'
import { Equipamento } from '../../models/Equipamento.js'
import rotas from '../../routes/equipamentos.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const secao = (t) => console.log(`\n── ${t}`)

secao('1 · regra por fase')
const inv = (fases, certificacoes, potencia_kw = 10, extra = {}) => ({ tipo: 'inversor', especificacoes: { fases, certificacoes, potencia_kw }, ...extra })
const sit = (e) => avaliarCertificacao(e).situacao
ok(sit(inv(1, 'IEC 62109, IEC 62116')) === 'falta', 'monofásico só com IEC: falta INMETRO')
ok(sit(inv(1, '014713/2024')) === 'ok', 'monofásico com registro INMETRO: ok')
ok(sit(inv(3, 'IEC 62116')) === 'confirmar', 'trifásico até 75 kW com IEC: aceito, com lembrete')
ok(sit(inv(3, 'IEC 62116', 100)) === 'ok', 'trifásico acima de 75 kW com IEC: ok')
ok(sit(inv('3', 'IEC 62116', '75')) === 'confirmar', 'números em texto são entendidos')
ok(sit(inv(3, 'IEC 62116', null)) === 'confirmar', 'sem potência não afirma que passa de 75 kW')
ok(sit(inv(3, '')) === 'falta', 'trifásico sem nada: falta')
ok(avaliarCertificacao(inv(null, 'IEC 62116')).motivo.includes('número de fases'), 'sem fases: pede o dado, não presume')
ok(sit({ tipo: 'modulo', especificacoes: { certificacoes: 'IEC 61215,IEC 61730' } }) === 'falta', 'módulo só com IEC: falta INMETRO')
ok(sit({ tipo: 'bateria' }) === 'nao_se_aplica', 'outros tipos não são cobrados')
const venc = inv(1, '', 5, { certificados: [{ tipo: 'inmetro', numero: '000001/2020', validade: new Date('2021-01-01') }] })
ok(sit(venc) === 'falta' && avaliarCertificacao(venc).motivo.includes('vencido'), 'certificado vencido não vale, e o motivo diz')

secao('2 · leitura das fichas')
ok(normasNoTexto('IEC6 1000-6/3,IEC 62109-1/2, IEC 61727, IEC 62116').join() === 'IEC 61000,IEC 62109,IEC 61727,IEC 62116', 'texto com espaço no meio do número')
ok(normasNoTexto('IEC62109-1&2').join() === 'IEC 62109' && normasNoTexto(['ABNT NBR 16149']).join() === 'NBR 16149', 'colado, lista e NBR')
ok(normasNoTexto('tel 62109').length === 0 && lerCertificacoes(inv(1, 'IEC 61215/2016')).inmetro === null, 'número solto ou norma com ano não vira certificação')
ok(!temFichaTecnica({ tipo: 'modulo' }) && temFichaTecnica({ ficha_pdf: { caminho: 'a' } }) && temFichaTecnica({ datasheet_url: 'https://x.com/a.pdf' })
  && temFichaTecnica({ ficha_fabricante: { formato: 'v1' } }) && temFichaTecnica({ datasheet_original: { hash: 'h' } }), 'ficha reconhecida nos lugares de hoje')

const mongod = await MongoMemoryServer.create()
await mongoose.connect(mongod.getUri())
const base = { fabricante: 'Marca A', especificacoes: { fases: 1, potencia_kw: 5 } }
const [a, b, c, outra] = await Equipamento.create([
  { ...base, tipo: 'inversor', modelo: 'A-5' }, { ...base, tipo: 'inversor', modelo: 'A-6' }, { ...base, tipo: 'inversor', modelo: 'A-8' },
  { ...base, tipo: 'inversor', modelo: 'B-5', fabricante: 'Marca B' },
])
const app = express(); app.use(express.json())
app.use((req, _r, n) => { req.auth = { email: 'check@fv' }; n() })
app.use('/api/equipamentos', rotas)
const srv = http.createServer(app); await new Promise((r) => srv.listen(0, '127.0.0.1', r))
const url = (id, x = '') => `http://127.0.0.1:${srv.address().port}/api/equipamentos/${id}${x}`
const pedir = async (u, o) => { const r = await fetch(u, o); return { st: r.status, d: await r.json() } }
const enviar = (id, campos, pdf) => {
  const f = new FormData(); for (const [k, v] of Object.entries(campos)) f.append(k, v)
  if (pdf) f.append('pdf', new Blob([pdf]), 'certificado.pdf')
  return pedir(url(id, '/certificados'), { method: 'POST', body: f })
}

secao('3 · gravar e retirar')
let r = await enviar(a._id, { tipo: 'inmetro', numero: '014713/2024', outros_ids: JSON.stringify([b._id]) }, '%PDF-1.7 um')
ok(r.st === 201 && r.d.gravados === 2, 'certificado de família entra em 2 modelos')
const docs = await Equipamento.find({ _id: { $in: [a._id, b._id] } }).lean()
ok(new Set(docs.map((d) => String(d.certificados[0]._id))).size === 2, 'cada cadastro tem o seu id de certificado')
ok(docs.every((d) => sit(d) === 'ok'), 'e os dois passam a atender a regra')
ok(await CertificadoPdfPendente.countDocuments() === 1 && await FichaPdfPendente.countDocuments() === 0, 'um PDF só na fila própria; a fila das fichas não é tocada')
r = await enviar(a._id, { tipo: 'inmetro', numero: '014713/2024', outros_ids: JSON.stringify([c._id]) })
ok(r.st === 201 && r.d.gravados === 1 && r.d.ja_tinham === 1, 'repetir não duplica em quem já tem')
ok((await enviar(a._id, { tipo: 'inmetro', numero: '014713/2024' })).st === 409, 'repetido em todos: avisa')
ok((await enviar(a._id, { tipo: 'inmetro', numero: '1', outros_ids: JSON.stringify([outra._id]) })).d.codigo === 'MODELO_DE_OUTRA_MARCA', 'não vai para outra marca')
ok((await enviar(a._id, { tipo: 'iec', norma: '62116', url: 'https://exemplo.com/c.pdf' })).st === 201, 'IEC com link')
for (const [campos, pdf, cod] of [
  [{ tipo: 'iec', norma: 'IEC 62109' }, null, 'SEM_DOCUMENTO'], [{ tipo: 'iec', norma: 'abc', url: 'https://x.com' }, null, 'SEM_NORMA'],
  [{ tipo: 'inmetro' }, null, 'SEM_NUMERO'], [{ tipo: 'x' }, null, 'TIPO_INVALIDO'], [{ tipo: 'inmetro', numero: '2' }, '<html>', 'NAO_PDF'],
  [{ tipo: 'inmetro', numero: '2', url: 'javascript:alert(1)' }, null, 'URL_INVALIDA'], [{ tipo: 'inmetro', numero: '2', url: 'http://192.168.0.1/a.pdf' }, null, 'URL_INVALIDA'],
  [{ tipo: 'inmetro', numero: '2', url: 'http://localhost/a.pdf' }, null, 'URL_INVALIDA'], [{ tipo: 'inmetro', numero: '2', validade: 'xx' }, null, 'VALIDADE_INVALIDA'],
]) { const x = await enviar(a._id, campos, pdf); ok(x.st === 400 && x.d.codigo === cod, `recusa ${cod}`) }
ok((await enviar(new mongoose.Types.ObjectId(), { tipo: 'inmetro', numero: '2' })).st === 404, 'equipamento inexistente: 404')

secao('4 · salvar o cadastro e retirar')
await pedir(url(a._id), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fabricante: 'Marca A', modelo: 'A-5', especificacoes: { fases: 1, potencia_kw: 5, certificacoes: 'IEC 62109' }, certificados: [] }) })
let l = (await pedir(url(a._id, '/certificados'))).d
ok(l.certificados.length === 2 && l.declarado_na_ficha.iec.join() === 'IEC 62109', 'Salvar com tela antiga mantém os 2 certificados; a declaração da ficha aparece à parte')
await pedir(url(a._id, `/certificados/${l.certificados[0]._id}`), { method: 'DELETE' })
ok(await CertificadoPdfPendente.countDocuments() === 1, 'retirar de um modelo mantém o PDF que o outro usa')
const lb = (await pedir(url(b._id, '/certificados'))).d
await pedir(url(b._id, `/certificados/${lb.certificados[0]._id}`), { method: 'DELETE' })
ok(await CertificadoPdfPendente.countDocuments() === 0, 'sem ninguém usando, sai da fila')
l = (await pedir(url(a._id, '/certificados'))).d
ok(l.certificados.length === 1 && l.certificados[0].norma === 'IEC 62116', 'o outro certificado continua')
const u = planoUnificacao({ _id: '1', certificados: [{ tipo: 'inmetro', numero: 'x' }] }, { _id: '2', certificados: [{ tipo: 'inmetro', numero: 'x' }, { tipo: 'iec', norma: 'IEC 62116' }] })
ok(u.raiz.certificados.length === 2, 'unificar cadastros soma os certificados sem repetir')

srv.close(); await mongoose.disconnect(); await mongod.stop()
console.log(falhas ? `\n✗ ${falhas} falha(s)` : '\n✓ tudo certo')
process.exit(falhas ? 1 : 0)
