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
import { Material } from '../models/Material.js'
import { casarOrcamento } from '../dominio/cotacao/casarOrcamento.js'
import { gerarToken, hashToken, enviarEmail } from './mailService.js'
import { urlPublica } from '../config/origens.js'
import {
  ErroCotacao, itensDaLista, itensParaCotar, fornecedorValido, linkWhatsApp, textoPedido, aplicarResposta, aplicarOrcamento, quadroComparativo, PRECO_VALE_DIAS,
} from '../dominio/cotacao/cotacaoMaterial.js'

export const VALIDADE_DIAS = 15
const oid = (x) => (mongoose.Types.ObjectId.isValid(x) ? new mongoose.Types.ObjectId(String(x)) : null)
const emp = (e) => e ?? null
// Pedido de kit FV mora na mesma coleção e tem serviço próprio (cotacaoKitService).
const MATERIAL = { tipo: { $ne: 'kit_fv' } }

// ─── Fornecedores ───────────────────────────────────────────────────────────
const vistaFornecedor = (f) => ({ _id: String(f._id), nome: f.nome, contato: f.contato ?? null,
  whatsapp: f.whatsapp ?? null, email: f.email ?? null, ativo: f.ativo !== false })

export async function listarFornecedores(empresaId, { incluirInativos = false } = {}) {
  const filtro = { empresa_id: emp(empresaId), vende_material: { $ne: false }, ...(incluirInativos ? {} : { ativo: { $ne: false } }) }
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
  // Só distribuidor de kit até aqui: não aparece nesta lista, então passa a ser loja também.
  if (igual?.vende_material === false && igual.ativo !== false) {
    return vistaFornecedor(await Fornecedor.findOneAndUpdate({ _id: igual._id, empresa_id: emp(empresaId) },
      { $set: { ...Object.fromEntries(Object.entries(v).filter(([k, x]) => x !== null && k !== 'nome')), vende_material: true } }, { returnDocument: 'after' }).lean())
  }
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
  const todas = await CotacaoMaterial.find({ ...MATERIAL, projeto_id: projetoId, empresa_id: emp(empresaId) }).sort({ criado_em: 1 }).lean()
  const rev = await CongelamentoTecnico.findOne({ projeto_id: projetoId, marco: 'executivo_emitido' }).sort({ revisao: -1 }).select('revisao lista_material').lean()
  const vigentes = todas.filter((c) => c.revisao === rev?.revisao && !c.revogado_em)
  return {
    revisao: rev?.revisao ?? null,
    cotacoes: todas.map(vistaCotacao).reverse(),
    // Para escolher o que pedir; começa igual ao último pedido aberto desta revisão.
    itens: rev?.lista_material?.impedimento ? [] : itensDaLista(rev?.lista_material),
    ultimos_itens: vigentes.length ? vigentes.at(-1).itens.map(({ id, descricao, unidade, quantidade }) => ({ id, descricao, unidade, quantidade })) : null,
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
export async function pedirCotacoes({ projetoId, empresaId, fornecedorIds = [], escolha = null, enviarPorEmail = false, por = null }) {
  const ids = [...new Set((Array.isArray(fornecedorIds) ? fornecedorIds : []).map(String))].map(oid).filter(Boolean)
  if (!ids.length) throw new ErroCotacao(400, 'SEM_FORNECEDOR', 'Marque ao menos um fornecedor.')
  const projeto = await ProjetoFV.findOne({ _id: projetoId, empresa_id: emp(empresaId) }).select('_id').lean()
  if (!projeto) throw new ErroCotacao(404, 'PROJETO_NAO_ENCONTRADO', 'Projeto não encontrado.')
  const rev = await executivoVigente(projeto._id)
  if (rev.lista_material?.impedimento) throw new ErroCotacao(409, 'LISTA_IMPEDIDA', `A lista de material desta revisão está impedida: ${rev.lista_material.impedimento}`)
  const itens = itensParaCotar(rev.lista_material, escolha)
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
  const c = id && await CotacaoMaterial.findOneAndUpdate({ ...MATERIAL, _id: id, projeto_id: projetoId, revogado_em: null },
    { $set: { revogado_em: new Date() } }, { returnDocument: 'after' }).lean()
  if (!c) throw new ErroCotacao(404, 'COTACAO_NAO_ENCONTRADA', 'Cotação não encontrada ou já cancelada.')
  return vistaCotacao(c)
}

// ─── Orçamento anexado (PDF ou foto da loja) — 2027-01-02 ──────────────────
async function cotacaoDoProjeto({ projetoId, empresaId, cotacaoId }) {
  const c = oid(cotacaoId) && await CotacaoMaterial.findOne({ ...MATERIAL, _id: oid(cotacaoId), projeto_id: projetoId, empresa_id: emp(empresaId) }).lean()
  if (!c) throw new ErroCotacao(404, 'COTACAO_NAO_ENCONTRADA', 'Cotação não encontrada.')
  if (c.revogado_em) throw new ErroCotacao(409, 'COTACAO_CANCELADA', 'Este pedido de cotação foi cancelado. Peça de novo para anexar o orçamento.')
  return c
}

const semAcento = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')

/** Lê o arquivo e sugere o preço de cada item. NÃO grava: a pessoa confere. */
export async function lerOrcamentoDaLoja({ projetoId, empresaId, cotacaoId, buffer }) {
  const c = await cotacaoDoProjeto({ projetoId, empresaId, cotacaoId })
  const { lerArquivoOrcamento } = await import('./orcamentoLojaService.js')
  const lido = await lerArquivoOrcamento(buffer)
  const nome = semAcento(c.fornecedor?.nome)
  if (lido.loja && nome && !nome.includes(semAcento(lido.loja)) && !semAcento(lido.loja).includes(nome)) {
    lido.avisos.unshift(`Este orçamento parece ser da ${lido.loja}, e você está anexando na cotação da ${c.fornecedor.nome}.`)
  }
  if (lido.emitido_em && Date.now() - new Date(lido.emitido_em) > PRECO_VALE_DIAS * 86400000) {
    lido.avisos.unshift(`Este orçamento é de ${lido.emitido_em.split('-').reverse().join('/')}: tem mais de ${PRECO_VALE_DIAS} dias. Confirme o preço com a loja.`)
  }
  return { fornecedor: c.fornecedor?.nome ?? null, itens: c.itens, leitura: lido, sugestao: casarOrcamento(c.itens, lido.linhas),
    atual: (c.resposta?.precos ?? []).filter((p) => p.valor_unitario != null), frete_atual: c.resposta?.frete ?? null }
}

const UN_MATERIAL = { pç: 'un', pc: 'un', und: 'un', mt: 'm', barra: 'barra' }
const unidade = (u) => { const t = String(u ?? '').trim().toLowerCase(); return UN_MATERIAL[t] ?? t }

/** Preço por loja no Catálogo Mestre (serve FV e EV); a referência vira o mais barato com até 30 dias. */
async function atualizarCatalogo({ itens, resposta, fornecedor, empresaId, por }) {
  const data = resposta.orcamento?.emitido_em ?? resposta.respondido_em
  const atualizados = []; const fora = []
  for (const p of resposta.precos) {
    if (p.valor_unitario === null || p.alternativa) continue
    const it = itens.find((i) => i.id === p.id)
    const m = it.material_id && oid(it.material_id)
      ? await Material.findOne({ _id: oid(it.material_id), empresa_id: emp(empresaId) })
      : await Material.findOne({ empresa_id: emp(empresaId), descricao: it.descricao, status: 'ativo' })
    if (!m) { fora.push(`${it.descricao}: não está no catálogo`); continue }
    if (unidade(m.unidade) !== unidade(it.unidade)) { fora.push(`${it.descricao}: o catálogo usa "${m.unidade}" e o pedido "${it.unidade}"`); continue }
    const antes = m.precosLojas.find((x) => x.fornecedor === fornecedor)
    if (antes && antes.data > data) { fora.push(`${it.descricao}: o catálogo já tem preço mais novo desta loja`); continue }
    m.precosLojas = [...m.precosLojas.filter((x) => x.fornecedor !== fornecedor), { fornecedor, valor: p.valor_unitario, data }]
    const validos = m.precosLojas.filter((x) => Date.now() - x.data <= PRECO_VALE_DIAS * 86400000)
    if (validos.length) {
      const menor = validos.reduce((a, b) => (b.valor < a.valor ? b : a))
      m.precoReferencia = { valor: Math.round(menor.valor * 100) / 100, moeda: 'BRL', atualizadoEm: menor.data, atualizadoPor: por }
    } else fora.push(`${it.descricao}: preço com mais de ${PRECO_VALE_DIAS} dias, guardado só no histórico da loja`)
    await m.save()
    if (validos.length) atualizados.push(it.descricao)
  }
  return { atualizados, fora }
}

/** Grava o orçamento conferido pela pessoa. Diz o que a loja deixou de cotar. */
export async function confirmarOrcamento({ projetoId, empresaId, cotacaoId, corpo = {}, atualizarPrecos = false, por = null }) {
  const c = await cotacaoDoProjeto({ projetoId, empresaId, cotacaoId })
  const resposta = aplicarOrcamento(c.itens, corpo, por)
  await CotacaoMaterial.updateOne({ _id: c._id }, { $set: { resposta } })
  const catalogo = atualizarPrecos ? await atualizarCatalogo({ itens: c.itens, resposta, fornecedor: c.fornecedor.nome, empresaId, por }) : null
  const tem = new Set(resposta.precos.filter((p) => p.valor_unitario !== null && !p.alternativa).map((p) => p.id))
  return { faltaram: c.itens.filter((i) => !tem.has(i.id)).map((i) => i.descricao), catalogo }
}

/** A pessoa escolhe de qual loja comprar um item (`cotacaoId` null = voltar ao mais barato). */
export async function escolherLoja({ projetoId, empresaId, itemId, cotacaoId = null }) {
  const item = String(itemId ?? '')
  const alvo = cotacaoId ? await cotacaoDoProjeto({ projetoId, empresaId, cotacaoId }) : null
  if (alvo && !(alvo.resposta?.precos ?? []).some((p) => p.id === item && p.valor_unitario != null)) throw new ErroCotacao(409, 'SEM_PRECO', 'Esta loja não cotou este item.')
  const revisao = alvo?.revisao ?? (await executivoVigente(projetoId)).revisao
  await CotacaoMaterial.updateMany({ projeto_id: projetoId, empresa_id: emp(empresaId), revisao }, { $pull: { escolhidos: item } })
  if (alvo) await CotacaoMaterial.updateOne({ _id: alvo._id }, { $addToSet: { escolhidos: item } })
  return cotacoesDoProjeto({ projetoId, empresaId })
}

// ─── Link do fornecedor (sem login) ─────────────────────────────────────────
async function cotacaoVigente(token) {
  const c = await CotacaoMaterial.findOne({ ...MATERIAL, token_hash: hashToken(String(token ?? '').slice(0, 200)) }).lean()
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
    // O que a engenharia anotou do orçamento em papel não volta para o link da loja.
    resposta: c.resposta?.respondido_em ? { ...c.resposta, orcamento: undefined } : null,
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
