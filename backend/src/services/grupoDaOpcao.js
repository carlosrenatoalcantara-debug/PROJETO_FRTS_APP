/**
 * grupoDaOpcao.js — todo projeto com orçamento é uma OPÇÃO de um grupo (2026-12-05).
 *
 * Bug: o grupo de opções só nascia ao criar a 2ª opção. Projeto de opção
 * única ficava sem `proposta_grupo_id` — e envio, aceite, Situação, trilhas e
 * livro caixa dependem do grupo. A Proposta não via opção e mandava de volta
 * ao Orçamento, em laço.
 *
 * `garantirGrupo` converte o projeto em "Opção 01" de um grupo novo, SEM criar
 * irmã — a mesma conversão que `criarOpcaoFV` fazia na 1ª chamada. Atômica e
 * idempotente: só age se o grupo ainda está vazio.
 */
import mongoose from 'mongoose'
import { ProjetoFV } from '../models/ProjetoFV.js'

export const ROTULO_OPCAO_1 = 'Opção 01'

/**
 * @returns {Promise<{ grupo: ObjectId|null, convertido: boolean, motivo?: string }>}
 */
export async function garantirGrupo({ projetoId, empresaId }) {
  const filtro = { _id: projetoId, empresa_id: empresaId }
  const atual = await ProjetoFV.findOne(filtro, { proposta_grupo_id: 1, tipo_projeto: 1, excluido: 1 }).lean()
  if (!atual) return { grupo: null, convertido: false, motivo: 'NAO_ENCONTRADO' }
  if (atual.proposta_grupo_id) return { grupo: atual.proposta_grupo_id, convertido: false }
  if (atual.excluido) return { grupo: null, convertido: false, motivo: 'EXCLUIDO' }
  // Ampliação também precisa de proposta, envio e aceite: vira a Opção 01 do
  // próprio grupo, mas CONTINUA ampliação (motivo sugerido, sistema existente).
  // Opções concorrentes de ampliação seguem barradas em criarOpcaoFV.
  const ampliacao = atual.tipo_projeto === 'ampliacao'

  const grupo = new mongoose.Types.ObjectId()
  const r = await ProjetoFV.updateOne(
    { ...filtro, $or: [{ proposta_grupo_id: null }, { proposta_grupo_id: { $exists: false } }] },
    { $set: { proposta_grupo_id: grupo, ...(ampliacao ? {} : { tipo_projeto: 'opcao' }), opcao_numero: 1, opcao_rotulo: ROTULO_OPCAO_1 } },
  )
  if (r.modifiedCount) return { grupo, convertido: true }
  // Corrida: outra chamada converteu primeiro — vale o grupo dela.
  const depois = await ProjetoFV.findOne(filtro, { proposta_grupo_id: 1 }).lean()
  return { grupo: depois?.proposta_grupo_id ?? null, convertido: false }
}

export default garantirGrupo
