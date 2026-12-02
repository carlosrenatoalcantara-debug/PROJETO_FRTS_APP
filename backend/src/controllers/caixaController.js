/**
 * caixaController.js — livro caixa da opção aceita (2026-12-02).
 *
 *   GET  /:id/caixa                          livro + resumo + quitações (visualizar financeiro)
 *   POST /:id/caixa/gerar-previsto           previsto do orçamento congelado (editar), uma vez
 *   POST /:id/caixa                          lançamento manual (editar)
 *   POST /:id/caixa/:lid/realizar            previsto → realizado (editar)
 *   POST /:id/caixa/:lid/estornar            estorno com motivo (aprovar)
 *   POST /:id/caixa/quitacao                 pede quitação à vista (editar)
 *   POST /:id/caixa/quitacao/:qid/aprovar    aplica (aprovar)
 *   POST /:id/caixa/quitacao/:qid/rejeitar   recusa (aprovar)
 *
 * Permissão por bloco cobrada antes (services/rbacRotas.js). Aqui: escopo,
 * opção aceita e as regras do domínio (dominio/caixa/livroCaixa.js).
 */
import crypto from 'node:crypto'
import mongoose from 'mongoose'
import { ProjetoFV } from '../models/ProjetoFV.js'
import { Orcamento } from '../models/Orcamento.js'
import { Cotacao } from '../models/Cotacao.js'
import { EmpresaConfig } from '../models/EmpresaConfig.js'
import { LancamentoCaixa } from '../models/LancamentoCaixa.js'
import User from '../models/User.js'
import { aplicarEscopo } from '../dominio/tenancy/index.js'
import {
  CATEGORIAS, previstoDoOrcamento, validarLancamento, validarRealizacao, montarEstorno,
  planejarQuitacao, resumoDoCaixa, passosConcluidosPeloCaixa, rotuloCategoria,
} from '../dominio/caixa/livroCaixa.js'
import { aplicarMarcacao } from '../dominio/trilhas/trilhasExecucao.js'

class ErroCaixa extends Error {
  constructor(status, mensagem, codigo) { super(mensagem); this.status = status; this.codigo = codigo }
}

const CAMPOS = { empresa_id: 1, proposta_aceite: 1, proposta_grupo_id: 1, equipamentos: 1, trilhas_execucao: 1, caixa_quitacoes: 1 }

async function contexto(req) {
  if (mongoose.connection.readyState !== 1) throw new ErroCaixa(503, 'MongoDB indisponível.', 'DB_OFFLINE')
  if (!mongoose.isValidObjectId(req.params.id)) throw new ErroCaixa(400, 'ID inválido.', 'ID_INVALIDO')
  const filtro = aplicarEscopo({ _id: req.params.id }, req, { contexto: 'caixa' })
  const projeto = await ProjetoFV.findOne(filtro, CAMPOS).lean()
  if (!projeto) throw new ErroCaixa(404, 'Projeto não encontrado.', 'NAO_ENCONTRADO')
  return { projeto, filtro, liberado: projeto.proposta_aceite?.aceita === true }
}

function exigirAceita(ctx) {
  if (!ctx.liberado) throw new ErroCaixa(409, 'Só a opção aceita tem livro caixa.', 'CAIXA_FECHADO')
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

const lancamentosDe = (projeto) => LancamentoCaixa.find({ projeto_ref: projeto._id, empresa_id: projeto.empresa_id })
  .sort({ criado_em: 1 }).lean()

/**
 * Trilha Financeiro dirigida pelo caixa: conclui o passo quando tudo ligado a
 * ele foi realizado; desfaz só o que o próprio caixa marcou.
 */
async function sincronizarTrilha(projeto, lancs) {
  const concl = passosConcluidosPeloCaixa(lancs)
  let estado = projeto.trilhas_execucao ?? {}
  const eventos = []
  const agora = new Date()
  for (const [passo, data] of Object.entries(concl)) {
    const atual = estado.financeiro?.[passo]
    if (data && !atual) {
      const r = aplicarMarcacao(estado, { trilha: 'financeiro', passo, feito: true, data, por: 'livro_caixa', porNome: 'Livro caixa', agora })
      estado = r.estado; eventos.push(r.evento)
    } else if (!data && atual?.por === 'livro_caixa') {
      const r = aplicarMarcacao(estado, { trilha: 'financeiro', passo, feito: false, por: 'livro_caixa', porNome: 'Livro caixa', agora })
      estado = r.estado; eventos.push(r.evento)
    }
  }
  if (!eventos.length) return
  await ProjetoFV.updateOne({ _id: projeto._id }, {
    $set: { 'trilhas_execucao.financeiro': estado.financeiro ?? {} },
    $push: { trilhas_historico: { $each: eventos, $slice: -500 } },
  })
}

async function resposta(ctx) {
  const projeto = await ProjetoFV.findOne(ctx.filtro, CAMPOS).lean()
  const lancamentos = await lancamentosDe(projeto)
  return {
    sucesso: true,
    liberado: projeto.proposta_aceite?.aceita === true,
    lancamentos,
    resumo: resumoDoCaixa(lancamentos),
    quitacoes: projeto.caixa_quitacoes ?? [],
    tem_previsto: lancamentos.some((l) => l.origem === 'orcamento'),
    categorias: CATEGORIAS,
  }
}

const manipular = (fn) => async (req, res) => {
  try {
    const ctx = await contexto(req)
    const extra = await fn(req, ctx)
    if (ctx.liberado) await sincronizarTrilha(ctx.projeto, await lancamentosDe(ctx.projeto))
    res.json({ ...(await resposta(ctx)), ...(extra ?? {}) })
  } catch (err) {
    if (err instanceof ErroCaixa) return res.status(err.status).json({ erro: err.message, codigo: err.codigo })
    if (err?.name === 'ErroTenantAusente') return res.status(403).json({ erro: err.message })
    console.error('❌ Livro caixa:', err)
    res.status(500).json({ erro: err.message })
  }
}

export const obterCaixa = manipular(async () => null)

export const gerarPrevisto = manipular(async (req, ctx) => {
  exigirAceita(ctx)
  const { projeto } = ctx
  if (await LancamentoCaixa.exists({ projeto_ref: projeto._id, origem: 'orcamento' })) {
    throw new ErroCaixa(409, 'O previsto do orçamento já foi gerado.', 'PREVISTO_EXISTE')
  }
  const orcamento = await Orcamento.findOne({ projeto_ref: projeto._id, empresa_id: projeto.empresa_id, estado: 'APROVADO' })
    .sort({ aprovado_em: -1 }).lean()
  if (!orcamento) throw new ErroCaixa(422, 'Opção aceita sem orçamento aprovado.', 'SEM_ORCAMENTO')
  const cotacao = orcamento.cotacao_ref ? await Cotacao.findById(orcamento.cotacao_ref, { composicao: 1 }).lean() : null
  const mods = (cotacao?.composicao ?? []).filter((i) => i.papel === 'modulo').reduce((s, i) => s + (Number(i.quantidade) || 0), 0)
  const cfg = await EmpresaConfig.findOne({ chave: 'default' }, { 'fv_padroes.comercial': 1 }).lean()
  const { lancamentos, lacunas } = previstoDoOrcamento({
    orcamento, quantidadeModulos: mods > 0 ? mods : null,
    tipoEstrutura: projeto.equipamentos?.estrutura?.tipo ?? null,
    politica: cfg?.fv_padroes?.comercial ?? {},
  })
  const { por, nome } = await autor(req)
  await LancamentoCaixa.insertMany(lancamentos.map((l) => ({
    ...l, empresa_id: projeto.empresa_id, projeto_ref: projeto._id, grupo_id: projeto.proposta_grupo_id ?? null,
    criado_por: por, criado_por_nome: nome,
  })))
  return { lacunas }
})

export const criarLancamento = manipular(async (req, ctx) => {
  exigirAceita(ctx)
  const v = validarLancamento(req.body)
  if (!v.ok) throw new ErroCaixa(400, v.erro, 'LANCAMENTO_INVALIDO')
  const { por, nome } = await autor(req)
  await LancamentoCaixa.create({
    ...v.dados, empresa_id: ctx.projeto.empresa_id, projeto_ref: ctx.projeto._id,
    grupo_id: ctx.projeto.proposta_grupo_id ?? null, criado_por: por, criado_por_nome: nome,
    ...(v.dados.situacao === 'realizado' ? { realizado_em: new Date(), realizado_por: por, realizado_por_nome: nome } : {}),
  })
  return null
})

async function lancamentoDoProjeto(ctx, lid) {
  if (!mongoose.isValidObjectId(lid)) throw new ErroCaixa(400, 'Lançamento inválido.', 'ID_INVALIDO')
  const l = await LancamentoCaixa.findOne({ _id: lid, projeto_ref: ctx.projeto._id, empresa_id: ctx.projeto.empresa_id }).lean()
  if (!l) throw new ErroCaixa(404, 'Lançamento não encontrado.', 'NAO_ENCONTRADO')
  return l
}

export const realizarLancamento = manipular(async (req, ctx) => {
  exigirAceita(ctx)
  const l = await lancamentoDoProjeto(ctx, req.params.lid)
  const v = validarRealizacao(l, req.body ?? {})
  if (!v.ok) throw new ErroCaixa(409, v.erro, 'REALIZACAO_INVALIDA')
  const { por, nome } = await autor(req)
  // Condicional: duas pessoas realizando o mesmo previsto — só uma vence.
  const r = await LancamentoCaixa.updateOne({ _id: l._id, situacao: 'previsto', estornado: false },
    { $set: { ...v.dados, realizado_em: new Date(), realizado_por: por, realizado_por_nome: nome } })
  if (!r.modifiedCount) throw new ErroCaixa(409, 'Lançamento mudou: recarregue.', 'CONCORRENCIA')
  return null
})

export const estornarLancamento = manipular(async (req, ctx) => {
  const l = await lancamentoDoProjeto(ctx, req.params.lid)
  const v = montarEstorno(l, { motivo: req.body?.motivo })
  if (!v.ok) throw new ErroCaixa(409, v.erro, 'ESTORNO_INVALIDO')
  const { por, nome } = await autor(req)
  const marcado = await LancamentoCaixa.findOneAndUpdate({ _id: l._id, estornado: false }, { $set: { estornado: true } })
  if (!marcado) throw new ErroCaixa(409, 'Lançamento já estornado.', 'CONCORRENCIA')
  const inv = await LancamentoCaixa.create({
    ...v.dados, empresa_id: l.empresa_id, projeto_ref: l.projeto_ref, grupo_id: l.grupo_id,
    fornecedor: l.fornecedor ?? null, criado_por: por, criado_por_nome: nome,
  })
  await LancamentoCaixa.updateOne({ _id: l._id }, { $set: { estornado_por_ref: inv._id } })
  return null
})

export const pedirQuitacao = manipular(async (req, ctx) => {
  exigirAceita(ctx)
  if ((ctx.projeto.caixa_quitacoes ?? []).some((q) => q.estado === 'PENDENTE')) {
    throw new ErroCaixa(409, 'Já há uma quitação aguardando o Financeiro.', 'QUITACAO_PENDENTE')
  }
  const lancs = await lancamentosDe(ctx.projeto)
  const p = planejarQuitacao(lancs, { valor_acordado_r: req.body?.valor_acordado_r, data: req.body?.data })
  if (!p.ok) throw new ErroCaixa(400, p.erro, 'QUITACAO_INVALIDA')
  const { por, nome } = await autor(req)
  const q = {
    id: crypto.randomUUID(), estado: 'PENDENTE', valor_acordado_r: p.acordado_r, pendente_r: p.pendente_r,
    desconto_r: p.desconto_r, data: p.data,
    observacao: typeof req.body?.observacao === 'string' ? req.body.observacao.trim().slice(0, 500) || null : null,
    pedido_por: por, pedido_por_nome: nome, pedido_em: new Date(),
  }
  await ProjetoFV.updateOne(ctx.filtro, { $push: { caixa_quitacoes: q } })
  return null
})

async function decidirQuitacao(req, ctx, aprovar) {
  exigirAceita(ctx)
  const q = (ctx.projeto.caixa_quitacoes ?? []).find((x) => x.id === req.params.qid)
  if (!q) throw new ErroCaixa(404, 'Quitação não encontrada.', 'NAO_ENCONTRADO')
  if (q.estado !== 'PENDENTE') throw new ErroCaixa(409, 'Quitação já decidida.', 'QUITACAO_DECIDIDA')
  const { por, nome } = await autor(req)
  const agora = new Date()
  let aplicado = {}
  if (aprovar) {
    const lancs = await lancamentosDe(ctx.projeto)
    // Replaneja na hora: se algo foi recebido entre o pedido e a aprovação, recusa.
    const p = planejarQuitacao(lancs, { valor_acordado_r: q.valor_acordado_r, data: q.data })
    if (!p.ok) throw new ErroCaixa(409, p.erro, 'QUITACAO_INVALIDA')
    if (Math.abs(p.pendente_r - q.pendente_r) > 0.005) {
      throw new ErroCaixa(409, 'O pendente mudou desde o pedido: rejeite e peça de novo.', 'PENDENTE_MUDOU')
    }
    await LancamentoCaixa.updateMany({ _id: { $in: p.parcelas }, situacao: 'previsto', estornado: false }, {
      $set: { situacao: 'realizado', data: p.data, quitacao_id: q.id, realizado_em: agora, realizado_por: por, realizado_por_nome: nome },
    })
    if (p.desconto_r > 0) {
      await LancamentoCaixa.create({
        empresa_id: ctx.projeto.empresa_id, projeto_ref: ctx.projeto._id, grupo_id: ctx.projeto.proposta_grupo_id ?? null,
        tipo: 'receita', categoria: 'desconto_quitacao', descricao: rotuloCategoria('desconto_quitacao'),
        valor_r: -p.desconto_r, situacao: 'realizado', data: p.data, origem: 'quitacao', quitacao_id: q.id,
        observacao: q.observacao, criado_por: por, criado_por_nome: nome, realizado_em: agora, realizado_por: por, realizado_por_nome: nome,
      })
    }
    aplicado = { parcelas_quitadas: p.parcelas.length }
  }
  const motivo = typeof req.body?.motivo === 'string' ? req.body.motivo.trim().slice(0, 500) || null : null
  if (!aprovar && !motivo) throw new ErroCaixa(400, 'Informe o motivo da rejeição.', 'MOTIVO_AUSENTE')
  const r = await ProjetoFV.updateOne({ ...ctx.filtro, caixa_quitacoes: { $elemMatch: { id: q.id, estado: 'PENDENTE' } } }, {
    $set: {
      'caixa_quitacoes.$.estado': aprovar ? 'APROVADA' : 'REJEITADA',
      'caixa_quitacoes.$.decidido_por': por, 'caixa_quitacoes.$.decidido_por_nome': nome,
      'caixa_quitacoes.$.decidido_em': agora, 'caixa_quitacoes.$.motivo': motivo,
    },
  })
  if (!r.modifiedCount) throw new ErroCaixa(409, 'Quitação já decidida.', 'CONCORRENCIA')
  return aplicado
}

export const aprovarQuitacao = manipular((req, ctx) => decidirQuitacao(req, ctx, true))
export const rejeitarQuitacao = manipular((req, ctx) => decidirQuitacao(req, ctx, false))

