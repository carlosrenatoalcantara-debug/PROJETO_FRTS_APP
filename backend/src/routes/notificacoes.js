import { Router } from 'express'
import mongoose from 'mongoose'
import { Notificacao } from '../models/Notificacao.js'

/**
 * Sino — cada pessoa vê e marca só os PRÓPRIOS avisos, da própria organização.
 * Montado com exigirOrganizacao (login + tenant obrigatórios).
 */
const router = Router()

const ehId = (v) => typeof v === 'string' && /^[a-f0-9]{24}$/i.test(v)

function meuFiltro(req) {
  return { usuario_id: req.auth.id, empresa_id: req.auth.empresa_id }
}

function dbOk(res) {
  if (mongoose.connection.readyState === 1) return true
  res.status(503).json({ erro: 'MongoDB indisponível.', codigo: 'DB_OFFLINE' })
  return false
}

function exigirUsuario(req, res, next) {
  if (!ehId(String(req.auth?.id ?? ''))) return res.status(403).json({ erro: 'Sessão sem usuário.', codigo: 'SEM_USUARIO' })
  next()
}
router.use(exigirUsuario)

// GET /api/notificacoes?limite=20 — últimas + total não lidas
router.get('/', async (req, res) => {
  try {
    if (!dbOk(res)) return
    const limite = Math.min(Math.max(parseInt(req.query.limite, 10) || 20, 1), 50)
    const filtro = meuFiltro(req)
    const [itens, nao_lidas] = await Promise.all([
      Notificacao.find(filtro).sort({ createdAt: -1 }).limit(limite)
        .select('tipo titulo mensagem link projeto_id lida createdAt').lean(),
      Notificacao.countDocuments({ ...filtro, lida: false }),
    ])
    res.json({ itens, nao_lidas })
  } catch (err) {
    console.error('[notificacoes] GET:', err)
    res.status(500).json({ erro: 'Falha ao listar avisos.' })
  }
})

// POST /api/notificacoes/lidas — marca todas como lidas
router.post('/lidas', async (req, res) => {
  try {
    if (!dbOk(res)) return
    const r = await Notificacao.updateMany({ ...meuFiltro(req), lida: false }, { $set: { lida: true, lida_em: new Date() } })
    res.json({ sucesso: true, marcadas: r.modifiedCount ?? 0 })
  } catch (err) {
    console.error('[notificacoes] POST lidas:', err)
    res.status(500).json({ erro: 'Falha ao marcar avisos.' })
  }
})

// POST /api/notificacoes/:id/lida — marca uma (só se for minha)
router.post('/:id/lida', async (req, res) => {
  try {
    if (!dbOk(res)) return
    if (!ehId(req.params.id)) return res.status(400).json({ erro: 'id inválido' })
    const r = await Notificacao.updateOne({ _id: req.params.id, ...meuFiltro(req) }, { $set: { lida: true, lida_em: new Date() } })
    if (!r.matchedCount) return res.status(404).json({ erro: 'Aviso não encontrado.' })
    res.json({ sucesso: true })
  } catch (err) {
    console.error('[notificacoes] POST lida:', err)
    res.status(500).json({ erro: 'Falha ao marcar aviso.' })
  }
})

export default router
