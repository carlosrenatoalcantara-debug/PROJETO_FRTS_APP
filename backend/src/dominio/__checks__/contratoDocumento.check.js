/**
 * contratoDocumento.check.js — 2026-12-05
 *
 * Contrato a partir de template (Formalização):
 *   1. resolverCampos: empresa, cliente, kit, serviço (receitas do previsto),
 *      proposta pelo orçamento quando não há link, unifilar ausente explícito;
 *   2. montarContrato: campo sem dado vira pendência (nunca vazio); bloco de
 *      assinaturas cobra representante; anexo financeiro leva o aviso fixo;
 *   3. rotas: opção não aceita / sem orçamento aprovado → 409; gerar com
 *      pendência → 422; rascunho = PDF sem gravar; gerar nº 1 e 2; PDF
 *      redesenhado do registro; outro tenant não vê;
 *   4. permissão: ver = qualquer área; gerar = comercial OU homologação.
 *
 *   node backend/src/dominio/__checks__/contratoDocumento.check.js
 */
import http from 'node:http'
import express from 'express'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { resolverCampos, montarContrato, AVISO_GERACAO, documentoFormatado } from '../templates/documentoContrato.js'
import { modeloInicial } from '../templates/modelosIniciais.js'
import { renderizarContratoPdf } from '../../services/contratoPdf.js'
import { classificarProjetosFV } from '../../services/rbacRotas.js'
import * as ctl from '../../controllers/contratoController.js'
import { ProjetoFV } from '../../models/ProjetoFV.js'
import { Orcamento } from '../../models/Orcamento.js'
import { Cotacao } from '../../models/Cotacao.js'
import { Cliente } from '../../models/Cliente.js'
import { EmpresaConfig } from '../../models/EmpresaConfig.js'
import { TemplateDocumento } from '../../models/TemplateDocumento.js'
import { DocumentoGerado } from '../../models/DocumentoGerado.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

const EMPRESA = { empresa_config: {
  razaoSocial: 'Empresa Teste Ltda', cnpj: '00.000.000/0001-00', endereco: 'Rua A, 1', cidade: 'Natal', uf: 'RN',
  telefone: '84 0000-0000', representante_nome: 'Fulano Teste', representante_cpf: '000.000.000-00',
} }
const CLIENTE = { nome: 'Cliente Teste', cpf_cnpj: '12345678901', endereco: 'Rua B, 2', cidade: 'Natal', estado: 'RN', telefone: '84 9999-0000' }
const PREVISTO = { lancamentos: [
  { tipo: 'receita', categoria: 'entrada', valor_r: 1000, descricao: 'Entrada' },
  { tipo: 'receita', categoria: 'parcela', valor_r: 5340, descricao: 'Instalação' },
  { tipo: 'receita', categoria: 'parcela', valor_r: 5340, descricao: 'Conexão' },
  { tipo: 'despesa', categoria: 'kit', valor_r: 20000, fora_do_caixa: true },
] }
const PROJETO = {
  arranjos: [{ topologia: 'string', paineis: [{ quantidade: 16, marca: 'DAH', modelo: 'X', potencia_w: 610 }],
    inversores: [{ marca: 'Deye', modelo: 'Y', potencia_kw: 8, quantidade: 1 }] }],
  equipamentos: { estrutura: { tipo: 'Fibrocimento' } },
  localizacao: { endereco_completo: 'Rua B, 2, Natal/RN' },
}
const ARRANJO = { inversores: [{ quantidade: 1, marca: 'Deye', modelo: 'Y', potencia_kw: 8 }], potencia_cc_kwp: 9.76, potencia_ca_kw: 8 }
const MANUAIS = { 'manual.escopo_servicos': 'instalação completa', 'manual.marco_sinal': 'na assinatura',
  'manual.prazo_execucao': '30 dias', 'manual.marco_inicio': 'a entrega dos equipamentos',
  'manual.cabos_protecoes': 'conforme unifilar', 'manual.condicoes_especiais': 'nenhuma' }
const ORC = { numero: 'ORC-7', emitido_em: new Date('2026-12-01T12:00:00Z') }

// ── 1. Campos ───────────────────────────────────────────────────────────────
const v = resolverCampos({ empresa: EMPRESA, cliente: CLIENTE, projeto: PROJETO, arranjo: ARRANJO, previsto: PREVISTO,
  orcamento: ORC, manuais: MANUAIS, agora: new Date('2026-12-05T12:00:00Z') })
ok(v['servico.valor_total']?.includes('11.680,00'), 'valor do contrato = só receitas do serviço (kit fora)')
ok(v['servico.sinal']?.includes('1.000,00') && /Instalação/.test(v['servico.parcelas']), 'sinal = entrada; parcelas descritas')
ok(v['kit.modulos'] === '16 × DAH X (610 Wp)' && /1 × Deye Y \(8,00 kW\)/.test(v['kit.inversores']), 'kit: módulos e inversores')
ok(v['cliente.documento'] === 'CPF 123.456.789-01' && documentoFormatado('12345678000199') === 'CNPJ 12.345.678/0001-99', 'CPF/CNPJ formatados')
ok(v['proposta.numero'] === 'ORC-7' && v['proposta.data'] === '01/12/2026', 'sem link: proposta = orçamento aprovado')
ok(v['unifilar.identificacao'] === 'a ser anexado ao exemplar assinado', 'sem unifilar: texto explícito, não pendência')
ok(v['contrato.cidade_uf'] === 'Natal/RN' && /2026/.test(v['contrato.data_extenso']), 'local e data por extenso')

// ── 2. Documento ────────────────────────────────────────────────────────────
const T = { ...modeloInicial('contrato_servico_fv'), _id: 'x', versao: 1 }
const completo = montarContrato({ template: T, valores: v, anexos: ['anx_projeto', 'anx_financeiro'], projeto: PROJETO, cliente: CLIENTE })
ok(completo.pendencias.length === 0, `dados completos: sem pendências (${completo.pendencias.map((p) => p.campo).join(', ')})`)
const fin = completo.secoes.find((s) => s.bloco === 'resumo_financeiro')
ok(fin?.conteudo?.aviso === AVISO_GERACAO && fin.conteudo.sem_dados === true, 'anexo financeiro: aviso fixo mesmo sem dados')
ok(!completo.secoes.some((s) => s.id === 'anx_homologacao'), 'anexo não marcado fica fora')
const semRep = resolverCampos({ ...{ empresa: { empresa_config: { ...EMPRESA.empresa_config, representante_nome: '' } } },
  cliente: CLIENTE, projeto: PROJETO, arranjo: ARRANJO, previsto: PREVISTO, orcamento: ORC, manuais: {} })
const pend = montarContrato({ template: T, valores: semRep, anexos: [] }).pendencias.map((p) => p.campo)
ok(pend.includes('empresa.representante_nome') && pend.includes('manual.prazo_execucao') && pend.includes('manual.escopo_servicos'),
  'faltando: representante e campos manuais viram pendência')
const seg = montarContrato({ template: T, valores: semRep, anexos: [] }).secoes.find((s) => s.id === 'c08').paragrafos[0]
ok(seg.some((p) => p.campo === 'manual.prazo_execucao' && p.valor === null), 'pendência marcada no texto (não some)')
const pdf = await renderizarContratoPdf(completo, { rascunho: true, templateNome: 'T', templateVersao: 1, geradoEm: new Date('2026-12-05') })
ok(pdf.subarray(0, 5).toString() === '%PDF-' && pdf.length > 5000, `PDF desenhado (${pdf.length} bytes)`)

// ── 4. Permissão ────────────────────────────────────────────────────────────
const cl = (m, p) => classificarProjetosFV({ method: m, path: p })
ok(cl('GET', '/a/contrato').modo === 'qualquer' && cl('GET', '/a/contrato').acao === 'visualizar'
  && cl('GET', '/a/contrato/d/pdf').acao === 'visualizar', 'ver contrato/PDF: qualquer área do projeto')
const g = cl('POST', '/a/contrato/gerar')
ok(g.acao === 'editar' && g.modo === 'qualquer' && g.chaves.join() === 'fv.comercial,fv.homologacao', 'gerar: editar comercial OU homologação')

// ── 3. Rotas ────────────────────────────────────────────────────────────────
const mongo = await MongoMemoryServer.create()
await mongoose.connect(mongo.getUri())
const tenant = new mongoose.Types.ObjectId()
const outro = new mongoose.Types.ObjectId()
const aceita = new mongoose.Types.ObjectId()
const irma = new mongoose.Types.ObjectId()
const semOrc = new mongoose.Types.ObjectId()
const cli = new mongoose.Types.ObjectId()
const cot = new mongoose.Types.ObjectId()
await Cliente.collection.insertOne({ _id: cli, empresa_id: tenant, ...CLIENTE })
await ProjetoFV.collection.insertMany([
  // Como em produção: o envio grava o link em governanca.comercial.compartilhamentos e o orçamento não tem nº.
  { _id: aceita, empresa_id: tenant, clienteId: String(cli), proposta_aceite: { aceita: true, share_id: 'ENVIO-mfx1' }, ...PROJETO,
    governanca: { comercial: { compartilhamentos: [
      { share_id: 'ENVIO-antigo', origem: 'canonico', criado_em: new Date('2026-11-20T12:00:00Z') },
      { share_id: 'ENVIO-mfx1', origem: 'canonico', criado_em: new Date('2026-12-02T12:00:00Z') },
    ] } } },
  { _id: irma, empresa_id: tenant, proposta_aceite: { aceita: false } },
  { _id: semOrc, empresa_id: tenant, proposta_aceite: { aceita: true } },
])
await Cotacao.collection.insertOne({ _id: cot, composicao: [{ papel: 'modulo', quantidade: 16 }] })
await Orcamento.collection.insertOne({
  projeto_ref: aceita, empresa_id: tenant, estado: 'APROVADO', cotacao_ref: cot, aprovado_em: new Date(), numero: null,
  itens: [
    { descricao: 'Kit', tipo: 'material', quantidade: 1, valor_unitario_r: 20000 },
    { descricao: 'Serviço', tipo: 'servico', quantidade: 1, valor_unitario_r: 11680 },
  ],
  precificacao: { valor_kit_r: 20000, fornecedor: 'TVI' },
})
await EmpresaConfig.collection.insertOne({ chave: 'default', ...EMPRESA })
const tpl = await TemplateDocumento.create({ empresa_id: String(tenant), // como a rota /api/templates grava (texto)
   ...modeloInicial('contrato_servico_fv'), origem_modelo: 'contrato_servico_fv',
   // 'geral' + sem valores: sem os padrões do contrato FV, para exercitar as pendências.
   modulo: 'geral', valores_padrao: {} })
await TemplateDocumento.create({ empresa_id: tenant, ...modeloInicial('contrato_servico_fv'), nome: 'Arquivado', arquivado: true })

let authAtual = { id: 'u-1', nome: 'Alice', empresa_id: tenant }
const app = express()
app.use(express.json())
app.use((req, _r, n) => { req.auth = authAtual; n() })
app.get('/p/:id/contrato', ctl.obterContrato)
app.post('/p/:id/contrato/previa', ctl.previaContrato)
app.post('/p/:id/contrato/rascunho', ctl.rascunhoContrato)
app.post('/p/:id/contrato/gerar', ctl.gerarContrato)
app.get('/p/:id/contrato/:docId/pdf', ctl.pdfDoContrato)
app.post('/p/:id/contrato/:docId/envio', ctl.envioContrato)
app.post('/p/:id/contrato/:docId/assinatura', ctl.assinaturaContrato)
app.post('/p/:id/contrato/:docId/desfazer', ctl.desfazerContrato)
app.put('/p/:id/contrato/:docId/itens', ctl.itensContrato)
const srv = http.createServer(app)
await new Promise((r) => srv.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${srv.address().port}/p`
const req = async (m, path, corpo) => {
  const r = await fetch(base + path, { method: m, headers: { 'Content-Type': 'application/json' }, body: corpo ? JSON.stringify(corpo) : undefined })
  const tipo = r.headers.get('content-type') ?? ''
  return { s: r.status, tipo, b: tipo.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) }
}
const T_ID = String(tpl._id)

let r = await req('GET', `/${aceita}/contrato`)
ok(r.s === 200 && r.b.liberado && r.b.templates.length === 1 && r.b.templates[0].anexos.length === 3, 'lista só o template ativo, com anexos')
ok(r.b.templates[0].campos_manuais.length === 6 && r.b.templates[0].campos_manuais.some((c) => c.rotulo === 'Prazo de execução'),
  'campos manuais do template, com rótulo')
ok((await req('GET', `/${irma}/contrato`)).b.motivo === 'OPCAO_NAO_ACEITA', 'opção não aceita: motivo informado')
ok((await req('POST', `/${irma}/contrato/previa`, { template_id: T_ID })).s === 409, 'opção não aceita: 409')
ok((await req('POST', `/${semOrc}/contrato/previa`, { template_id: T_ID })).b.codigo === 'SEM_ORCAMENTO_APROVADO', 'sem orçamento aprovado: 409')
ok((await req('POST', `/${aceita}/contrato/previa`, {})).s === 400, 'sem template: 400')

r = await req('POST', `/${aceita}/contrato/previa`, { template_id: T_ID })
ok(r.s === 200 && r.b.pendencias.some((p) => p.campo === 'manual.prazo_execucao') && !r.b.pendencias.some((p) => p.campo === 'cliente.nome'),
  'prévia: lista só o que falta (manuais), cliente vem do cadastro')
ok(r.b.anexos.join() === 'anx_projeto', 'anexos padrão = marcados no template')
ok(!r.b.pendencias.some((p) => p.campo === 'proposta.numero'), 'nº da proposta vem do envio (governanca.comercial), sem pendência')
ok(ctl.envioDaProposta({ proposta_aceite: { share_id: 'B' }, governanca: { comercial: { compartilhamentos: [{ share_id: 'A', origem: 'canonico' }, { share_id: 'B', origem: 'canonico' }, { share_id: 'C', origem: 'canonico' }] } } }).share_id === 'B',
  'nº da proposta = o envio que o cliente aceitou')
const { numeroDoOrcamento } = await import('../templates/documentoContrato.js')
ok(numeroDoOrcamento({ _id: '64b7f00000000000001a2b3c', aprovado_em: new Date('2026-12-06T12:00:00Z') }) === 'ORC-2026-1A2B3C' && numeroDoOrcamento(null) === null,
  'sem envio e sem nº: ORC-<ano>-<id>, estável')
ok(ctl.envioDaProposta({ governanca: { comercial: { compartilhamentos: [{ share_id: 'SHARE-x' }] } } }).share_id === 'SHARE-x', 'link legado também serve de nº')
ok((await req('POST', `/${aceita}/contrato/gerar`, { template_id: T_ID })).s === 422, 'gerar com pendência: 422')

r = await req('POST', `/${aceita}/contrato/rascunho`, { template_id: T_ID })
ok(r.s === 200 && r.tipo.includes('pdf') && r.b.subarray(0, 5).toString() === '%PDF-', 'rascunho: PDF mesmo com pendência')
ok(await DocumentoGerado.countDocuments() === 0, 'rascunho não grava')

const corpo = { template_id: T_ID, manuais: Object.fromEntries(Object.entries(MANUAIS).map(([k, x]) => [k, x])), anexos: ['anx_projeto', 'anx_financeiro', 'inexistente'] }
r = await req('POST', `/${aceita}/contrato/gerar`, corpo)
ok(r.s === 201 && r.b.documento.numero === 1 && r.b.documento.anexos.join() === 'anx_financeiro,anx_projeto', `gera nº 1; anexos na ordem do template, inexistente ignorado (${r.s} ${JSON.stringify(r.b.pendencias ?? '')})`)
const d1 = r.b.documento
const g1 = await DocumentoGerado.findById(d1._id).lean()
ok(g1.gerado_por_nome === 'Alice' && g1.manuais['manual.prazo_execucao'] === '30 dias' && g1.situacao === 'gerado', 'registro: autor, manuais, situação gerado')
r = await req('POST', `/${aceita}/contrato/gerar`, corpo)
ok(r.s === 201 && r.b.documento.numero === 2, 'gerar de novo = nº 2 (o 1 não é editado)')

r = await req('GET', `/${aceita}/contrato/${d1._id}/pdf`)
const r2 = await req('GET', `/${aceita}/contrato/${d1._id}/pdf`)
ok(r.s === 200 && r.b.subarray(0, 5).toString() === '%PDF-' && r.b.equals(r2.b), 'PDF redesenhado do registro, idêntico')
r = await req('GET', `/${aceita}/contrato`)
ok(r.b.documentos.map((d) => d.numero).join() === '2,1', 'lista os contratos gerados, mais novo primeiro')

// ── Pacote para assinatura (2026-12-06) ─────────────────────────────────────
{
  const [n2, n1] = r.b.documentos
  ok(n1.situacao === 'substituido' && n1.substituido_por === 2, 'gerar o nº 2 substitui o nº 1 não assinado')
  ok(n2.situacao === 'gerado' && n2.itens_pacote.length === 2 && !n2.pacote_completo, 'nº 2: gerado, com os itens padrão da concessionária')
  ok(r.b.canais_envio.length > 0 && r.b.formas_assinatura.length > 0, 'opções de canal e forma vêm do servidor')
  ok((await req('POST', `/${aceita}/contrato/${n1._id}/envio`, { canal: 'whatsapp' })).b.codigo === 'CONTRATO_SUBSTITUIDO', 'substituído não recebe passos')
  ok((await req('POST', `/${aceita}/contrato/${n2._id}/envio`, {})).b.codigo === 'CANAL_INVALIDO', 'envio sem canal: 400')
  ok((await req('POST', `/${aceita}/contrato/${n2._id}/envio`, { canal: 'email', em: '2999-01-01' })).b.codigo === 'DATA_FUTURA', 'envio no futuro: 400')
  let p = await req('POST', `/${aceita}/contrato/${n2._id}/envio`, { canal: 'whatsapp', destinatario: '84 99999-0000' })
  ok(p.s === 200 && p.b.documento.situacao === 'enviado' && p.b.documento.envio.registrado_por_nome === 'Alice', 'envio registrado, com autor')
  ok((await req('POST', `/${aceita}/contrato/${n2._id}/envio`, { canal: 'whatsapp' })).s === 409, 'envio duas vezes: 409')
  ok((await req('POST', `/${aceita}/contrato/${n2._id}/assinatura`, { forma: 'gov_br', em: '2020-01-01' })).b.codigo === 'DATA_ANTES_DO_ENVIO', 'assinatura antes do envio: 400')
  p = await req('POST', `/${aceita}/contrato/${n2._id}/assinatura`, { forma: 'gov_br', referencia: 'OneDrive/RHANNA - doc/contrato-assinado.pdf' })
  ok(p.s === 200 && p.b.documento.situacao === 'assinado' && !p.b.documento.pacote_completo, 'assinado; pacote incompleto sem os itens da concessionária')
  p = await req('PUT', `/${aceita}/contrato/${n2._id}/itens`, { itens: [
    { id: 'procuracao', nome: 'Procuração para a concessionária', assinado: true },
    { id: 'formulario_acesso', nome: 'Formulário de solicitação de acesso', assinado: true },
    { nome: '   ' },
  ] })
  ok(p.s === 200 && p.b.documento.itens_pacote.length === 2 && p.b.documento.pacote_completo, 'itens assinados (vazio descartado): pacote completo')
  ok(p.b.documento.eventos[0].acao === 'itens' && /Procuração/.test(p.b.documento.eventos[0].detalhe), 'histórico diz o que foi assinado')
  ok((await req('POST', `/${aceita}/contrato/${n2._id}/desfazer`, {})).b.codigo === 'MOTIVO_OBRIGATORIO', 'desfazer exige motivo')
  p = await req('POST', `/${aceita}/contrato/${n2._id}/desfazer`, { motivo: 'cliente ainda não assinou' })
  ok(p.s === 200 && p.b.documento.situacao === 'enviado' && p.b.documento.assinatura === null, 'desfazer: assinado volta a enviado')
  const acoes = (await DocumentoGerado.findById(n2._id).lean()).eventos.map((e) => e.acao).join()
  ok(acoes === 'gerado,enviado,assinado,itens,desfeito', `histórico completo, nada apagado (${acoes})`)
  // Assinado em mãos, sem envio: o envio fica como presencial na mesma data.
  const n3 = (await req('POST', `/${aceita}/contrato/gerar`, corpo)).b.documento
  p = await req('POST', `/${aceita}/contrato/${n3._id}/assinatura`, { forma: 'fisica' })
  ok(p.b.documento.situacao === 'assinado' && p.b.documento.envio.canal === 'presencial', 'assinado em mãos: envio presencial registrado')
  ok((await DocumentoGerado.findById(n2._id).lean()).situacao === 'substituido', 'nº 3 substituiu o nº 2 que estava enviado')
  p = await req('POST', `/${aceita}/contrato/${n3._id}/desfazer`, { motivo: 'erro' })
  ok(p.b.documento.situacao === 'gerado' && p.b.documento.envio === null, 'desfazer assinatura em mãos volta a gerado (sem envio inventado)')
}

// Contrato FV sem valores próprios: os padrões do serviço (projeto, homologação, montagem) preenchem.
await TemplateDocumento.updateOne({ _id: tpl._id }, { $set: { modulo: 'fv', valores_padrao: {} } })
r = await req('POST', `/${aceita}/contrato/previa`, { template_id: T_ID })
ok(r.b.pendencias.length === 0, 'contrato FV: padrões do serviço preenchem os manuais')
r = await req('GET', `/${aceita}/contrato`)
ok(/15 \(quinze\) dias após a chegada/.test(r.b.templates.find((t) => String(t._id) === T_ID)?.valores_padrao?.['manual.prazo_execucao'] ?? ''),
  'formulário da geração já vem com o prazo padrão')

// Valor do próprio template vale por cima do padrão.
await TemplateDocumento.updateOne({ _id: tpl._id }, { $set: { valores_padrao: MANUAIS } })
r = await req('POST', `/${aceita}/contrato/previa`, { template_id: T_ID })
ok(r.b.pendencias.length === 0, 'valores padrão do template preenchem os manuais')

authAtual = { id: 'u-2', nome: 'Intruso', empresa_id: outro }
ok((await req('GET', `/${aceita}/contrato`)).s === 404, 'outro tenant: projeto não existe')
ok((await req('GET', `/${aceita}/contrato/${d1._id}/pdf`)).s === 404, 'outro tenant: PDF não existe')
ok((await req('POST', `/${aceita}/contrato/${d1._id}/envio`, { canal: 'email' })).s === 404, 'outro tenant: não registra envio')

srv.close()
await mongoose.disconnect()
await mongo.stop()
console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTodas as verificações passaram.')
process.exit(falhas ? 1 : 0)
