/**
 * BaselineRepository.js — FV-DOM-001
 *
 * Acesso a dados do Aggregate Root Baseline. SEM update e SEM delete: a
 * baseline é imutável (M-2). O model também bloqueia atualização por hook, de
 * modo que a ausência aqui não é a única barreira.
 */
import { Baseline, BASELINE_VIGENTE } from '../models/Baseline.js'

export const BaselineRepository = {
  async create(dados) {
    const doc = new Baseline(dados)
    await doc.save()
    return doc
  },
  async findById(id) {
    return Baseline.findById(id)
  },
  /**
   * Baseline VIGENTE do projeto (≤ 1 por INV-BAS-3), como objeto plano. As
   * revogadas (aceite cancelado) ficam no histórico e não contam.
   */
  async acharPorProjeto(filtro) {
    return Baseline.findOne({ ...filtro, ...BASELINE_VIGENTE }).lean()
  },
  /**
   * Revoga — única escrita após a criação. Marca, não altera o conteúdo nem
   * apaga: o que foi contratado continua recuperável.
   */
  async revogar(id, { por = null, motivo = null, em = new Date() } = {}) {
    const doc = await Baseline.findById(id)
    if (!doc || doc.revogada) return doc
    doc.revogada = true
    doc.revogada_em = em
    doc.revogada_por = por
    doc.motivo_revogacao = motivo
    await doc.save()
    return doc
  },
  async acharPorOrcamento(filtro) {
    return Baseline.findOne(filtro).lean()
  },
}

export default BaselineRepository
