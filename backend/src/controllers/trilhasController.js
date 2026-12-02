/**
 * trilhasController.js — trilhas paralelas depois do aceite (2026-12-01).
 *
 *   GET /api/projetos-fv/:id/trilhas                 — definições + estado
 *   PUT /api/projetos-fv/:id/trilhas/:trilha/:passo  — marca/desmarca { feito, data?, observacao? }
 *
 * A permissão por bloco (financeiro, fv.homologacao, fv.engenharia) é cobrada
 * antes, pelo protegerProjetosFV (services/rbacRotas.js). Aqui só a regra:
 * as trilhas existem apenas na opção ACEITA.
 */
import mongoose from 'mongoose'
import { ProjetoFV } from '../models/ProjetoFV.js'
import User from '../models/User.js'
import { aplicarEscopo } from '../dominio/tenancy/index.js'
import { TRILHAS, validarMarcacao, aplicarMarcacao, situacaoDasTrilhas } from '../dominio/trilhas/trilhasExecucao.js'

function semBanco(res) {
  if (mongoose.connection.readyState === 1) return false
  res.status(503).json({ erro: 'MongoDB indisponível.', codigo: 'DB_OFFLINE' })
  return true
}

const CAMPOS = { trilhas_execucao: 1, proposta_aceite: 1, proposta_grupo_id: 1 }

function resposta(projeto) {
  const liberado = projeto?.proposta_aceite?.aceita === true
  return {
    sucesso: true,
    liberado,
    motivo: liberado ? null : 'As trilhas abrem depois do aceite da proposta, só na opção aceita.',
    trilhas: situacaoDasTrilhas(projeto?.trilhas_execucao),
  }
}

export async function obterTrilhas(req, res) {
  try {
    if (semBanco(res)) return
    const projeto = await ProjetoFV.findOne(
      aplicarEscopo({ _id: req.params.id }, req, { contexto: 'projetoFV' }), CAMPOS).lean()
    if (!projeto) return res.status(404).json({ mensagem: 'Projeto não encontrado' })
    res.json(resposta(projeto))
  } catch (err) {
    console.error('❌ Erro ao ler trilhas:', err)
    res.status(500).json({ erro: err.message })
  }
}

export async function marcarPassoDaTrilha(req, res) {
  try {
    if (semBanco(res)) return
    const { trilha, passo } = req.params
    const agora = new Date()
    const v = validarMarcacao({ trilha, passo, feito: req.body?.feito, data: req.body?.data ?? null, agora })
    if (!v.ok) return res.status(400).json({ erro: v.erro, codigo: 'MARCACAO_INVALIDA' })

    const filtro = aplicarEscopo({ _id: req.params.id }, req, { contexto: 'projetoFV' })
    const projeto = await ProjetoFV.findOne(filtro, CAMPOS).lean()
    if (!projeto) return res.status(404).json({ mensagem: 'Projeto não encontrado' })
    if (projeto.proposta_aceite?.aceita !== true) {
      return res.status(409).json({ erro: 'Só a opção aceita tem trilhas.', codigo: 'TRILHAS_FECHADAS' })
    }

    const por = req.auth?.id || req.auth?.email || null
    let porNome = req.auth?.nome || null
    if (!porNome && req.auth?.id && mongoose.isValidObjectId(req.auth.id)) {
      const u = await User.findById(req.auth.id, { nome: 1, email: 1 }).lean().catch(() => null)
      porNome = u?.nome || u?.email || null
    }
    const observacao = typeof req.body?.observacao === 'string' ? req.body.observacao.trim().slice(0, 500) || null : null

    const { estado, evento } = aplicarMarcacao(projeto.trilhas_execucao, {
      trilha, passo, feito: req.body.feito, data: v.data, por, porNome, observacao, agora,
    })
    const atualizado = await ProjetoFV.findOneAndUpdate(
      filtro,
      { $set: { [`trilhas_execucao.${trilha}`]: estado[trilha] }, $push: { trilhas_historico: { $each: [evento], $slice: -500 } } },
      { returnDocument: 'after', projection: CAMPOS },
    ).lean()
    res.json(resposta(atualizado))
  } catch (err) {
    console.error('❌ Erro ao marcar passo da trilha:', err)
    res.status(500).json({ erro: err.message })
  }
}

export { TRILHAS }
