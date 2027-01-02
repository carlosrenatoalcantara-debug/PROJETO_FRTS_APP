/**
 * leituraEnxuta.check.js — 2026-12-26 (auditoria, etapa 2)
 *
 * Comprova que ler menos não muda o que a tela recebe:
 *   1. `GET /api/projetos-fv?resumo=1` traz só os campos da lista e, do
 *      cliente, só o nome (nada de CPF/CNPJ, e-mail, endereço);
 *   2. `GET /opcoes-lote` devolve, por grupo, EXATAMENTE o que `/:id/opcoes`
 *      devolve; grupo de outra organização não aparece;
 *   3. `GET /api/empresa?leve=1` troca arquivos pesados por um marcador, o PUT
 *      nunca grava o marcador por cima do arquivo e `/uploads` traz o real.
 *
 *   node backend/src/controllers/__checks__/leituraEnxuta.check.js
 */
import http from 'node:http'
import express from 'express'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'

import { ProjetoFV } from '../../models/ProjetoFV.js'
import { Cliente } from '../../models/Cliente.js'
import { Cotacao } from '../../models/Cotacao.js'
import { Orcamento } from '../../models/Orcamento.js'
import { Baseline } from '../../models/Baseline.js'
import { listarProjetosFV, listarOpcoesFV, listarOpcoesLoteFV } from '../projetosFVController.js'
import rotasEmpresa, { ARQUIVO_OMITIDO } from '../../routes/empresa.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const secao = (t) => console.log(`\n── ${t}`)

function fakeRes() {
  return {
    statusCode: 200, body: null,
    status(c) { this.statusCode = c; return this },
    json(b) { this.body = b; return this },
  }
}
async function chamar(handler, { empresa_id, params = {}, query = {} }) {
  const res = fakeRes()
  await handler({ auth: { empresa_id, email: 'check@fv' }, params, query, body: {}, headers: {}, socket: {} }, res)
  return res
}

const mongod = await MongoMemoryServer.create()
await mongoose.connect(mongod.getUri())
await Promise.all([Cotacao.init(), Orcamento.init(), Baseline.init()])

const empresa_id = new mongoose.Types.ObjectId()
const outra = new mongoose.Types.ObjectId()
const cliente = await Cliente.create({
  nome: 'Cliente Teste', email: 'teste@exemplo.invalid', cpf_cnpj: '000.000.000-00',
  endereco: 'Rua Fictícia, 1', empresa_id,
})
const g1 = new mongoose.Types.ObjectId()
const g2 = new mongoose.Types.ObjectId()
const gOutra = new mongoose.Types.ObjectId()
const opc = (grupo, n, extra = {}) => ({
  nome: `Opção ${n}`, clienteId: cliente._id, empresa_id, tipo_projeto: 'opcao',
  proposta_grupo_id: grupo, opcao_numero: n, opcao_rotulo: `Opção 0${n}`,
  dimensionamento: { potencia_kwp: 5 + n }, ...extra,
})
await ProjetoFV.create([
  opc(g1, 1), opc(g1, 2, { proposta_aceite: { aceita: true } }), opc(g2, 1), opc(g2, 2),
  { nome: 'Avulso', clienteId: cliente._id, empresa_id, fatura_extracao: { texto: 'x'.repeat(5000) } },
  { ...opc(gOutra, 1), empresa_id: outra }, { ...opc(gOutra, 2), empresa_id: outra },
])

// ═══ 1. Lista resumida ═══════════════════════════════════════════════════════
secao('1 · lista resumida')
const cheia = (await chamar(listarProjetosFV, { empresa_id })).body
const resumo = (await chamar(listarProjetosFV, { empresa_id, query: { resumo: '1' } })).body
ok(resumo.length === cheia.length && resumo.length === 5, `mesmos projetos (${resumo.length}), sem os da outra organização`)
ok(resumo.every((p) => p.clienteId && Object.keys(p.clienteId).sort().join() === '_id,nome'),
  'do cliente vem só _id e nome')
ok(!JSON.stringify(resumo).includes('000.000.000-00') && !JSON.stringify(resumo).includes('Fictícia'),
  'nada de CPF/CNPJ nem endereço na lista')
ok(!resumo.some((p) => 'fatura_extracao' in p), 'sem a fatura lida e outros blocos pesados')
const campos = ['_id', 'nome', 'status', 'status_display', 'proposta_grupo_id', 'opcao_numero', 'opcao_rotulo']
const g1Resumo = resumo.find((p) => String(p.proposta_grupo_id) === String(g1) && p.opcao_numero === 2)
ok(campos.every((k) => k in g1Resumo) && g1Resumo.proposta_aceite?.aceita === true
  && g1Resumo.dimensionamento?.potencia_kwp === 7, 'campos da lista presentes (grupo, opção, aceite, kWp, situação)')
ok(JSON.stringify(resumo).length < JSON.stringify(cheia).length / 2, 'resposta bem menor que a completa')

// ═══ 2. Opções em lote ═══════════════════════════════════════════════════════
secao('2 · opções em lote = uma chamada por proposta')
const umG1 = (await chamar(listarOpcoesFV, { empresa_id, params: { id: String(g1Resumo._id) } })).body
const idG2 = resumo.find((p) => String(p.proposta_grupo_id) === String(g2))._id
const umG2 = (await chamar(listarOpcoesFV, { empresa_id, params: { id: String(idG2) } })).body
const lote = (await chamar(listarOpcoesLoteFV, {
  empresa_id, query: { grupos: [g1, g2, gOutra, 'lixo'].map(String).join(',') },
})).body
ok(JSON.stringify(lote.grupos[String(g1)]) === JSON.stringify(umG1), 'grupo 1 idêntico a /:id/opcoes')
ok(JSON.stringify(lote.grupos[String(g2)]) === JSON.stringify(umG2), 'grupo 2 idêntico a /:id/opcoes')
ok(umG1.aceita?.opcao_numero === 2 && umG1.opcoes.length === 2, 'aceita e número de opções corretos')
ok(!(String(gOutra) in lote.grupos), 'grupo de outra organização não aparece')
ok(Object.keys(lote.grupos).length === 2, 'id inválido é ignorado')
const muitos = Array.from({ length: 101 }, () => String(new mongoose.Types.ObjectId())).join(',')
ok((await chamar(listarOpcoesLoteFV, { empresa_id, query: { grupos: muitos } })).statusCode === 400,
  'mais de 100 grupos: 400')
ok(Object.keys((await chamar(listarOpcoesLoteFV, { empresa_id, query: {} })).body.grupos).length === 0,
  'sem grupos: resposta vazia')

// ═══ 3. Empresa leve ═════════════════════════════════════════════════════════
secao('3 · empresa: arquivos fora da leitura comum')
const app = express()
app.use(express.json({ limit: '5mb' }))
// Quem vê Configurações (a permissão vem do guard EMPRESA em produção).
app.use('/api/empresa', (req, _res, next) => { req.permissoes = { configuracoes: 'editar' }; next() }, rotasEmpresa)
const servidor = http.createServer(app)
await new Promise((r) => servidor.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${servidor.address().port}/api/empresa`
const put = (corpo) => fetch(base, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) })
const assinatura = 'data:image/png;base64,' + 'A'.repeat(50000)
await put({ uploads: { assinatura, art_padrao: 'curto' }, branding: { corPrimaria: '#48887b' }, permitir_limpar: true })

const leve = (await (await fetch(`${base}?leve=1`)).json()).config
ok(leve.uploads.assinatura === ARQUIVO_OMITIDO, 'leitura leve: assinatura vira marcador')
ok(leve.uploads.art_padrao === 'curto' && leve.branding.corPrimaria === '#48887b', 'campos pequenos seguem iguais')
ok(JSON.stringify(leve).length < 5000, 'leitura leve fica pequena')
const completa = (await (await fetch(base)).json()).config
ok(completa.uploads.assinatura === assinatura, 'sem ?leve a leitura segue completa (compatível)')

// O navegador com a leitura leve regrava o grupo de arquivos inteiro.
await put({ uploads: { ...leve.uploads, art_padrao: 'novo' }, permitir_limpar: true })
const depois = (await (await fetch(`${base}/uploads`)).json()).uploads
ok(depois.assinatura === assinatura, 'PUT com o marcador NÃO apaga a assinatura real')
ok(depois.art_padrao === 'novo', 'o que mudou de verdade é gravado')

servidor.close()
await mongoose.disconnect()
await mongod.stop()
console.log(falhas ? `\n✗ ${falhas} falha(s)` : '\n✓ tudo certo')
process.exit(falhas ? 1 : 0)
