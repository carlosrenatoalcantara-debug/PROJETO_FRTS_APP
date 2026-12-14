/**
 * Rota da pasta do cliente (homologação): GET devolve o plano; PUT grava o caminho em
 * documentacao_externa.pasta_principal (servidor calcula; ano = início do projeto);
 * já gravado não muda; link antigo nunca é sobrescrito; sem CPF/nome não grava; outro tenant não vê.
 *   node backend/src/dominio/__checks__/pastaClienteRota.check.js
 */
import http from 'node:http'
import express from 'express'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import homologacaoRouter from '../../routes/homologacao.js'
import { ProjetoFV } from '../../models/ProjetoFV.js'
import { Cliente } from '../../models/Cliente.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

const mongo = await MongoMemoryServer.create()
await mongoose.connect(mongo.getUri())
const tenant = new mongoose.Types.ObjectId()
const outro = new mongoose.Types.ObjectId()
const id = () => new mongoose.Types.ObjectId()
const [a, semDoc, comLink, irma] = [id(), id(), id(), id()]
const [cliA, cliSem] = [id(), id()]
await Cliente.collection.insertMany([
  { _id: cliA, empresa_id: tenant, nome: 'Fulano de Tal', cpf_cnpj: '11144477735' },
  { _id: cliSem, empresa_id: tenant, nome: 'Sem Documento', cpf_cnpj: '' },
])
// Projeto iniciado em dez/2026: a pasta é de 2026 mesmo que a conta venha em 2027.
await ProjetoFV.collection.insertMany([
  { _id: a, nome: 'Casa da Praia', empresa_id: tenant, clienteId: String(cliA), createdAt: new Date('2026-12-20T12:00:00Z'), homologacao: { numero_protocolo: '2600000001', folha: { dados: { motivo: 'modificacao_contratual_conexao' } } } },
  { _id: semDoc, nome: 'Projeto X', empresa_id: tenant, clienteId: String(cliSem), createdAt: new Date('2026-03-01T12:00:00Z') },
  { _id: comLink, nome: 'Projeto Y', empresa_id: tenant, clienteId: String(cliA), createdAt: new Date('2025-06-01T12:00:00Z'), documentacao_externa: { pasta_principal: 'https://onedrive.exemplo.invalid/pasta' } },
  // Mesmo cliente, mesmo ano e MESMO nome de projeto que `a`: não pode dividir a pasta.
  { _id: irma, nome: 'Casa da Praia', empresa_id: tenant, clienteId: String(cliA), createdAt: new Date('2026-12-21T12:00:00Z') },
])

let authAtual = { id: 'u-1', nome: 'Alice', empresa_id: tenant }
const app = express()
app.use(express.json())
app.use((req, _r, n) => { req.auth = authAtual; n() })
app.use('/p/:projetoId/homologacao', homologacaoRouter)
const srv = http.createServer(app)
await new Promise((r) => srv.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${srv.address().port}/p`
const req = async (m, path, corpo) => { const r = await fetch(base + path, { method: m, headers: { 'Content-Type': 'application/json' }, body: corpo ? JSON.stringify(corpo) : undefined }); return { s: r.status, b: await r.json().catch(() => null) } }

let r = await req('GET', `/${a}/homologacao/pasta`)
ok(r.s === 200 && r.b.ok && r.b.caminho_projeto === '2026/Fulano de Tal - 11144477735/Casa da Praia', 'GET: ano do início do projeto (2026), nome - CPF, pasta do projeto')
ok(r.b.caminho_solicitacao === '2026/Fulano de Tal - 11144477735/Casa da Praia/Cosern/Homologação (2600000001)' && r.b.gravado === null, 'GET: com protocolo monta a solicitação; nada gravado ainda')

r = await req('PUT', `/${a}/homologacao/pasta`)
ok(r.s === 200 && r.b.gravado === '2026/Fulano de Tal - 11144477735/Casa da Praia' && r.b.ja_gravado === false, 'PUT grava o caminho da pasta do projeto (sem a solicitação)')
const dep = await ProjetoFV.collection.findOne({ _id: a })
ok(dep.documentacao_externa.pasta_principal === '2026/Fulano de Tal - 11144477735/Casa da Praia', 'persistido em documentacao_externa.pasta_principal')
r = await req('PUT', `/${a}/homologacao/pasta`)
ok(r.s === 200 && r.b.ja_gravado === true, 'segundo PUT não muda nada')
ok((await req('GET', `/${a}/homologacao/pasta`)).b.gravado === '2026/Fulano de Tal - 11144477735/Casa da Praia', 'GET devolve o caminho gravado')

r = await req('PUT', `/${irma}/homologacao/pasta`)
ok(r.s === 200 && r.b.gravado.startsWith('2026/Fulano de Tal - 11144477735/Casa da Praia (') && r.b.gravado !== '2026/Fulano de Tal - 11144477735/Casa da Praia', 'mesmo cliente, ano e nome de projeto: o segundo ganha sufixo e não divide a pasta')

r = await req('PUT', `/${semDoc}/homologacao/pasta`)
ok(r.s === 400 && r.b.codigo === 'PASTA_DADOS_FALTANDO' && r.b.faltando.includes('cpf_cnpj'), 'sem CPF/CNPJ: 400 e diz o que falta')
ok((await ProjetoFV.collection.findOne({ _id: semDoc })).documentacao_externa?.pasta_principal == null, 'sem CPF/CNPJ: nada gravado')

r = await req('PUT', `/${comLink}/homologacao/pasta`)
ok(r.s === 409 && r.b.codigo === 'PASTA_PRINCIPAL_TEM_LINK', 'link antigo na pasta principal: 409')
ok((await ProjetoFV.collection.findOne({ _id: comLink })).documentacao_externa.pasta_principal.startsWith('https://'), 'link antigo preservado')
r = await req('GET', `/${comLink}/homologacao/pasta`)
ok(r.b.gravado === null && r.b.link_existente === true, 'GET sinaliza link existente e não o trata como caminho')

// Envio de documentos por e-mail (sem ZeptoMail configurado no teste: não pode fingir que enviou).
const pdf = Buffer.from('%PDF-1.4 teste').toString('base64')
r = await req('POST', `/${a}/homologacao/documentos/enviar`, { para: 'ruim', arquivos: [] })
ok(r.s === 400 && r.b.codigo === 'ENVIO_INVALIDO', 'envio inválido: 400')
r = await req('POST', `/${a}/homologacao/documentos/enviar`, { para: 'cliente@teste.invalid', arquivos: [{ nome: 'Contrato 1.pdf', base64: pdf }] })
ok(r.s === 502 && r.b.codigo === 'EMAIL_NAO_ENVIADO', 'canal de e-mail não configurado: 502, nunca diz que enviou')
r = await req('GET', `/${a}/homologacao/pasta`)
ok(r.b.contato && r.b.contato.nome === 'Fulano de Tal', 'GET /pasta traz o contato do cliente para a tela de envio')

authAtual = { id: 'u-2', nome: 'Intruso', empresa_id: outro }
ok((await req('GET', `/${a}/homologacao/pasta`)).s === 404 && (await req('PUT', `/${a}/homologacao/pasta`)).s === 404, 'outro tenant: projeto não existe')
ok((await req('POST', `/${a}/homologacao/documentos/enviar`, { para: 'cliente@teste.invalid', arquivos: [{ nome: 'a.pdf', base64: pdf }] })).s === 404, 'outro tenant: não envia')

srv.close()
await mongoose.disconnect()
await mongo.stop()
console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTodas as verificações passaram.')
process.exit(falhas ? 1 : 0)
