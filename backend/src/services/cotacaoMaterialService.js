/**
 * Cotação de material com fornecedores — 2026-12-08.
 *
 * A engenharia marca os fornecedores e envia a lista de material da revisão
 * vigente do Executivo. Cada fornecedor recebe um link próprio (WhatsApp e/ou
 * e-mail), preenche os preços sem login e pode corrigir até o link vencer. Do
 * cliente nada sai: só a cidade da obra (para o frete).
 */
import mongoose from 'mongoose'
import { Fornecedor } from '../models/Fornecedor.js'
import { CotacaoMaterial } from '../models/CotacaoMaterial.js'
import { CongelamentoTecnico } from '../models/CongelamentoTecnico.js'
import { ProjetoFV } from '../models/ProjetoFV.js'
import { Empresa } from '../models/Empresa.js'
import { gerarToken, hashToken, enviarEmail } from './mailService.js'
import { urlPublica } from '../config/origens.js'
import {
  ErroCotacao, itensParaCotar, fornecedorValido, linkWhatsApp, textoPedido, aplicarResposta, quadroComparativo,
} from '../dominio/cotacao/cotacaoMaterial.js'

export const VALIDADE_DIAS = 15
const oid = (x) => (mongoose.Types.ObjectId.isValid(x) ? new mongoose.Types.ObjectId(String(x)) : null)
const emp = (e) => e ?? null

// ─── Fornecedores ───────────────────────────────────────────────────────────
const vistaFornecedor = (f) => ({ _id: String(f._id), nome: f.nome, contato: f.contato ?? null,
  whatsapp: f.whatsapp ?? null, email: f.email ?? null, ativo: f.ativo !== false })

export async function listarFornecedores(empresaId, { incluirInativos = false } = {}) {
  const filtro = { empresa_id: emp(empresaId), ...(incluirInativos ? {} : { ativo: { $ne: false } }) }
  return (await Fornecedor.find(filtro).sort({ nome: 1 }).lean()).map(vistaFornecedor)
}

export async function salvarFornecedor({ empresaId, id = null, dados }) {
  const v = fornecedorValido(dados)
  if (id) {
    const f = oid(id) && await Fornecedor.findOneAndUpdate({ _id: oid(id), empresa_id: emp(empresaId) },
      { $set: { ...v, ativo: true } }, { returnDocument: 'after' }).lean()
    if (!f) throw new ErroCotacao(404, 'FORNECEDOR_NAO_ENCONTRADO', 'Fornecedor não encontrado.')
    return vistaFornecedor(f)
  }
  const igual = await Fornecedor.findOne({ empresa_id: emp(empresaId), nome: new RegExp(`^${v.nome.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }).lean()
  if (igual) throw new ErroCotacao(409, 'FORNECEDOR_DUPLICADO', `Já existe o fornecedor "${igual.nome}".`)
  return vistaFornecedor((await Fornecedor.create({ ...v, empresa_id: emp(empresaId) })).toObject())
}

export async function desativarFornecedor({ empresaId, id }) {
  const f = oid(id) && await Fornecedor.findOneAndUpdate({ _id: oid(id), empresa_id: emp(empresaId) },
    { $set: { ativo: false } }, { returnDocument: 'after' }).lean()
  if (!f) throw new ErroCotacao(404, 'FORNECEDOR_NAO_ENCONTRADO', 'Fornecedor não encontrado.')
  return vistaFornecedor(f)
}

// ─── Cotações do projeto ────────────────────────────────────────────────────
const vistaCotacao = (c) => ({
  _id: String(c._id), revisao: c.revisao, fornecedor: { ...c.fornecedor, fornecedor_id: String(c.fornecedor?.fornecedor_id) },
  criado_em: c.criado_em, expira_em: c.expira_em, revogado_em: c.revogado_em ?? null,
  email: c.email ?? null, acessos: c.acessos ?? 0, ultimo_acesso_em: c.ultimo_acesso_em ?? null,
  respondido_em: c.resposta?.respondido_em ?? null, itens: c.itens?.length ?? 0,
})

async function executivoVigente(projetoId) {
  const rev = await CongelamentoTecnico.findOne({ projeto_id: projetoId, marco: 'executivo_emitido' })
    .sort({ revisao: -1 }).select('_id revisao lista_material').lean()
  if (!rev) throw new ErroCotacao(409, 'SEM_EXECUTIVO', 'Emita o Projeto Executivo antes de pedir cotação.')
  return rev
}

/** Cotações da revisão vigente + quadro comparativo (e as de revisões antigas, só listadas). */
export async function cotacoesDoProjeto({ projetoId, empresaId }) {
  const todas = await CotacaoMaterial.find({ projeto_id: projetoId, empresa_id: emp(empresaId) }).sort({ criado_em: 1 }).lean()
  const rev = await CongelamentoTecnico.findOne({ projeto_id: projetoId, marco: 'executivo_emitido' }).sort({ revisao: -1 }).select('revisao').lean()
  const vigentes = todas.filter((c) => c.revisao === rev?.revisao && !c.revogado_em)
  return {
    revisao: rev?.revisao ?? null,
    cotacoes: todas.map(vistaCotacao).reverse(),
    quadro: vigentes.length ? quadroComparativo(vigentes) : null,
  }
}

async function nomeEmpresa(empresaId) {
  if (!empresaId) return 'Forte Solar'
  const e = await Empresa.findById(empresaId).select('nome').lean().catch(() => null)
  return e?.nome || 'Forte Solar'
}

/**
 * Cria um pedido por fornecedor marcado. Devolve, para cada um, o link (só
 * existe aqui), o texto e o link do WhatsApp — quem aperta "enviar" no
 * WhatsApp é o operador.
 */
export async function pedirCotacoes({ projetoId, empresaId, fornecedorIds = [], enviarPorEmail = false, por = null }) {
  const ids = [...new Set((Array.isArray(fornecedorIds) ? fornecedorIds : []).map(String))].map(oid).filter(Boolean)
  if (!ids.length) throw new ErroCotacao(400, 'SEM_FORNECEDOR', 'Marque ao menos um fornecedor.')
  const projeto = await ProjetoFV.findOne({ _id: projetoId, empresa_id: emp(empresaId) }).select('_id').lean()
  if (!projeto) throw new ErroCotacao(404, 'PROJETO_NAO_ENCONTRADO', 'Projeto não encontrado.')
  const rev = await executivoVigente(projeto._id)
  if (rev.lista_material?.impedimento) throw new ErroCotacao(409, 'LISTA_IMPEDIDA', `A lista de material desta revisão está impedida: ${rev.lista_material.impedimento}`)
  const itens = itensParaCotar(rev.lista_material)
  if (!itens.length) throw new ErroCotacao(409, 'LISTA_VAZIA', 'A revisão vigente não tem lista de material para cotar. Emita uma nova revisão do Executivo.')
  const fornecedores = await Fornecedor.find({ _id: { $in: ids }, empresa_id: emp(empresaId), ativo: { $ne: false } }).lean()
  if (fornecedores.length !== ids.length) throw new ErroCotacao(422, 'FORNECEDOR_INVALIDO', 'Fornecedor inexistente ou desativado.')
  const empresa = await nomeEmpresa(empresaId)

  const saida = []
  for (const f of fornecedores) {
    const { raw, hash } = gerarToken()
    const expiraEm = new Date(Date.now() + VALIDADE_DIAS * 86400000)
    const doc = await CotacaoMaterial.create({
      empresa_id: emp(empresaId), projeto_id: projeto._id, congelamento_id: rev._id, revisao: rev.revisao,
      fornecedor: { fornecedor_id: f._id, nome: f.nome, whatsapp: f.whatsapp ?? null, email: f.email ?? null },
      itens, token_hash: hash, expira_em: expiraEm, criado_por: por,
    })
    const link = urlPublica(`/cotacao/${raw}`)
    const texto = textoPedido({ fornecedor: f, empresa, link, expiraEm, qtdItens: itens.length })
    if (enviarPorEmail) {
      let motivo = null
      if (!f.email) motivo = 'Fornecedor sem e-mail.'
      else {
        const r = await enviarEmail({ to: f.email, subject: `Pedido de cotação — ${empresa}`, text: texto,
          html: `<p>${texto.replace(link, `<a href="${link}">${link}</a>`)}</p>` }).catch((e) => ({ enviado: false, motivo: e.message }))
        if (!r?.enviado) motivo = r?.motivo ?? 'Falha no envio.'
      }
      await CotacaoMaterial.updateOne({ _id: doc._id }, { $set: motivo ? { 'email.motivo': motivo } : { 'email.enviado_em': new Date() } })
    }
    saida.push({
      cotacao: vistaCotacao(await CotacaoMaterial.findById(doc._id).lean()),
      link, texto, whatsapp: f.whatsapp ? linkWhatsApp(f.whatsapp, texto) : null,
    })
  }
  return { pedidos: saida }
}

export async function revogarCotacao({ projetoId, cotacaoId }) {
  const id = oid(cotacaoId)
  const c = id && await CotacaoMaterial.findOneAndUpdate({ _id: id, projeto_id: projetoId, revogado_em: null },
    { $set: { revogado_em: new Date() } }, { returnDocument: 'after' }).lean()
  if (!c) throw new ErroCotacao(404, 'COTACAO_NAO_ENCONTRADA', 'Cotação não encontrada ou já cancelada.')
  return vistaCotacao(c)
}

// ─── Link do fornecedor (sem login) ─────────────────────────────────────────
async function cotacaoVigente(token) {
  const c = await CotacaoMaterial.findOne({ token_hash: hashToken(String(token ?? '').slice(0, 200)) }).lean()
  if (!c) throw new ErroCotacao(404, 'LINK_INVALIDO', 'Link inválido.')
  if (c.revogado_em) throw new ErroCotacao(410, 'LINK_REVOGADO', 'Este pedido de cotação foi cancelado.')
  if (new Date(c.expira_em) < new Date()) throw new ErroCotacao(410, 'LINK_VENCIDO', 'Este pedido de cotação venceu.')
  return c
}

async function vistaPublica(c) {
  const p = await ProjetoFV.findById(c.projeto_id).select('localizacao.cidade localizacao.estado').lean()
  return {
    empresa: await nomeEmpresa(c.empresa_id),
    fornecedor: c.fornecedor?.nome ?? null,
    cidade_obra: [p?.localizacao?.cidade, p?.localizacao?.estado].filter(Boolean).join('/') || null,
    expira_em: c.expira_em,
    itens: c.itens,
    resposta: c.resposta?.respondido_em ? c.resposta : null,
  }
}

export async function cotacaoPorToken(token) {
  const c = await cotacaoVigente(token)
  await CotacaoMaterial.updateOne({ _id: c._id }, { $inc: { acessos: 1 }, $set: { ultimo_acesso_em: new Date() } })
  return vistaPublica(c)
}

export async function responderCotacao(token, corpo) {
  const c = await cotacaoVigente(token)
  const resposta = aplicarResposta(c.itens, corpo)
  await CotacaoMaterial.updateOne({ _id: c._id }, { $set: { resposta } })
  return vistaPublica({ ...c, resposta })
}
