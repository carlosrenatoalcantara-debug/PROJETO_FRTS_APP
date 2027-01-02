/**
 * empresaNaoApaga.check.js — 2026-12-01
 *
 * Incidente: um navegador sem os dados do banco regravou a empresa com campos
 * vazios (centenas de PUT do seletor de cor). Garantias:
 *   1. vazio não apaga campo preenchido (empresa, RT, marca, arquivos);
 *   2. com `permitir_limpar` (salvar o formulário) apaga, se for o caso;
 *   3. lista de contas vazia não apaga contas existentes sem `permitir_limpar`;
 *   4. a versão anterior vai para o histórico (máx. 30) e não sai no GET;
 *   5. outros grupos (padrões FV) seguem aceitando `null` para limpar.
 *
 *   node backend/src/dominio/__checks__/empresaNaoApaga.check.js
 */
import http from 'node:http'
import express from 'express'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import rotasEmpresa from '../../routes/empresa.js'
import { EmpresaConfig } from '../../models/EmpresaConfig.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

const mongo = await MongoMemoryServer.create()
await mongoose.connect(mongo.getUri())
const app = express()
app.use(express.json())
// Quem vê Configurações (a permissão vem do guard EMPRESA em produção).
app.use('/api/empresa', (req, _res, next) => { req.permissoes = { configuracoes: 'editar' }; next() }, rotasEmpresa)
const servidor = http.createServer(app)
await new Promise((r) => servidor.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${servidor.address().port}/api/empresa`
const put = async (corpo) => (await fetch(base, {
  method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo),
})).json()
const get = async () => (await (await fetch(base)).json()).config

await put({
  empresa_config: { razaoSocial: 'Forte Solar Ltda', cnpj: '00.000.000/0001-00', cidade: 'Natal' },
  responsavel_tecnico: { nome: 'Fulano' },
  dados_bancarios: [{ banco: 'X', conta: '1' }],
  permitir_limpar: true,
})

// O que o navegador "vazio" mandava: tudo em branco, contas [].
const r1 = await put({
  empresa_config: { razaoSocial: '', cnpj: '', cidade: '', nomeFantasia: 'Forte Solar' },
  responsavel_tecnico: { nome: '' },
  branding: { corPrimaria: '#ff0000' },
  dados_bancarios: [],
})
let c = await get()
ok(c.empresa_config.razaoSocial === 'Forte Solar Ltda' && c.empresa_config.cnpj && c.empresa_config.cidade === 'Natal',
  'vazio não apaga campos preenchidos da empresa')
ok(c.responsavel_tecnico.nome === 'Fulano', 'nem do responsável técnico')
ok(c.dados_bancarios.length === 1, 'nem a lista de contas')
ok(c.empresa_config.nomeFantasia === 'Forte Solar' && c.branding.corPrimaria === '#ff0000', 'valores preenchidos seguem gravando')
ok(r1.ignorados.includes('empresa_config.razaoSocial') && r1.ignorados.includes('dados_bancarios'), 'resposta lista o que foi ignorado')

await put({ empresa_config: { cidade: '' }, permitir_limpar: true })
c = await get()
ok(c.empresa_config.cidade === '' && c.empresa_config.razaoSocial === 'Forte Solar Ltda', 'salvar o formulário pode limpar um campo')

await put({ fv_padroes: { eficiencia_padrao: 0.8 } })
await put({ fv_padroes: { eficiencia_padrao: null } })
c = await get()
ok(c.fv_padroes.eficiencia_padrao === null, 'padrões FV seguem aceitando null')

const bruto = await EmpresaConfig.findOne({ chave: 'default' }).select('+historico_institucional').lean()
ok(bruto.historico_institucional.length >= 2
  && bruto.historico_institucional.some((h) => h.empresa_config?.cidade === 'Natal'), 'versão anterior guardada no histórico')
ok(c.historico_institucional === undefined, 'histórico não sai no GET')
for (let i = 0; i < 35; i++) await put({ empresa_config: { telefone: String(i) } })
const depois = await EmpresaConfig.findOne({ chave: 'default' }).select('+historico_institucional').lean()
ok(depois.historico_institucional.length === 30, 'histórico limitado às últimas 30 versões')

servidor.close()
await mongoose.disconnect()
await mongo.stop()
console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo ok')
process.exit(falhas ? 1 : 0)
