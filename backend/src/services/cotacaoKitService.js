/**
 * Cotação de kit FV com distribuidores — P1-COT-KIT-01.
 *
 * Reusa a cotação de material: mesma coleção (`tipo: 'kit_fv'`), um registro por
 * distribuidor, mesmo cadastro de fornecedor. Diferente dela, acontece ANTES do
 * Executivo e é do GRUPO de opções: qualquer opção do cliente vê o pedido.
 *
 * Nada aqui escreve no projeto. Cotar string e micro não muda a topologia dele.
 */
import mongoose from 'mongoose'
import { Fornecedor } from '../models/Fornecedor.js'
import { CotacaoMaterial } from '../models/CotacaoMaterial.js'
import { Contador } from '../models/Contador.js'
import { ProjetoFV } from '../models/ProjetoFV.js'
import { gerarToken } from './mailService.js'
import { urlPublica } from '../config/origens.js'
import { lerNumeroBr } from '@fortesolar/fv-shared/numero-br'
import { ErroCotacao, fornecedorValido, linkWhatsApp } from '../dominio/cotacao/cotacaoMaterial.js'
import {
  MAX_DISTRIBUIDORES, TOPOLOGIAS_KIT, UFS, codigoDoKit, compatibilidadeDoDistribuidor, destinosDoEstado, listaDeMarcas,
  mensagemDoKit, mudancasDesdeOPedido, origensDoEstado, requisitosDoKit, validarPedidoKit,
} from '@fortesolar/fv-shared/projeto/cotacao-kit'

const VALIDADE_DIAS = 30
const PRIMEIRO_NUMERO = 1000
const oid = (x) => (mongoose.Types.ObjectId.isValid(x) ? new mongoose.Types.ObjectId(String(x)) : null)
const emp = (e) => e ?? null

// ─── Distribuidores ─────────────────────────────────────────────────────────
const vistaDistribuidor = (f) => ({
  _id: String(f._id), nome: f.nome, contato: f.contato ?? null, whatsapp: f.whatsapp ?? null, email: f.email ?? null,
  topologias: f.topologias ?? [], ufs: f.ufs ?? [], marcas: f.marcas ?? [],
  ...(Number.isFinite(f.retencao_margem_pct) ? { retencao_margem_pct: f.retencao_margem_pct } : {}),
})
const ATIVO_KIT = { ativo: { $ne: false }, 'topologias.0': { $exists: true } }

export async function listarDistribuidores(empresaId) {
  return (await Fornecedor.find({ empresa_id: emp(empresaId), ...ATIVO_KIT }).sort({ nome: 1 }).lean()).map(vistaDistribuidor)
}

function distribuidorValido(d = {}) {
  const base = fornecedorValido(d)
  if (!base.whatsapp) throw new ErroCotacao(400, 'SEM_WHATSAPP', 'Informe o WhatsApp do distribuidor (DDD + número).')
  const pedidas = Array.isArray(d.topologias) ? d.topologias : []
  const topologias = TOPOLOGIAS_KIT.map((t) => t.valor).filter((t) => pedidas.includes(t))
  if (!topologias.length) throw new ErroCotacao(400, 'SEM_TIPO', 'Marque o que ele vende: string, microinversor ou os dois.')
  const ufs = [...new Set((Array.isArray(d.ufs) ? d.ufs : []).map((u) => String(u).toUpperCase()))]
  const errada = ufs.find((u) => !UFS.includes(u))
  if (errada) throw new ErroCotacao(400, 'UF_INVALIDA', `UF inválida: "${errada.slice(0, 10)}".`)
  // Campo que a tela não mandou não mexe no gravado; vazio limpa.
  const mandou = Object.hasOwn(d, 'retencao_margem_pct')
  const ret = mandou ? lerNumeroBr(d.retencao_margem_pct) : null
  if (ret !== null && !(ret >= 0 && ret <= 100)) throw new ErroCotacao(400, 'RETENCAO_INVALIDA', 'Desconto sobre a margem: escreva um % de 0 a 100.')
  return { ...base, topologias, ufs, marcas: listaDeMarcas(d.marcas), ...(mandou ? { retencao_margem_pct: ret } : {}) }
}

/**
 * Cria ou edita. Se a loja já existe como fornecedor de material, ela passa a
 * vender kit também, sem perder o que tinha (campo vazio não apaga o gravado).
 */
export async function salvarDistribuidor({ empresaId, id = null, dados }) {
  const v = distribuidorValido(dados)
  const empresa_id = emp(empresaId)
  if (id) {
    const f = oid(id) && await Fornecedor.findOneAndUpdate({ _id: oid(id), empresa_id }, { $set: { ...v, ativo: true } }, { returnDocument: 'after' }).lean()
    if (!f) throw new ErroCotacao(404, 'FORNECEDOR_NAO_ENCONTRADO', 'Distribuidor não encontrado.')
    return { distribuidor: vistaDistribuidor(f), ja_existia: false }
  }
  const igual = await Fornecedor.findOne({ empresa_id, nome: new RegExp(`^${v.nome.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }).lean()
  if (igual) {
    if (igual.ativo !== false && igual.topologias?.length) throw new ErroCotacao(409, 'FORNECEDOR_DUPLICADO', `Já existe o distribuidor "${igual.nome}".`)
    const { nome: _n, ...resto } = v
    const f = await Fornecedor.findOneAndUpdate({ _id: igual._id, empresa_id },
      { $set: { ...Object.fromEntries(Object.entries(resto).filter(([, x]) => x !== null)), ativo: true,
        // Estava desativado como loja de material: volta só como distribuidor.
        ...(igual.ativo === false ? { vende_material: false } : {}) } }, { returnDocument: 'after' }).lean()
    return { distribuidor: vistaDistribuidor(f), ja_existia: true }
  }
  return { distribuidor: vistaDistribuidor((await Fornecedor.create({ ...v, empresa_id, vende_material: false })).toObject()), ja_existia: false }
}

/** Deixa de ser distribuidor de kit. Quem também é loja de material continua nela. */
export async function removerDistribuidor({ empresaId, id }) {
  const f = oid(id) && await Fornecedor.findOne({ _id: oid(id), empresa_id: emp(empresaId), ...ATIVO_KIT }).lean()
  if (!f) throw new ErroCotacao(404, 'FORNECEDOR_NAO_ENCONTRADO', 'Distribuidor não encontrado.')
  await Fornecedor.updateOne({ _id: f._id, empresa_id: emp(empresaId) },
    { $set: f.vende_material === false ? { ativo: false } : { topologias: [] } })
  return {}
}

// ─── Pedidos ────────────────────────────────────────────────────────────────
const CAMPOS = 'proposta_grupo_id dimensionamento.potencia_kwp local_instalacao equipamentos.estrutura localizacao.cidade localizacao.estado '
  + 'fatura_extracao.tipo_ligacao fatura_extracao.tensao_v fatura_extracao.concessionaria'

export async function projetoDoPedido({ projetoId, empresaId }) {
  const p = oid(projetoId) && await ProjetoFV.findOne({ _id: oid(projetoId), empresa_id: emp(empresaId), excluido: { $ne: true } }).select(CAMPOS).lean()
  if (!p) throw new ErroCotacao(404, 'PROJETO_NAO_ENCONTRADO', 'Projeto não encontrado.')
  return p
}

/** Pedidos do cliente: os desta opção e os das outras do mesmo grupo. */
export const doProjeto = (p, empresaId) => ({
  tipo: 'kit_fv', empresa_id: emp(empresaId),
  ...(p.proposta_grupo_id ? { $or: [{ projeto_id: p._id }, { 'kit.grupo_id': p.proposta_grupo_id }] } : { projeto_id: p._id }),
})

const vistaPedido = (c, atuais) => ({
  _id: String(c._id), codigo: c.kit.codigo, numero: c.kit.numero, estado: c.kit.estado, criado_em: c.criado_em,
  distribuidor: { _id: String(c.fornecedor.fornecedor_id), nome: c.fornecedor.nome },
  requisitos: c.kit.requisitos, topologias: c.kit.topologias, kwp_min: c.kit.kwp_min, kwp_max: c.kit.kwp_max,
  marca: c.kit.marca, aceita_equivalente: c.kit.aceita_equivalente, cidade: c.kit.cidade, uf: c.kit.uf,
  mensagem: c.kit.mensagem, whatsapp: linkWhatsApp(c.fornecedor.whatsapp, c.kit.mensagem),
  historico: (c.kit.historico ?? []).map(({ estado, em }) => ({ estado, em })),
  // Calculado na leitura: nunca fica gravado um "em dia" que já venceu.
  mudou: c.kit.estado === 'cancelado' ? [] : mudancasDesdeOPedido(c.kit.requisitos, atuais),
})

export async function cotacoesDeKit({ projetoId, empresaId }) {
  const p = await projetoDoPedido({ projetoId, empresaId })
  const atuais = requisitosDoKit(p)
  const [pedidos, distribuidores] = await Promise.all([
    CotacaoMaterial.find(doProjeto(p, empresaId)).sort({ 'kit.numero': -1, 'kit.codigo': 1 }).lean(),
    listarDistribuidores(empresaId),
  ])
  return { requisitos: atuais, distribuidores, pedidos: pedidos.map((c) => vistaPedido(c, atuais)) }
}

/** Número por empresa, pelo contador atômico. Na primeiríssima vez dois pedidos podem disputar a criação. */
async function proximoNumero(empresaId) {
  const chave = `cotacao_kit_${emp(empresaId) ?? 'sem_empresa'}`
  const n = await Contador.proximo(chave).catch((e) => { if (e?.code !== 11000) throw e; return Contador.proximo(chave) })
  return PRIMEIRO_NUMERO + n
}

/** Pedidos já criados por ESTE envio. O outro toque pode ainda estar gravando: espera um pouco. */
async function doMesmoEnvio(filtro, esperados, tentativas) {
  for (let i = 0; ; i++) {
    const r = await CotacaoMaterial.find(filtro).sort({ 'kit.codigo': 1 }).lean()
    if (r.length >= esperados || i >= tentativas) return r
    await new Promise((ok) => setTimeout(ok, 100))
  }
}

/**
 * Um registro por distribuidor marcado, com a mensagem já pronta. `chave` é do
 * envio (a tela gera uma por formulário): o segundo toque devolve o mesmo pedido.
 */
export async function pedirCotacaoDeKit({ projetoId, empresaId, corpo = {}, por = null, comLink = false }) {
  const chave = typeof corpo.chave === 'string' ? corpo.chave.trim() : ''
  if (!/^[\w.-]{8,80}$/.test(chave)) throw new ErroCotacao(400, 'SEM_CHAVE', 'Recarregue a página e peça de novo.')
  const ids = [...new Set((Array.isArray(corpo.distribuidor_ids) ? corpo.distribuidor_ids : []).map(String))].sort().map(oid).filter(Boolean)
  if (!ids.length) throw new ErroCotacao(400, 'SEM_FORNECEDOR', 'Marque ao menos um distribuidor.')
  if (ids.length > MAX_DISTRIBUIDORES) throw new ErroCotacao(400, 'DISTRIBUIDORES_DEMAIS', `Marque até ${MAX_DISTRIBUIDORES} distribuidores por pedido.`)

  const p = await projetoDoPedido({ projetoId, empresaId })
  const requisitos = requisitosDoKit(p)
  const mesmoEnvio = { tipo: 'kit_fv', empresa_id: emp(empresaId), projeto_id: p._id, 'kit.chave': chave }
  const ja = await doMesmoEnvio(mesmoEnvio, 1, 0)
  if (ja.length) return { repetido: true, pedidos: (await doMesmoEnvio(mesmoEnvio, ids.length, 10)).map((c) => vistaPedido(c, requisitos)) }

  const v = validarPedidoKit(corpo, requisitos)
  if (!v.ok) throw Object.assign(new ErroCotacao(422, 'PEDIDO_INCOMPLETO', v.erros[0]), { erros: v.erros })
  const achados = await Fornecedor.find({ _id: { $in: ids }, empresa_id: emp(empresaId), ...ATIVO_KIT }).lean()
  if (achados.length !== ids.length) throw new ErroCotacao(422, 'FORNECEDOR_INVALIDO', 'Distribuidor inexistente ou desativado.')
  const destinos = ids.map((id) => achados.find((f) => f._id.equals(id))).map((f) => ({ f, c: compatibilidadeDoDistribuidor(vistaDistribuidor(f), v.pedido) }))
  const fora = destinos.find((d) => !d.c.compativel)
  if (fora) throw new ErroCotacao(422, 'DISTRIBUIDOR_INCOMPATIVEL', `${fora.f.nome}: ${fora.c.motivo}`)

  const numero = await proximoNumero(empresaId)
  const agora = new Date()
  const tokens = new Map()
  const docs = destinos.map(({ f, c }, i) => {
    const codigo = codigoDoKit(numero, i)
    const token = gerarToken()
    tokens.set(codigo, token.raw)
    return {
      tipo: 'kit_fv', empresa_id: emp(empresaId), projeto_id: p._id,
      fornecedor: { fornecedor_id: f._id, nome: f.nome, whatsapp: f.whatsapp, email: f.email ?? null },
      token_hash: token.hash, expira_em: new Date(agora.getTime() + VALIDADE_DIAS * 86400000), criado_por: por,
      kit: {
        numero, codigo, chave, grupo_id: p.proposta_grupo_id ?? null, requisitos, ...v.pedido, topologias: c.topologias,
        mensagem: mensagemDoKit({ codigo, distribuidor: f, requisitos, pedido: v.pedido, topologias: c.topologias }),
        estado: 'rascunho', historico: [{ estado: 'rascunho', em: agora, por }],
      },
    }
  })
  try {
    await CotacaoMaterial.insertMany(docs, { ordered: true })
  } catch (e) {
    if (e?.code !== 11000) throw e   // 11000 = o outro toque chegou antes (índice único da chave)
    return { repetido: true, pedidos: (await doMesmoEnvio(mesmoEnvio, ids.length, 20)).map((c) => vistaPedido(c, requisitos)) }
  }
  // O link só existe nesta resposta: no banco fica o hash. Depois disso, é gerar outro.
  return { repetido: false, pedidos: (await doMesmoEnvio(mesmoEnvio, docs.length, 0)).map((c) => ({ ...vistaPedido(c, requisitos), ...(comLink ? { envio: envioComLink(c, tokens.get(c.kit.codigo)) } : {}) })) }
}

// ─── Link de resposta (P1-COT-RESP-01) ──────────────────────────────────────
function envioComLink(c, raw) {
  const link = urlPublica(`/kit/${raw}`)
  const mensagem = `${c.kit.mensagem}\nEnvie o orçamento por aqui (PDF, foto ou planilha), sem senha: ${link}`
  return { link, mensagem, whatsapp: linkWhatsApp(c.fornecedor.whatsapp, mensagem), expira_em: c.expira_em }
}

/**
 * Kit escolhido na lista de preços (P1-COT-LISTA-01): o mesmo registro de um
 * pedido, já respondido, para a proposta seguir o caminho de sempre. A mensagem
 * serve para confirmar preço e estoque. `chave` é do kit: escolher duas vezes não duplica.
 */
export async function pedidoDaLista({ projetoId, empresaId, distribuidor, kit, chave, por = null }) {
  const p = await projetoDoPedido({ projetoId, empresaId })
  const requisitos = requisitosDoKit(p)
  const v = validarPedidoKit({ topologias: [kit.tipo], cidade: p.localizacao?.cidade, uf: p.localizacao?.estado }, requisitos)
  if (!v.ok) throw Object.assign(new ErroCotacao(422, 'PEDIDO_INCOMPLETO', v.erros[0]), { erros: v.erros })
  const filtro = { tipo: 'kit_fv', empresa_id: emp(empresaId), projeto_id: p._id, 'kit.chave': { $regex: `^${chave}(-\\d+)?$` } }
  for (let i = 0; i < 5; i++) {
    const ja = await CotacaoMaterial.find(filtro).lean()
    const viva = ja.find((c) => c.kit.estado !== 'cancelado')
    if (viva) return viva
    const numero = await proximoNumero(empresaId)
    const codigo = codigoDoKit(numero, 0)
    const agora = new Date()
    const equip = [kit.qtd_modulos && `${kit.qtd_modulos} módulos`, kit.marca_modulo, kit.modelo_modulo].filter(Boolean).join(' ')
    const inv = [kit.marca_inversor, kit.modelo_inversor].filter(Boolean).join(' ')
    try {
      return (await CotacaoMaterial.create({
        tipo: 'kit_fv', empresa_id: emp(empresaId), projeto_id: p._id,
        fornecedor: { fornecedor_id: distribuidor._id, nome: distribuidor.nome, whatsapp: distribuidor.whatsapp ?? null, email: distribuidor.email ?? null },
        token_hash: gerarToken().hash, expira_em: new Date(agora.getTime() + VALIDADE_DIAS * 86400000), criado_por: por,
        kit: {
          numero, codigo, chave: ja.length ? `${chave}-${ja.length}` : chave, grupo_id: p.proposta_grupo_id ?? null, requisitos, ...v.pedido,
          mensagem: `Olá! Quero confirmar preço, frete e estoque de um kit da sua lista. Pedido ${codigo}.\n`
            + `Kit ${kit.tipo === 'micro' ? 'microinversor' : 'string'} de ${kit.kwp.toLocaleString('pt-BR')} kWp${equip ? `: ${equip}` : ''}${inv ? ` + ${inv}` : ''}.\n`
            + `Entrega em ${v.pedido.cidade}/${v.pedido.uf}.`,
          estado: 'respondido', historico: [{ estado: 'respondido', em: agora, por }],
        },
      })).toObject()
    } catch (e) { if (e?.code !== 11000) throw e }
  }
  throw new ErroCotacao(409, 'TENTE_DE_NOVO', 'Outro toque chegou ao mesmo tempo. Tente de novo.')
}

/** Token novo para um pedido vivo. O link anterior para de valer na hora. */
export async function novoLinkDoKit({ projetoId, empresaId, cotacaoId }) {
  const p = await projetoDoPedido({ projetoId, empresaId })
  const { raw, hash } = gerarToken()
  const c = await CotacaoMaterial.findOneAndUpdate({ ...doProjeto(p, empresaId), _id: oid(cotacaoId), 'kit.estado': { $ne: 'cancelado' } },
    { $set: { token_hash: hash, expira_em: new Date(Date.now() + VALIDADE_DIAS * 86400000), revogado_em: null } }, { returnDocument: 'after' }).lean()
  if (!c) throw new ErroCotacao(404, 'COTACAO_NAO_ENCONTRADA', 'Pedido não encontrado ou cancelado.')
  return { envio: envioComLink(c, raw) }
}

/** Muda a situação de um pedido. Repetir a mesma situação não faz nada. */
export async function mudarEstadoDoKit({ projetoId, empresaId, cotacaoId, estado, por = null }) {
  const p = await projetoDoPedido({ projetoId, empresaId })
  const atuais = requisitosDoKit(p)
  const de = typeof estado === 'string' ? origensDoEstado(estado) : []
  if (!de.length) throw new ErroCotacao(400, 'ESTADO_INVALIDO', 'Situação desconhecida.')
  const filtro = { ...doProjeto(p, empresaId), _id: oid(cotacaoId) }
  const novo = await CotacaoMaterial.findOneAndUpdate({ ...filtro, 'kit.estado': { $in: de } }, {
    $set: { 'kit.estado': estado, ...(estado === 'cancelado' ? { revogado_em: new Date() } : {}) },
    $push: { 'kit.historico': { estado, em: new Date(), por } },
  }, { returnDocument: 'after' }).lean()
  if (novo) return { pedido: vistaPedido(novo, atuais) }
  const c = await CotacaoMaterial.findOne(filtro).lean()
  if (!c) throw new ErroCotacao(404, 'COTACAO_NAO_ENCONTRADA', 'Cotação não encontrada.')
  // Reabrir o WhatsApp de um pedido já enviado não volta a situação dele.
  if (c.kit.estado === estado || (estado === 'whatsapp_aberto' && destinosDoEstado(c.kit.estado).length)) return { pedido: vistaPedido(c, atuais) }
  throw new ErroCotacao(409, 'MUDANCA_INVALIDA', 'A situação deste pedido já mudou. Recarregue a página.')
}
