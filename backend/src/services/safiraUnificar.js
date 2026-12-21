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
