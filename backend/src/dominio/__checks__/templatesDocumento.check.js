/**
 * templatesDocumento.check.js — 2026-12-05
 *
 *   1. domínio: catálogo fixo; campo desconhecido e "{{" solto são erro;
 *      valores padrão só para campos manuais;
 *   2. modelo inicial (contrato FV) é válido, sem dado cadastral no texto e
 *      sem a numeração herdada; usa todos os campos que o contrato precisa;
 *   3. rota: cria do modelo, edita (versão +1, histórico), recusa versão velha,
 *      arquiva/restaura, isola por organização;
 *   4. guarda: ler = qualquer área; escrever = Configurações (editar).
 *
 *   node backend/src/dominio/__checks__/templatesDocumento.check.js
 */
import http from 'node:http'
import express from 'express'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { validarTemplate, problemasDoTexto, camposDoTemplate, CAMPOS } from '../templates/camposTemplate.js'
import { MODELOS_INICIAIS, modeloInicial } from '../templates/modelosIniciais.js'
import rotasTemplates from '../../routes/templates.js'
import { TemplateDocumento } from '../../models/TemplateDocumento.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

// ── 1. Domínio ──────────────────────────────────────────────────────────────
ok(problemasDoTexto('Olá {{cliente.nome}}').length === 0, 'campo do catálogo aceito')
ok(problemasDoTexto('{{cliente.cpf_inventado}}')[0]?.includes('desconhecido'), 'campo fora do catálogo recusado')
ok(problemasDoTexto('valor {{servico.valor_total').length === 1, '"{{" sem fechamento recusado')
ok(problemasDoTexto('{{ Cliente Nome }}').length === 1, 'formato inválido recusado')
const base = { tipo: 'contrato', modulo: 'fv', nome: 'X', secoes: [{ tipo: 'clausula', titulo: '1', texto: 'a {{cliente.nome}}' }] }
ok(validarTemplate(base).ok, 'template mínimo válido')
ok(!validarTemplate({ ...base, tipo: 'recibo' }).ok, 'tipo desconhecido recusado')
ok(!validarTemplate({ ...base, secoes: [] }).ok, 'sem seção recusado')
ok(!validarTemplate({ ...base, secoes: [{ tipo: 'clausula', titulo: 'x', texto: '' }] }).ok, 'cláusula vazia recusada')
ok(!validarTemplate({ ...base, secoes: [{ tipo: 'bloco', bloco: 'inventado' }] }).ok, 'bloco desconhecido recusado')
ok(!validarTemplate({ ...base, valores_padrao: { 'cliente.nome': 'Fulano' } }).ok, 'padrão em campo do sistema recusado')
const comPadrao = validarTemplate({ ...base, valores_padrao: { 'manual.prazo_execucao': ' 30 dias úteis ' } })
ok(comPadrao.ok && comPadrao.template.valores_padrao['manual.prazo_execucao'] === '30 dias úteis', 'padrão manual aceito e aparado')
const dup = validarTemplate({ ...base, secoes: [{ id: 'a', tipo: 'clausula', texto: 'x' }, { id: 'a', tipo: 'clausula', texto: 'y' }] })
ok(!dup.ok && dup.erros.some((e) => e.includes('repetido')), 'id de seção repetido recusado')

// ── 2. Modelo inicial do contrato ───────────────────────────────────────────
const contrato = modeloInicial('contrato_servico_fv')
const vc = validarTemplate(contrato)
ok(vc.ok, `contrato FV é template válido${vc.ok ? '' : ': ' + vc.erros.join('; ')}`)
const textoTodo = JSON.stringify(contrato.secoes)
ok(!/\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/.test(textoTodo) && !/\(\d{2}\)\s?\d{4,5}-\d{4}/.test(textoTodo), 'sem CNPJ nem telefone literal no texto')
const textosPuros = contrato.secoes.map((s) => `${s.titulo}\n${s.texto}`).join('\n')
ok(!/\[[^\]]*\]/.test(textosPuros), 'nenhum colchete [___] sobrou')
ok(!/CLÁUSULA 15\.1|— CLÁUSULA 14/.test(textoTodo), 'numeração herdada removida dos títulos')
ok(contrato.secoes.filter((s) => s.tipo === 'clausula').length === 14, '14 cláusulas')
ok(['resumo_financeiro', 'projeto', 'homologacao'].every((b) => contrato.secoes.some((s) => s.tipo === 'anexo' && s.bloco === b)), 'três anexos marcáveis')
ok(contrato.secoes.some((s) => s.bloco === 'assinaturas'), 'bloco de assinaturas')
ok(/Não há garantia de geração/.test(textoTodo), 'cláusula 11 mantém a ressalva de geração')
const usados = camposDoTemplate(contrato)
for (const c of ['empresa.cnpj', 'cliente.documento', 'kit.modulos', 'servico.valor_total', 'manual.prazo_execucao', 'unifilar.identificacao']) {
  ok(usados.includes(c), `contrato usa {{${c}}}`)
}
ok(usados.every((c) => CAMPOS.some((x) => x.chave === c)), 'todos os campos usados estão no catálogo')
ok(MODELOS_INICIAIS.every((m) => validarTemplate(m).ok), 'todos os modelos iniciais são válidos')

// ── 3. Rota ─────────────────────────────────────────────────────────────────
const mongo = await MongoMemoryServer.create()
await mongoose.connect(mongo.getUri())
const tenant = new mongoose.Types.ObjectId()
const outro = new mongoose.Types.ObjectId()
const AUTH_DONO = { id: 'u-1', nome: 'Alice', empresa_id: tenant }
let authAtual = AUTH_DONO
const app = express()
app.use(express.json())
app.use((req, _res, next) => { req.auth = authAtual; next() })
app.use('/t', rotasTemplates)
const servidor = http.createServer(app)
await new Promise((r) => servidor.listen(0, '127.0.0.1', r))
const base_ = `http://127.0.0.1:${servidor.address().port}/t`
const req = async (metodo, caminho, corpo) => {
  const r = await fetch(base_ + caminho, { method: metodo, headers: { 'Content-Type': 'application/json' }, body: corpo ? JSON.stringify(corpo) : undefined })
  return { status: r.status, corpo: await r.json() }
}

const cat = await req('GET', '/catalogo')
ok(cat.status === 200 && cat.corpo.campos.length === CAMPOS.length && cat.corpo.modelos_iniciais[0].chave === 'contrato_servico_fv'
  && !('secoes' in cat.corpo.modelos_iniciais[0]), 'catálogo: campos e modelos (sem o texto inteiro)')
ok((await req('POST', '/', { modelo_inicial: 'inexistente' })).status === 400, 'modelo inicial desconhecido → 400')
const criado = await req('POST', '/', { modelo_inicial: 'contrato_servico_fv' })
const id = criado.corpo.template?._id
ok(criado.status === 201 && criado.corpo.template.versao === 1 && criado.corpo.template.origem_modelo === 'contrato_servico_fv'
  && criado.corpo.template.criado_por === 'Alice', 'cria a partir do modelo, versão 1, com autor')
ok((await req('POST', '/', { tipo: 'contrato', nome: 'Y', secoes: [{ tipo: 'clausula', texto: '{{x.y}}' }] })).status === 400, 'campo desconhecido → 400')

const t1 = criado.corpo.template
const editado = await req('PUT', `/${id}`, { ...t1, valores_padrao: { 'manual.prazo_execucao': '30 dias úteis' }, versao: 1 })
ok(editado.status === 200 && editado.corpo.template.versao === 2 && editado.corpo.template.valores_padrao['manual.prazo_execucao'] === '30 dias úteis', 'edição sobe a versão')
ok((await req('PUT', `/${id}`, { ...t1, versao: 1 })).status === 409, 'versão desatualizada → 409')
ok((await req('PUT', `/${id}`, { ...t1, tipo: 'orcamento', versao: 2 })).corpo.template?.tipo === 'contrato', 'tipo não muda na edição')
const doc = await TemplateDocumento.findById(id).select('+historico').lean()
ok(doc.historico.length === 2 && doc.historico[0].versao === 1, 'histórico guarda as versões anteriores')
ok(!('historico' in (await req('GET', `/${id}`)).corpo.template), 'histórico não vai para o navegador')

ok((await req('POST', `/${id}/arquivar`)).corpo.template.arquivado === true, 'arquiva')
ok((await req('GET', '/')).corpo.templates.length === 0, 'arquivado some da lista')
ok((await req('GET', '/?arquivados=1')).corpo.templates.length === 1, 'aparece com ?arquivados=1')
ok((await req('PUT', `/${id}`, { ...t1, versao: 3 })).status === 409, 'arquivado não se edita')
ok((await req('POST', `/${id}/restaurar`)).corpo.template.arquivado === false, 'restaura')

authAtual = { id: 'u-2', nome: 'Intruso', empresa_id: outro }
ok((await req('GET', '/')).corpo.templates.length === 0, 'outra organização não lista')
ok((await req('GET', `/${id}`)).status === 404, 'outra organização não lê')
ok((await req('POST', `/${id}/arquivar`)).status === 404, 'outra organização não arquiva')
ok((await req('DELETE', `/${id}`)).status === 404, 'outra organização não apaga')
authAtual = AUTH_DONO

// Apagar: só template que nunca gerou documento.
const { DocumentoGerado } = await import('../../models/DocumentoGerado.js')
await DocumentoGerado.collection.insertOne({ template_ref: new mongoose.Types.ObjectId(id), tipo: 'contrato', numero: 1 })
const emUso = await req('DELETE', `/${id}`)
ok(emUso.status === 409 && emUso.corpo.codigo === 'TEMPLATE_EM_USO', 'template que já gerou documento não se apaga (409)')
await DocumentoGerado.collection.deleteMany({})
ok((await req('DELETE', `/${id}`)).status === 200 && !(await TemplateDocumento.exists({ _id: id })), 'template nunca usado é apagado')

servidor.close()
await mongoose.disconnect()
await mongo.stop()

// ── 4. Guarda ───────────────────────────────────────────────────────────────
const { TEMPLATES } = await import('../../middleware/guardasDeArea.js')
const { readFileSync } = await import('node:fs')
const srv = readFileSync(new URL('../../server.js', import.meta.url), 'utf8')
ok(/app\.use\('\/api\/templates',\s*TEMPLATES,\s*exigirOrganizacao,\s*rotasTemplates\)/.test(srv), 'montagem com guarda e organização')
ok(typeof TEMPLATES === 'function', 'guarda exportada')

console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo ok')
process.exit(falhas ? 1 : 0)
