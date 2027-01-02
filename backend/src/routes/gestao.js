import { Router } from 'express'
import { aplicarEscopo, exigirTenant } from '../dominio/tenancy/index.js'   // Fase 0.5 — M-4
import mongoose from 'mongoose'
import User from '../models/User.js'
import { Empresa } from '../models/Empresa.js'
import { Tecnico } from '../models/Tecnico.js'
import { Vendedor } from '../models/Vendedor.js'
import { MATRIZ_RBAC, PERFIS, MODULOS, ACOES, LABEL_PERFIL } from '../services/rbac.js'
import { AuditLog } from '../models/AuditLog.js'
import { calcularDelta, filtroEmailUnico } from '../utils/gestaoDelta.js'
import { invalidarCacheAtivo } from '../security/auth-middleware.js'
import { invalidarCachePermissoes } from '../middleware/rbacMiddleware.js'
import {
  CATALOGO_BLOCOS, padraoDoPerfil, permissoesEfetivas, ajustesMinimos, sanitizarAjustes,
} from '../services/rbacBlocos.js'
// P0-AUTH-MAIL-01
import { gerarToken, enviarEmail, smtpConfigurado, verificarTransporte } from '../services/mailService.js'
import { templateConvite, templateReset } from '../services/emailTemplates.js'
import { podeDisparar, registrarDisparo } from '../services/mailRateLimit.js'

// FV-INFRA-058: origem pública pela fonte única (resolvida na chamada).
import { urlPublica } from '../config/origens.js'
import { ipDoCliente } from '../security/ipDoCliente.js'
// Perfis autorizados a disparar reset/convite
const PERFIS_GESTAO_ACESSO = ['admin', 'administrador', 'diretor']

// S8.3.1: auditoria inteligente (delta, não o objeto inteiro)
async function auditarDelta(req, evento, alvo, delta) {
  try {
    if (mongoose.connection.readyState !== 1) return
    await AuditLog.create({
      timestamp: new Date(), usuario: req.auth?.id || req.auth?.email || 'anonymous',
      perfil: req.auth?.perfil || null, empresa: req.auth?.empresa_id || null,
      modulo: 'configuracoes', acao: evento, metodo: 'EVENT',
      path: `${alvo} ${JSON.stringify(delta).slice(0, 300)}`, status: 200,
      ip: ipDoCliente(req),
    })
  } catch { /* silencioso */ }
}

/**
 * Rotas de gestão corporativa (S7.2) — usuários, empresas, técnicos, vendedores
 * e a matriz RBAC. Additive; não toca em autenticação. Auditoria via auditLogger
 * global (middleware já montado no server).
 */
const router = Router()

function _dbOk(res) {
  if (mongoose.connection.readyState !== 1) {
    res.status(503).json({ erro: 'MongoDB indisponível.', codigo: 'DB_OFFLINE' })
    return false
  }
  return true
}

// Gera um CRUD genérico para um Model. `selecionar` opcional p/ ocultar campos.
// `evento` (S8.3.1) → nome do evento de auditoria de edição.
function crud(model, { selecionar = null, ordenar = { createdAt: -1 }, evento = 'EDITADO' } = {}) {
  return {
    listar: async (req, res) => {
      try {
        if (!_dbOk(res)) return
        const filtro = req.query.empresa_id ? { empresa_id: req.query.empresa_id } : {}
        let q = model.find(filtro).sort(ordenar)
        if (selecionar) q = q.select(selecionar)
        res.json({ sucesso: true, itens: await q })
      } catch (e) { res.status(500).json({ erro: e.message }) }
    },
    criar: async (req, res) => {
      try {
        if (!_dbOk(res)) return
        const doc = await model.create(req.body || {})
        res.status(201).json({ sucesso: true, item: doc })
      } catch (e) { res.status(400).json({ erro: e.message }) }
    },
    atualizar: async (req, res) => {
      try {
        if (!_dbOk(res)) return
        const { id } = req.params
        if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ erro: 'ID inválido' })
        const antes = await model.findById(id).lean()
        if (!antes) return res.status(404).json({ erro: 'Não encontrado' })
        const delta = calcularDelta(antes, req.body || {})
        const doc = await model.findByIdAndUpdate(id, { $set: req.body || {} }, { new: true, runValidators: true })
        if (Object.keys(delta).length) {
          await auditarDelta(req, evento, `${antes.nome || id}`, delta)
          if (delta.ativo) await auditarDelta(req, 'STATUS_ALTERADO', `${antes.nome || id}`, { ativo: delta.ativo })
        }
        res.json({ sucesso: true, item: doc, alteracoes: delta })
      } catch (e) { res.status(400).json({ erro: e.message }) }
    },
    remover: async (req, res) => {
      try {
        if (!_dbOk(res)) return
        const { id } = req.params
        if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ erro: 'ID inválido' })
        // Soft-delete: marca ativo=false (preserva referências em projetos/integridade histórica)
        const doc = await model.findByIdAndUpdate(id, { $set: { ativo: false } }, { new: true })
        if (!doc) return res.status(404).json({ erro: 'Não encontrado' })
        await auditarDelta(req, 'STATUS_ALTERADO', `${doc.nome || id}`, { ativo: { antes: true, depois: false } })
        res.json({ sucesso: true, item: doc })
      } catch (e) { res.status(500).json({ erro: e.message }) }
    },
  }
}

// ── Matriz RBAC ─────────────────────────────────────────────────────────────
router.get('/rbac/matriz', (_req, res) => {
  res.json({ sucesso: true, perfis: PERFIS, modulos: MODULOS, acoes: ACOES, labels: LABEL_PERFIL, matriz: MATRIZ_RBAC })
})

// ── Usuários (senha tratada só na criação; oculta hash) ───────────────────────
const usuarios = crud(User, { selecionar: '-senha_hash', evento: 'USUARIO_EDITADO' })
router.get('/usuarios', usuarios.listar)
router.post('/usuarios', async (req, res) => {
  try {
    if (!_dbOk(res)) return
    const { nome, email, perfil, telefone, cargo, empresa_id, senha } = req.body || {}
    if (!nome || !email) return res.status(400).json({ erro: 'nome e email são obrigatórios' })
    // S8.3.1: e-mail único — EXCEÇÃO DELIBERADA A M-4: a unicidade de e-mail é
    // GLOBAL porque o login acontece ANTES de haver tenant resolvido. Escopar por
    // organização permitiria dois usuários com o mesmo e-mail e tornaria o login ambíguo.
    if (await User.findOne({ email: String(email).toLowerCase() })) return res.status(409).json({ erro: 'E-mail já cadastrado' })
    // M-4: empresa_id vem do TOKEN, nunca do body — impede criar usuário em outra organização.
    const doc = await User.create({
      nome, email, perfil: perfil || 'visualizador', telefone, cargo, empresa_id: exigirTenant(req, 'gestao.criarUser'),
      senha_hash: senha || Math.random().toString(36).slice(2) + 'A1!',
    })
    res.status(201).json({ sucesso: true, item: doc })   // toJSON remove senha_hash
  } catch (e) { res.status(400).json({ erro: e.message }) }
})
// S8.3.1: PUT custom — e-mail único EXCLUINDO o próprio usuário + delta audit
router.put('/usuarios/:id', async (req, res) => {
  try {
    if (!_dbOk(res)) return
    const { id } = req.params
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ erro: 'ID inválido' })
    const antes = await User.findOne(aplicarEscopo({ _id: id }, req, { contexto: 'gestao.user' })).lean()
    if (!antes) return res.status(404).json({ erro: 'Não encontrado' })

    const { nome, email, telefone, cargo, perfil, ativo } = req.body || {}
    if (email && String(email).toLowerCase() !== String(antes.email).toLowerCase()) {
      const dup = await User.findOne(filtroEmailUnico(email, id))
      if (dup) return res.status(409).json({ erro: 'E-mail já cadastrado em outro usuário' })
    }
    const mudancas = {}
    for (const [k, v] of Object.entries({ nome, email, telefone, cargo, perfil, ativo })) if (v !== undefined) mudancas[k] = v
    const delta = calcularDelta(antes, mudancas)
    // Perfil e ativo mudam permissões: exigem "administrar" em Configurações
    // e não podem deixar a empresa sem administrador.
    if (delta.perfil || delta.ativo) {
      if (req.permissoes && req.permissoes.configuracoes !== 'administrar') {
        return res.status(403).json({ erro: 'Mudar perfil ou ativar/desativar exige "administrar" em Configurações.', codigo: 'RBAC_NEGADO' })
      }
      const todos = await User.find(aplicarEscopo({}, req, { contexto: 'gestao.user' }))
        .select('perfil ativo permissoes_blocos').lean()
      const simulado = todos.map((u) => (String(u._id) === String(id) ? { ...u, ...mudancas } : u))
      if (administradores(todos).length > 0 && administradores(simulado).length === 0) {
        return res.status(409).json({
          erro: 'Não é possível: ficaria sem ninguém com "administrar" em Configurações.',
          codigo: 'ULTIMO_ADMINISTRADOR',
        })
      }
    }
    const doc = await User.findOneAndUpdate(aplicarEscopo({ _id: id }, req, { contexto: 'gestao.user' }), { $set: mudancas }, { new: true, runValidators: true }).select('-senha_hash')
    if (Object.keys(delta).length) await auditarDelta(req, 'USUARIO_EDITADO', antes.nome || id, delta)
    if (delta.ativo) await auditarDelta(req, 'STATUS_ALTERADO', antes.nome || id, { ativo: delta.ativo })
    if (delta.ativo) invalidarCacheAtivo(id)   // desativação vale na hora, não em 60 s
    if (delta.perfil || delta.ativo) invalidarCachePermissoes(id)   // novo perfil vale na hora
    res.json({ sucesso: true, item: doc, alteracoes: delta })
  } catch (e) { res.status(400).json({ erro: e.message }) }
})
// Limpa o cache de "ativo" DEPOIS de gravar (antes, uma chamada no meio recolocaria "ativo" por 60 s).
router.delete('/usuarios/:id', (req, res, next) => { res.on('finish', () => invalidarCacheAtivo(req.params.id)); next() }, usuarios.remover)

// ── Permissões por PESSOA e por BLOCO (2026-12-01) ────────────────────────
// Montadas sob `/permissoes`: o server.js exige `administrar` em Configurações.

/** Quem tem Configurações = administrar (e está ativo) depois do ajuste. */
function administradores(usuarios) {
  return usuarios.filter((u) => u.ativo !== false
    && permissoesEfetivas(u.perfil, u.permissoes_blocos).configuracoes === 'administrar')
}

// GET /api/gestao/permissoes — a matriz: blocos e, por pessoa, padrão/ajustes/efetivas.
router.get('/permissoes', async (req, res) => {
  try {
    if (!_dbOk(res)) return
    const usuarios = await User.find(aplicarEscopo({}, req, { contexto: 'gestao.permissoes' }))
      .select('nome email perfil cargo ativo permissoes_blocos').sort({ nome: 1 }).lean()
    res.json({
      sucesso: true,
      blocos: CATALOGO_BLOCOS,
      pessoas: usuarios.map((u) => ({
        _id: u._id, nome: u.nome, email: u.email, perfil: u.perfil, cargo: u.cargo ?? null, ativo: u.ativo !== false,
        padrao: padraoDoPerfil(u.perfil),
        ajustes: sanitizarAjustes(u.permissoes_blocos),
        efetivas: permissoesEfetivas(u.perfil, u.permissoes_blocos),
      })),
    })
  } catch (e) { res.status(500).json({ erro: e.message }) }
})

// PUT /api/gestao/permissoes/:id — body { efetivas } (níveis desejados por bloco).
// Grava só o que difere do padrão do perfil; audita cada bloco que mudou;
// recusa tirar o último administrador de Configurações.
router.put('/permissoes/:id', async (req, res) => {
  try {
    if (!_dbOk(res)) return
    const { id } = req.params
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ erro: 'ID inválido' })
    const desejadas = req.body?.efetivas
    if (!desejadas || typeof desejadas !== 'object') return res.status(400).json({ erro: 'Informe `efetivas`.' })

    const usuarios = await User.find(aplicarEscopo({}, req, { contexto: 'gestao.permissoes' }))
      .select('nome perfil ativo permissoes_blocos').lean()
    const alvo = usuarios.find((u) => String(u._id) === String(id))
    if (!alvo) return res.status(404).json({ erro: 'Não encontrado' })

    const antes = permissoesEfetivas(alvo.perfil, alvo.permissoes_blocos)
    const ajustes = ajustesMinimos(alvo.perfil, { ...antes, ...desejadas })
    const depois = permissoesEfetivas(alvo.perfil, ajustes)

    const simulado = usuarios.map((u) => (String(u._id) === String(id) ? { ...u, permissoes_blocos: ajustes } : u))
    if (administradores(usuarios).length > 0 && administradores(simulado).length === 0) {
      return res.status(409).json({
        erro: 'Não é possível: ficaria sem ninguém com "administrar" em Configurações (equipe e permissões).',
        codigo: 'ULTIMO_ADMINISTRADOR',
      })
    }

    await User.updateOne(aplicarEscopo({ _id: id }, req, { contexto: 'gestao.permissoes' }),
      { $set: { permissoes_blocos: ajustes } })
    invalidarCachePermissoes(id)

    const delta = {}
    for (const c of Object.keys(depois)) if (antes[c] !== depois[c]) delta[c] = { de: antes[c], para: depois[c] }
    if (Object.keys(delta).length) await auditarDelta(req, 'PERMISSAO_ALTERADA', alvo.nome || id, delta)
    res.json({ sucesso: true, efetivas: depois, ajustes, alteracoes: delta })
  } catch (e) { res.status(400).json({ erro: e.message }) }
})

// ── P0-AUTH-MAIL-01: Reset de senha / Reenvio de convite ──────────────────────
// POST /api/gestao/usuarios/:id/reset-password
// Gera token expirável, invalida o token anterior, audita e dispara o e-mail via Zoho.
// Só perfis Admin/Diretor. Rate-limited por usuário.
router.post('/usuarios/:id/reset-password', async (req, res) => {
  try {
    if (!_dbOk(res)) return
    const { id } = req.params
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ erro: 'ID inválido' })

    // Autorização: apenas Admin/Diretor (defesa em profundidade além do protegerModulo)
    const perfilSolicitante = (req.auth?.perfil || '').toLowerCase()
    if (perfilSolicitante && !PERFIS_GESTAO_ACESSO.includes(perfilSolicitante)) {
      return res.status(403).json({ erro: 'Apenas Admin/Diretor podem redefinir acesso de usuários.' })
    }

    const user = await User.findOne(aplicarEscopo({ _id: id }, req, { contexto: 'gestao.user' }))
    if (!user) return res.status(404).json({ erro: 'Usuário não encontrado' })

    // Rate-limit por usuário-alvo
    const rl = podeDisparar(id)
    if (!rl.ok) return res.status(429).json({ erro: rl.motivo, retry_em_s: rl.retry_em_s })

    // Tipo: convite (primeiro acesso, 24h) se nunca logou; senão reset (uso único, 30min)
    const tipo = req.body?.tipo === 'convite' || (!user.ultimo_login)
      ? 'convite' : 'reset'
    const validadeMs = tipo === 'convite' ? 24 * 60 * 60 * 1000 : 30 * 60 * 1000

    // Gera token novo → INVALIDA automaticamente qualquer token anterior (sobrescreve hash)
    const { raw, hash } = gerarToken()
    user.reset_token_hash   = hash
    user.reset_token_expira = new Date(Date.now() + validadeMs)
    user.reset_token_usado  = false
    user.reset_token_tipo   = tipo
    await user.save()   // não altera senha_hash (não foi modificado) → senha atual segue válida até a redefinição

    const link = urlPublica(`/redefinir-senha?token=${raw}`)
    const tpl = tipo === 'convite'
      ? templateConvite({ nome: user.nome, link, validadeHoras: 24 })
      : templateReset({ nome: user.nome, link, validadeMinutos: 30 })

    let envio
    try {
      envio = await enviarEmail({ to: user.email, subject: tpl.subject, html: tpl.html })
    } catch (e) {
      envio = { enviado: false, motivo: e.message }
    }

    registrarDisparo(id)

    // Auditoria persistente (FASE 3)
    await auditarDelta(req, tipo === 'convite' ? 'CONVITE_ENVIADO' : 'RESET_SENHA_ENVIADO',
      user.nome || user.email,
      { para: user.email, tipo, enviado: envio.enviado, expira_em: user.reset_token_expira, por: req.auth?.email || req.auth?.id || 'sistema' })

    res.json({
      sucesso: true,
      tipo,
      enviado: envio.enviado,
      smtp_configurado: smtpConfigurado(),
      expira_em: user.reset_token_expira,
      ...(envio.enviado ? {} : { aviso: envio.motivo || 'E-mail não enviado (SMTP não configurado).' }),
    })
  } catch (e) {
    res.status(500).json({ erro: e.message })
  }
})

// GET /api/gestao/smtp/verificar — teste de handshake SMTP (não envia e-mail)
router.get('/smtp/verificar', async (_req, res) => {
  const r = await verificarTransporte()
  res.status(r.ok ? 200 : 503).json(r)
})

// ── Empresas (multiempresa) ───────────────────────────────────────────────────
const empresas = crud(Empresa, { evento: 'EMPRESA_EDITADA' })
router.get('/empresas', empresas.listar)
router.post('/empresas', empresas.criar)
router.put('/empresas/:id', empresas.atualizar)
router.delete('/empresas/:id', empresas.remover)

// ── Técnicos ────────────────────────────────────────────────────────────────
const tecnicos = crud(Tecnico, { selecionar: '-assinatura', evento: 'TECNICO_EDITADO' })
router.get('/tecnicos', tecnicos.listar)
router.post('/tecnicos', tecnicos.criar)
router.put('/tecnicos/:id', tecnicos.atualizar)
router.delete('/tecnicos/:id', tecnicos.remover)

// ── Vendedores ────────────────────────────────────────────────────────────────
const vendedores = crud(Vendedor, { evento: 'VENDEDOR_EDITADO' })
router.get('/vendedores', vendedores.listar)
router.post('/vendedores', vendedores.criar)
router.put('/vendedores/:id', vendedores.atualizar)
router.delete('/vendedores/:id', vendedores.remover)

export default router
