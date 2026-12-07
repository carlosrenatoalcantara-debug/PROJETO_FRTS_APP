/**
 * contratoController.js — gerar contrato a partir de template (2026-12-05).
 *
 *   GET  /:id/contrato                 templates de contrato + contratos já gerados
 *   POST /:id/contrato/previa          valores e pendências (não grava)
 *   POST /:id/contrato/rascunho        PDF com marca RASCUNHO (não grava; aceita pendências)
 *   POST /:id/contrato/gerar           grava o contrato nº N (recusa com pendências)
 *   GET  /:id/contrato/:docId/pdf      redesenha o PDF do contrato gravado
 *   POST /:id/contrato/:docId/envio       registra o envio ao cliente (2026-12-06)
 *   POST /:id/contrato/:docId/assinatura  registra a assinatura
 *   POST /:id/contrato/:docId/desfazer    desfaz o último passo (com motivo)
 *   PUT  /:id/contrato/:docId/itens       documentos da concessionária no pacote
 *
 * Só a opção ACEITA com orçamento APROVADO gera contrato — o contrato parte do
 * acordo congelado. Permissão por bloco cobrada antes (services/rbacRotas.js).
 */
import mongoose from 'mongoose'
import { ProjetoFV } from '../models/ProjetoFV.js'
import { Orcamento } from '../models/Orcamento.js'
import { Cotacao } from '../models/Cotacao.js'
import { Cliente } from '../models/Cliente.js'
import { EmpresaConfig } from '../models/EmpresaConfig.js'
import { TemplateDocumento } from '../models/TemplateDocumento.js'
import { DocumentoGerado } from '../models/DocumentoGerado.js'
import User from '../models/User.js'
import { aplicarEscopo } from '../dominio/tenancy/index.js'
import { previstoDoOrcamento } from '../dominio/caixa/livroCaixa.js'
import { arranjoDaOpcao } from '../dominio/proposta/arranjoDaOpcao.js'
import { CAMPOS, CAMPOS_MANUAIS, camposDoTemplate } from '../dominio/templates/camposTemplate.js'
import { resolverCampos, montarContrato } from '../dominio/templates/documentoContrato.js'
import { valoresPadraoDe } from '../dominio/templates/modelosIniciais.js'
import { renderizarContratoPdf } from '../services/contratoPdf.js'
import {
  CANAIS_ENVIO, FORMAS_ASSINATURA, ErroPacote, itensDoPacote, pacoteCompleto,
  registrarEnvio, registrarAssinatura, desfazerPasso, salvarItens,
} from '../dominio/formalizacao/pacoteAssinatura.js'

const ROTULO_CAMPO = Object.fromEntries(CAMPOS.map((c) => [c.chave, c.rotulo]))

class ErroContrato extends Error {
  constructor(status, mensagem, codigo, extra = {}) { super(mensagem); this.status = status; this.codigo = codigo; this.extra = extra }
}

/**
 * `TemplateDocumento.empresa_id` é Mixed e a rota de templates grava o tenant
 * como TEXTO; o projeto guarda ObjectId. No Mongo os dois não são iguais, e a
 * busca do contrato voltava vazia ("Nenhum template de contrato cadastrado",
 * 2026-12-06). Casa as duas formas.
 */
const daEmpresa = (id) => {
  if (id === null || id === undefined) return id
  const texto = String(id)
  return mongoose.isValidObjectId(texto) ? { $in: [texto, new mongoose.Types.ObjectId(texto)] } : texto
}

async function projetoDoReq(req) {
  if (mongoose.connection.readyState !== 1) throw new ErroContrato(503, 'MongoDB indisponível.', 'DB_OFFLINE')
  if (!mongoose.isValidObjectId(req.params.id)) throw new ErroContrato(400, 'ID inválido.', 'ID_INVALIDO')
  const projeto = await ProjetoFV.findOne(aplicarEscopo({ _id: req.params.id }, req, { contexto: 'contrato' })).lean()
  if (!projeto) throw new ErroContrato(404, 'Projeto não encontrado.', 'NAO_ENCONTRADO')
  return projeto
}

/**
 * Envio da proposta (o link mandado ao cliente) — é o nº da proposta no contrato.
 * O envio grava em `governanca.comercial.compartilhamentos` (EnvioPropostaService);
 * ler `projeto.compartilhamentos` (raiz) deixava o nº sempre vazio.
 * Ordem: o envio que o cliente aceitou → o último canônico → o último link de qualquer origem.
 */
export function envioDaProposta(projeto) {
  const todos = [
    ...(projeto?.governanca?.comercial?.compartilhamentos ?? []),
    ...(projeto?.compartilhamentos ?? []),
  ].filter((c) => c?.share_id)
  const aceito = projeto?.proposta_aceite?.share_id
  return todos.find((c) => aceito && c.share_id === aceito)
    ?? todos.filter((c) => c.origem === 'canonico').at(-1)
    ?? todos.at(-1)
    ?? null
}

async function orcamentoAprovado(projeto) {
  return Orcamento.findOne({ projeto_ref: projeto._id, empresa_id: projeto.empresa_id, estado: 'APROVADO' })
    .sort({ aprovado_em: -1 }).lean()
}

function exigirLiberado(projeto, orcamento) {
  if (projeto.proposta_aceite?.aceita !== true) throw new ErroContrato(409, 'Só a opção aceita gera contrato.', 'OPCAO_NAO_ACEITA')
  if (!orcamento) throw new ErroContrato(409, 'Sem orçamento aprovado: o contrato parte do acordo congelado.', 'SEM_ORCAMENTO_APROVADO')
}

async function templateDoReq(req, projeto) {
  const id = req.body?.template_id
  if (!mongoose.isValidObjectId(id)) throw new ErroContrato(400, 'Escolha o template do contrato.', 'TEMPLATE_OBRIGATORIO')
  const t = await TemplateDocumento.findOne({ _id: id, empresa_id: daEmpresa(projeto.empresa_id), tipo: 'contrato', arquivado: false }).lean()
  if (!t) throw new ErroContrato(404, 'Template de contrato não encontrado (ou arquivado).', 'TEMPLATE_NAO_ENCONTRADO')
  return t
}

/** Valores dos campos manuais: o que veio na geração, senão o padrão do template. */
function manuaisDe(req, template) {
  const vindos = req.body?.manuais && typeof req.body.manuais === 'object' ? req.body.manuais : {}
  const padrao = valoresPadraoDe(template)
  const out = {}
  for (const k of CAMPOS_MANUAIS) {
    const v = typeof vindos[k] === 'string' ? vindos[k].trim().slice(0, 1000) : null
    out[k] = v || padrao[k] || null
  }
  return out
}

/** Anexos pedidos, restritos aos que o template tem. Sem pedido → os marcados por padrão. */
function anexosDe(req, template) {
  const doTemplate = (template.secoes ?? []).filter((s) => s.tipo === 'anexo')
  if (!Array.isArray(req.body?.anexos)) return doTemplate.filter((s) => s.marcado_padrao !== false).map((s) => s.id)
  return doTemplate.filter((s) => req.body.anexos.includes(s.id)).map((s) => s.id)
}

async function montar(req) {
  const projeto = await projetoDoReq(req)
  const orcamento = await orcamentoAprovado(projeto)
  exigirLiberado(projeto, orcamento)
  const template = await templateDoReq(req, projeto)
  const manuais = manuaisDe(req, template)
  const anexos = anexosDe(req, template)

  const [empresa, cliente, cotacao] = await Promise.all([
    EmpresaConfig.findOne({ chave: 'default' }, { empresa_config: 1, 'fv_padroes.comercial': 1 }).lean(),
    projeto.clienteId && mongoose.isValidObjectId(projeto.clienteId)
      ? Cliente.findOne(aplicarEscopo({ _id: projeto.clienteId }, req, { contexto: 'contrato.cliente' })).lean()
      : null,
    orcamento.cotacao_ref ? Cotacao.findById(orcamento.cotacao_ref).lean() : null,
  ])
  const mods = (cotacao?.composicao ?? []).filter((i) => i.papel === 'modulo').reduce((s, i) => s + (Number(i.quantidade) || 0), 0)
  const previsto = previstoDoOrcamento({
    orcamento, quantidadeModulos: mods > 0 ? mods : null,
    tipoEstrutura: projeto.equipamentos?.estrutura?.tipo ?? null, politica: empresa?.fv_padroes?.comercial ?? {},
  })
  const envio = envioDaProposta(projeto)

  let financeiro = null
  const anexoFin = (template.secoes ?? []).find((s) => s.bloco === 'resumo_financeiro' && anexos.includes(s.id))
  if (anexoFin) {
    try {
      const { calcularFinanceiroDoProjeto } = await import('../dominio/financeiro/index.js')
      financeiro = calcularFinanceiroDoProjeto(projeto, { orcamento, cotacao })
    } catch (e) { console.warn('[contrato] financeiro indisponível:', e.message) }
  }

  const valores = resolverCampos({ empresa, cliente, projeto, arranjo: arranjoDaOpcao(projeto), previsto, envio, orcamento, manuais })
  const documento = montarContrato({ template, valores, anexos, financeiro, projeto, cliente })
  return { projeto, template, manuais, anexos, documento, valores }
}

async function autor(req) {
  const por = req.auth?.id || req.auth?.email || null
  let nome = req.auth?.nome || null
  if (!nome && req.auth?.id && mongoose.isValidObjectId(req.auth.id)) {
    const u = await User.findById(req.auth.id, { nome: 1, email: 1 }).lean().catch(() => null)
    nome = u?.nome || u?.email || null
  }
  return { por, nome }
}

const tratar = (fn) => async (req, res) => {
  try { await fn(req, res) } catch (err) {
    if (err instanceof ErroContrato) return res.status(err.status).json({ erro: err.message, codigo: err.codigo, ...err.extra })
    if (err instanceof ErroPacote) return res.status(err.status).json({ erro: err.message, codigo: err.codigo })
    if (err?.name === 'ErroTenantAusente') return res.status(403).json({ erro: err.message })
    console.error('❌ Contrato:', err)
    res.status(500).json({ erro: err.message })
  }
}

const enviarPdf = (res, buffer, nome) => {
  res.setHeader('Content-Type', 'application/pdf')
  res.setHeader('Content-Disposition', `inline; filename="${nome}"`)
  res.setHeader('Cache-Control', 'no-store')
  res.send(buffer)
}

const resumoDoc = (d) => ({
  _id: d._id, numero: d.numero, template_nome: d.template_nome, template_versao: d.template_versao,
  anexos: d.anexos, hash: d.hash, situacao: d.situacao, gerado_em: d.gerado_em, gerado_por_nome: d.gerado_por_nome,
  envio: d.envio ?? null, assinatura: d.assinatura ?? null, itens_pacote: itensDoPacote(d),
  substituido_por: d.substituido_por ?? null, pacote_completo: pacoteCompleto(d),
  eventos: (d.eventos ?? []).slice(-30).reverse(),
})

export const obterContrato = tratar(async (req, res) => {
  const projeto = await projetoDoReq(req)
  const orcamento = await orcamentoAprovado(projeto)
  const [templates, documentos] = await Promise.all([
    TemplateDocumento.find({ empresa_id: daEmpresa(projeto.empresa_id), tipo: 'contrato', arquivado: false, modulo: { $in: ['fv', 'geral'] } })
      .sort({ nome: 1 }).lean(),
    DocumentoGerado.find({ projeto_ref: projeto._id, empresa_id: projeto.empresa_id, tipo: 'contrato' }).sort({ numero: -1 }).lean(),
  ])
  res.json({
    sucesso: true,
    liberado: projeto.proposta_aceite?.aceita === true && !!orcamento,
    motivo: projeto.proposta_aceite?.aceita !== true ? 'OPCAO_NAO_ACEITA' : (!orcamento ? 'SEM_ORCAMENTO_APROVADO' : null),
    templates: templates.map((t) => ({
      _id: t._id, nome: t.nome, versao: t.versao, valores_padrao: valoresPadraoDe(t),
      // Só os campos manuais que ESTE template usa, com rótulo — o formulário da geração.
      campos_manuais: camposDoTemplate(t).filter((c) => CAMPOS_MANUAIS.includes(c)).map((c) => ({ chave: c, rotulo: ROTULO_CAMPO[c] ?? c })),
      anexos: (t.secoes ?? []).filter((s) => s.tipo === 'anexo').map((s) => ({ id: s.id, titulo: s.titulo, bloco: s.bloco, marcado_padrao: s.marcado_padrao !== false })),
    })),
    documentos: documentos.map(resumoDoc),
    canais_envio: CANAIS_ENVIO,
    formas_assinatura: FORMAS_ASSINATURA,
  })
})

export const previaContrato = tratar(async (req, res) => {
  const { documento, manuais, anexos } = await montar(req)
  res.json({ sucesso: true, pendencias: documento.pendencias, manuais, anexos, hash: documento.hash })
})

export const rascunhoContrato = tratar(async (req, res) => {
  const { documento, template } = await montar(req)
  const pdf = await renderizarContratoPdf(documento, { rascunho: true, templateNome: template.nome, templateVersao: template.versao })
  enviarPdf(res, pdf, 'contrato-rascunho.pdf')
})

export const gerarContrato = tratar(async (req, res) => {
  const { projeto, template, manuais, anexos, documento } = await montar(req)
  if (documento.pendencias.length) {
    throw new ErroContrato(422, 'Há dados faltando no contrato. Complete-os ou gere um rascunho.', 'CONTRATO_COM_PENDENCIAS',
      { pendencias: documento.pendencias })
  }
  const { por, nome } = await autor(req)
  const ultimo = await DocumentoGerado.findOne({ projeto_ref: projeto._id, tipo: 'contrato' }, { numero: 1 }).sort({ numero: -1 }).lean()
  // Dois cliques simultâneos: o índice único (projeto, tipo, número) barra o segundo.
  let doc
  for (let tentativa = 0; tentativa < 3 && !doc; tentativa++) {
    try {
      doc = await DocumentoGerado.create({
        empresa_id: projeto.empresa_id, projeto_ref: projeto._id, tipo: 'contrato',
        numero: (ultimo?.numero ?? 0) + 1 + tentativa,
        template_ref: template._id, template_nome: template.nome, template_versao: template.versao,
        anexos, manuais, conteudo: { titulo: documento.titulo, secoes: documento.secoes }, hash: documento.hash,
        gerado_por: por, gerado_por_nome: nome,
      })
    } catch (e) { if (e?.code !== 11000) throw e }
  }
  if (!doc) throw new ErroContrato(409, 'Outro contrato foi gerado ao mesmo tempo. Tente de novo.', 'CONCORRENCIA')
  // Um contrato vivo por projeto: o anterior ainda não assinado fica substituído.
  await DocumentoGerado.updateMany(
    { projeto_ref: projeto._id, empresa_id: projeto.empresa_id, tipo: 'contrato', numero: { $lt: doc.numero }, situacao: { $in: ['gerado', 'enviado'] } },
    { $set: { situacao: 'substituido', substituido_por: doc.numero },
      $push: { eventos: { em: new Date(), por, nome, acao: 'substituido', detalhe: `substituído pelo contrato nº ${doc.numero}` } } },
  )
  await DocumentoGerado.updateOne({ _id: doc._id },
    { $push: { eventos: { em: new Date(), por, nome, acao: 'gerado', detalhe: `${template.nome} v${template.versao}` } } })
  res.status(201).json({ sucesso: true, documento: resumoDoc(await DocumentoGerado.findById(doc._id).lean()) })
})

export const pdfDoContrato = tratar(async (req, res) => {
  const projeto = await projetoDoReq(req)
  if (!mongoose.isValidObjectId(req.params.docId)) throw new ErroContrato(400, 'ID inválido.', 'ID_INVALIDO')
  const d = await DocumentoGerado.findOne({ _id: req.params.docId, projeto_ref: projeto._id, empresa_id: projeto.empresa_id }).lean()
  if (!d) throw new ErroContrato(404, 'Contrato não encontrado.', 'NAO_ENCONTRADO')
  const pdf = await renderizarContratoPdf({ ...d.conteudo, hash: d.hash }, {
    numero: d.numero, geradoEm: d.gerado_em, templateNome: d.template_nome, templateVersao: d.template_versao,
  })
  enviarPdf(res, pdf, `contrato-${d.numero}.pdf`)
})

// ─── Pacote para assinatura (2026-12-06) ─────────────────────────────────────
async function documentoDoReq(req) {
  const projeto = await projetoDoReq(req)
  if (!mongoose.isValidObjectId(req.params.docId)) throw new ErroContrato(400, 'ID inválido.', 'ID_INVALIDO')
  const doc = await DocumentoGerado.findOne({ _id: req.params.docId, projeto_ref: projeto._id, empresa_id: projeto.empresa_id }).lean()
  if (!doc) throw new ErroContrato(404, 'Contrato não encontrado.', 'NAO_ENCONTRADO')
  return doc
}

/**
 * Aplica um passo com trava pela situação lida: dois cliques (ou duas pessoas)
 * não registram o mesmo passo duas vezes.
 */
async function aplicarPasso(req, res, calcular) {
  const doc = await documentoDoReq(req)
  const quem = await autor(req)
  const r = calcular(doc, req.body ?? {}, { por: quem.por, nome: quem.nome, agora: new Date() })
  const filtro = { _id: doc._id, situacao: r.de ?? doc.situacao }
  const atualizado = await DocumentoGerado.findOneAndUpdate(filtro,
    { $set: r.set, $push: { eventos: { $each: [r.evento], $slice: -200 } } }, { returnDocument: 'after' }).lean()
  if (!atualizado) throw new ErroContrato(409, 'O contrato mudou enquanto você registrava. Recarregue.', 'CONCORRENCIA')
  res.json({ sucesso: true, documento: resumoDoc(atualizado) })
}

export const envioContrato = tratar((req, res) => aplicarPasso(req, res, registrarEnvio))
export const assinaturaContrato = tratar((req, res) => aplicarPasso(req, res, registrarAssinatura))
export const desfazerContrato = tratar((req, res) => aplicarPasso(req, res, desfazerPasso))
export const itensContrato = tratar((req, res) => aplicarPasso(req, res, (doc, body, ctx) => salvarItens(doc, body.itens, ctx)))
