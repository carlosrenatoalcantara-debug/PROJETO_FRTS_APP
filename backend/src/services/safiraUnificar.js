/**
 * safiraUnificar.js — junta dois cadastros do mesmo equipamento.
 *
 * Ordem (idempotente: se cair no meio, rodar de novo termina o serviço):
 *   1. guarda a cópia integral do que sai (safira_unificacoes) — dá para refazer;
 *   2. troca a referência em todo documento que aponta para o que sai
 *      (projetos FV, EV, instalações, cotações, orçamentos, ativos);
 *   3. completa o que fica só com o que lhe falta;
 *   4. apaga o que sai.
 * `simular: true` faz só a conta e devolve o que aconteceria.
 */
import mongoose from 'mongoose'
import { Equipamento } from '../models/Equipamento.js'
import { planoUnificacao, reapontarIds } from '../dominio/safira/integridade.js'
import { revisoesDistintas } from '@fortesolar/fv-shared/inversores'
import { relacaoEntre } from '../dominio/equipamento/identidade.js'
import { ErroSafira } from './safiraService.js'
import { sugestaoParaOrfao, sugestaoParaInversorOrfao } from '../dominio/safira/orfaos.js'
import { projetoHistorico, CAMPOS_HISTORICO } from '../dominio/safira/projetoHistorico.js'

const Unificacao = mongoose.models.SafiraUnificacao || mongoose.model('SafiraUnificacao', new mongoose.Schema({
  manter_id: mongoose.Schema.Types.ObjectId,
  removido: mongoose.Schema.Types.Mixed,          // documento integral do cadastro apagado
  preenchidos: [String],
  conflitos: mongoose.Schema.Types.Mixed,
  referencias: mongoose.Schema.Types.Mixed,       // { colecao: nº de documentos }
  feita_por: String,
  feita_em: { type: Date, default: Date.now },
}, { collection: 'safira_unificacoes' }))

/** Onde procurar referências: coleção → caminhos (consulta por ponto atravessa arrays). */
const ONDE = [
  ['ProjetoFV', ['equipamentos.paineis', 'equipamentos.inversor', 'arranjos.paineis', 'arranjos.inversores', 'arranjos.baterias', 'arranjos.otimizadores', 'arranjos.configuracao_eletrica.micros']
    .flatMap((c) => [`${c}.equipamento_id`, `${c}.id`])],
  ['ProjetoEV', ['snapshot_carregador.equipamento_id']],
  ['Instalacao', ['geradores.inversor_ref', 'geradores.mppts.strings.composicao.modulo_ref', 'geradores.mppts.strings.otimizador_ref']],
  ['Cotacao', ['composicao.equipamento_ref']],
  ['Orcamento', ['itens.equipamento_ref']],
  ['AtivoEquipamento', ['equipamento_id']],
]
const ARQUIVO = { ProjetoFV: 'ProjetoFV', ProjetoEV: 'ProjetoEV', Instalacao: 'Instalacao', Cotacao: 'Cotacao', Orcamento: 'Orcamento', AtivoEquipamento: 'AtivoEquipamento' }

async function modelo(nome) {
  if (mongoose.models[nome]) return mongoose.models[nome]
  const m = await import(`../models/${ARQUIVO[nome]}.js`)
  return m[nome] ?? m.default ?? mongoose.models[nome]
}

const filtro = (caminhos, id) => ({ $or: caminhos.flatMap((c) => [{ [c]: new mongoose.Types.ObjectId(id) }, { [c]: String(id) }]) })

/** Documentos que apontam para `id`, por coleção (consulta direta, sem hooks). */
async function referencias(id) {
  const saida = []
  for (const [nome, caminhos] of ONDE) {
    const M = await modelo(nome)
    if (!M) continue
    const docs = await M.collection.find(filtro(caminhos, id)).toArray()
    saida.push({ nome, M, docs })
  }
  return saida
}

const oid = (s) => new mongoose.Types.ObjectId(s)

/**
 * @param {{ manterId: string, removerId: string, simular?: boolean, por?: string }} p
 */
export async function unificar({ manterId, removerId, simular = true, por = null }) {
  for (const x of [manterId, removerId]) {
    if (!mongoose.Types.ObjectId.isValid(x)) throw new ErroSafira('ID_INVALIDO', 'ID inválido.')
  }
  if (String(manterId) === String(removerId)) throw new ErroSafira('MESMO_CADASTRO', 'Escolha dois cadastros diferentes.')
  const [manter, remover] = await Promise.all([Equipamento.findById(manterId), Equipamento.findById(removerId).lean()])
  if (!manter || !remover) throw new ErroSafira('NAO_ENCONTRADA', 'Cadastro não encontrado (já foi unificado?).')
  if (manter.tipo !== remover.tipo) throw new ErroSafira('TIPOS_DIFERENTES', 'Os dois cadastros são de tipos diferentes.')
  if (!relacaoEntre(manter.toObject(), remover)) {
    throw new ErroSafira('NAO_SAO_O_MESMO', 'Esses dois cadastros não parecem o mesmo equipamento (fabricante ou modelo diferentes).')
  }

  // Mesmo nome, revisões com limites diferentes: são dois produtos para o projeto.
  if (revisoesDistintas(manter.especificacoes, remover.especificacoes)) {
    throw new ErroSafira('REVISOES_DISTINTAS', 'Os dois cadastros são revisões diferentes do mesmo modelo, com limites próprios. Não podem ser unificados.')
  }

  const plano = planoUnificacao(manter.toObject(), remover)
  const refs = await referencias(removerId)
  const contagem = Object.fromEntries(refs.filter((r) => r.docs.length).map((r) => [r.nome, r.docs.length]))
  const resumo = {
    manter: { _id: String(manter._id), fabricante: manter.fabricante, modelo: manter.modelo },
    remover: { _id: String(remover._id), fabricante: remover.fabricante, modelo: remover.modelo },
    preenchidos: plano.preenchidos, conflitos: plano.conflitos, referencias: contagem,
    projetos: refs.find((r) => r.nome === 'ProjetoFV')?.docs.map((d) => d.nome).filter(Boolean).slice(0, 10) ?? [],
  }
  if (simular) return { simulado: true, ...resumo }

  await Unificacao.create({
    manter_id: manter._id, removido: remover, preenchidos: plano.preenchidos,
    conflitos: plano.conflitos, referencias: contagem, feita_por: por,
  })
  for (const { M, docs } of refs) {
    for (const d of docs) {
      const r = reapontarIds(d, removerId, manterId, oid)
      if (!r.trocas) continue
      const $set = Object.fromEntries(r.raizesAlteradas.map((k) => [k, r.doc[k]]))
      await M.collection.updateOne({ _id: d._id }, { $set })
    }
  }
  manter.especificacoes = plano.especificacoes
  manter.markModified('especificacoes')
  for (const [k, v] of Object.entries(plano.raiz)) { manter[k] = v; manter.markModified(k) }
  if (plano.fabricante) manter.fabricante = plano.fabricante
  if (plano.preenchidos.length) {
    const fd = { ...(manter.fonte_dados && typeof manter.fonte_dados === 'object' ? manter.fonte_dados : {}) }
    const em = new Date().toISOString()
    for (const k of plano.preenchidos) fd[k] = { fonte: 'unificacao', de_cadastro: String(remover._id), em, aprovado_por: por }
    manter.fonte_dados = fd
    manter.markModified('fonte_dados')
  }
  await manter.save()

  // Só apaga se nada mais aponta para ele.
  const sobrou = (await referencias(removerId)).reduce((n, r) => n + r.docs.length, 0)
  if (sobrou) throw new ErroSafira('REFERENCIA_RESTANTE', `Ainda há ${sobrou} documento(s) apontando para o cadastro que sairia; nada foi apagado.`)
  await Equipamento.deleteOne({ _id: remover._id })
  return { simulado: false, ...resumo }
}

// ─── Placas órfãs dos projetos (2026-12-22) ──────────────────────────────────

const Religacao = mongoose.models.SafiraReligacao || mongoose.model('SafiraReligacao', new mongoose.Schema({
  de_id: String, para_id: mongoose.Schema.Types.ObjectId, referencias: mongoose.Schema.Types.Mixed,
  feita_por: String, feita_em: { type: Date, default: Date.now },
}, { collection: 'safira_religacoes' }))

/**
 * Placas de projeto que apontam para um cadastro que não existe mais, agrupadas
 * pelo id que sumiu, com a sugestão do catálogo. Só leitura. `historico`: nenhum
 * projeto de verdade usa, só o arquivo do SolarMarket.
 */
export async function listarOrfaos({ tipo = 'modulo' } = {}) {
  const inversor = tipo === 'inversor'
  const M = await modelo('ProjetoFV')
  const projetos = await M.collection.find({ excluido: { $ne: true } }, { projection: inversor
    ? { nome: 1, 'equipamentos.inversor': 1, 'arranjos.inversores': 1, 'arranjos.configuracao_eletrica.micros': 1, ...CAMPOS_HISTORICO }
    : { nome: 1, 'equipamentos.paineis': 1, 'arranjos.paineis': 1, ...CAMPOS_HISTORICO } }).toArray()
  const catalogo = await Equipamento.find({ tipo: inversor ? 'inversor' : 'modulo', ativo: { $ne: false } })
    .select('fabricante modelo especificacoes.potencia_wp especificacoes.potencia_kw utilizavel_em_projeto').lean()
  const existe = new Set((await Equipamento.find({}).select('_id').lean()).map((e) => String(e._id)))
  const grupos = new Map()
  for (const p of projetos) {
    const historico = projetoHistorico(p)
    const itens = inversor
      ? [p.equipamentos?.inversor, ...(p.arranjos ?? []).flatMap((a) => [...(a?.inversores ?? []), ...(a?.configuracao_eletrica?.micros ?? [])])].filter(Boolean)
      : [...(p.equipamentos?.paineis ?? []), ...(p.arranjos ?? []).flatMap((a) => a?.paineis ?? [])]
    for (const it of itens) {
      const id = it?.equipamento_id ? String(it.equipamento_id) : null
      if (!id || existe.has(id)) continue
      const g = grupos.get(id) ?? { id, marca: it.marca ?? it.fabricante ?? null, modelo: it.modelo ?? null, potencia_w: it.potencia_w ?? null, projetos: new Set(), historico: true }
      g.historico &&= historico
      g.projetos.add(String(p._id))
      grupos.set(id, g)
    }
  }
  return [...grupos.values()].map((g) => {
    const s = inversor ? sugestaoParaInversorOrfao(g, catalogo) : sugestaoParaOrfao(g, catalogo)
    return {
      id: g.id, marca: g.marca, modelo: g.modelo, potencia_w: g.potencia_w, projetos: g.projetos.size, historico: g.historico,
      sugestao: s.equipamento ? { _id: String(s.equipamento._id), fabricante: s.equipamento.fabricante, modelo: s.equipamento.modelo,
        potencia_wp: s.equipamento.especificacoes?.potencia_wp ?? null, potencia_kw: s.equipamento.especificacoes?.potencia_kw ?? null, utilizavel: !!s.equipamento.utilizavel_em_projeto } : null,
      nivel: s.nivel, candidatos: s.candidatos ?? null,
    }
  }).sort((a, b) => b.projetos - a.projetos)
}

/**
 * Religa a placa órfã ao cadastro do catálogo: troca só o `equipamento_id` (e o
 * `id` igual a ele) nos documentos que apontam para o id que sumiu. Sem
 * `confirmar`, só conta. O id de origem não pode existir no catálogo — para
 * dois cadastros existentes, o caminho é Unificar.
 */
export async function religar({ deId, paraId, simular = true, por = null }) {
  if (!mongoose.Types.ObjectId.isValid(deId) || !mongoose.Types.ObjectId.isValid(paraId)) throw new ErroSafira('ID_INVALIDO', 'ID inválido.')
  if (await Equipamento.exists({ _id: deId })) throw new ErroSafira('NAO_E_ORFAO', 'Esse cadastro existe no catálogo: para juntar dois cadastros, use Unificar.')
  const para = await Equipamento.findById(paraId).select('tipo fabricante modelo').lean()
  if (!para) throw new ErroSafira('NAO_ENCONTRADA', 'O cadastro de destino não existe.')
  const refs = await referencias(deId)
  const contagem = Object.fromEntries(refs.filter((r) => r.docs.length).map((r) => [r.nome, r.docs.length]))
  const resumo = { de: String(deId), para: { _id: String(para._id), fabricante: para.fabricante, modelo: para.modelo }, referencias: contagem }
  if (simular) return { simulado: true, ...resumo }
  await Religacao.create({ de_id: String(deId), para_id: para._id, referencias: contagem, feita_por: por })
  let trocados = 0
  for (const { M, docs } of refs) {
    for (const d of docs) {
      const r = reapontarIds(d, deId, paraId, oid)
      if (!r.trocas) continue
      await M.collection.updateOne({ _id: d._id }, { $set: Object.fromEntries(r.raizesAlteradas.map((k) => [k, r.doc[k]])) })
      trocados++
    }
  }
  return { simulado: false, trocados, ...resumo }
}

/**
 * Cadastros do catálogo para religar um órfão escolhido à mão (2026-12-31:
 * "SOLIS 50K" sem código — o certo existe no catálogo com outro nome). Busca
 * por trechos do texto (marca, modelo, potência) em fabricante + modelo.
 */
export async function catalogoParaReligar({ tipo = 'modulo', q = '' } = {}) {
  const partes = String(q ?? '').toUpperCase().split(/[^A-Z0-9.]+/).map((x) => x.replace(/[^A-Z0-9]/g, '')).filter((x) => x.length >= 2).slice(0, 5)
  if (!partes.length) return []
  const lista = await Equipamento.find({ tipo: tipo === 'inversor' ? 'inversor' : 'modulo', ativo: { $ne: false } })
    .select('fabricante modelo especificacoes.potencia_wp especificacoes.potencia_kw utilizavel_em_projeto').lean()
  const chave = (e) => `${e.fabricante ?? ''} ${e.modelo ?? ''}`.toUpperCase().replace(/[^A-Z0-9]/g, '')
  return lista.filter((e) => partes.every((p) => chave(e).includes(p)))
    .slice(0, 30)
    .map((e) => ({ _id: String(e._id), fabricante: e.fabricante, modelo: e.modelo,
      potencia_wp: e.especificacoes?.potencia_wp ?? null, potencia_kw: e.especificacoes?.potencia_kw ?? null, utilizavel: !!e.utilizavel_em_projeto }))
}
