/**
 * rbacMiddleware.js — Fase 0.5 (Migração Arquitetural) · ADR-021 M-4
 *
 * Enforcement FAIL-CLOSED:
 *   - decodificarUsuario: lê o JWT e popula req.auth. Não rejeita (a rejeição é
 *     responsabilidade dos guards, que sabem o que a rota exige).
 *   - protegerModulo / verificarPermissao / verificarPerfil: exigem autenticação.
 *     Requisição anônima é REJEITADA (401).
 *   - exigirOrganizacao: exige tenant resolvido no token (403 sem ele).
 *
 * ── MUDANÇA DE COMPORTAMENTO (deliberada) ──────────────────────────────────
 * O comportamento anterior era fail-open ("compat legada"): requisição sem JWT
 * atravessava todos os guards. Isso violava M-4 — qualquer chamada anônima
 * acessava dados de qualquer organização.
 *
 * Tokens sem `empresa_id` passam a ser rejeitados. Compatibilidade com tokens
 * legados NÃO é implementada aqui — dados e credenciais legados são
 * responsabilidade do LME, nunca do Core.
 */
import JWTService from '../security/jwt.js'
import { pode, normalizarPerfil } from '../services/rbac.js'
import { permissoesEfetivas, podeBloco, podeEmAlgum, CHAVES_BLOCOS } from '../services/rbacBlocos.js'
import { classificarProjetosFV, classificarProjetosEV, acaoDoMetodo } from '../services/rbacRotas.js'

const jwt = new JWTService()

/** Popula req.auth a partir do JWT. Não rejeita — quem rejeita são os guards. */
export function decodificarUsuario(req, _res, next) {
  try {
    const token = jwt.extractTokenFromHeader(req.headers['authorization'])
    if (token) {
      const d = jwt.verifyAccessToken(token)
      req.auth = {
        id: d.sub || d.id || null,
        perfil: normalizarPerfil(d.perfil || d.role),
        empresa_id: d.empresa_id || null,
        email: d.email || null,
      }
    }
  } catch {
    // token ausente/inválido → segue sem req.auth; os guards rejeitam.
  }
  next()
}

const ACAO_POR_METODO = {
  GET: 'visualizar', HEAD: 'visualizar',
  POST: 'editar', PUT: 'editar', PATCH: 'editar',
  DELETE: 'administrar',
}

function negarAnonimo(res) {
  return res.status(401).json({
    erro: 'Autenticação obrigatória.',
    codigo: 'NAO_AUTENTICADO',
  })
}

/**
 * Protege um router por módulo, mapeando o método HTTP para a ação.
 * FAIL-CLOSED: anônimo → 401; sem permissão → 403.
 */
export function protegerModulo(modulo) {
  return (req, res, next) => {
    if (!req.auth) return negarAnonimo(res)
    const acao = ACAO_POR_METODO[req.method] || 'editar'
    if (pode(req.auth.perfil, modulo, acao)) return next()
    return res.status(403).json({
      erro: `Acesso negado: perfil "${req.auth.perfil}" não pode ${acao} em ${modulo}.`,
      codigo: 'RBAC_NEGADO', modulo, acao, perfil: req.auth.perfil,
    })
  }
}

/** Exige uma permissão específica (modulo, acao). FAIL-CLOSED. */
export function verificarPermissao(modulo, acao) {
  return (req, res, next) => {
    if (!req.auth) return negarAnonimo(res)
    if (pode(req.auth.perfil, modulo, acao)) return next()
    return res.status(403).json({
      erro: `Sem permissão (${acao} em ${modulo}).`,
      codigo: 'RBAC_NEGADO', perfil: req.auth.perfil,
    })
  }
}

/** Exige um dos perfis informados. FAIL-CLOSED. */
export function verificarPerfil(...perfis) {
  return (req, res, next) => {
    if (!req.auth) return negarAnonimo(res)
    if (perfis.includes(req.auth.perfil)) return next()
    return res.status(403).json({
      erro: 'Perfil não autorizado.',
      codigo: 'RBAC_PERFIL', perfil: req.auth.perfil,
    })
  }
}

/**
 * Exige organização (tenant) resolvida no token — M-4.
 * Aplicar em rotas que tocam Aggregate Roots do escopo TENANT.
 */
export function exigirOrganizacao(req, res, next) {
  if (!req.auth) return negarAnonimo(res)
  if (req.auth.empresa_id == null) {
    return res.status(403).json({
      erro: 'Token sem organização — acesso a dados de negócio bloqueado (M-4).',
      codigo: 'TENANT_AUSENTE',
    })
  }
  return next()
}

// ═══ Permissões por PESSOA e por BLOCO (2026-12-01) ═════════════════════════
//
// A decisão deixa de ser "perfil × módulo" e passa a ser "pessoa × bloco":
// o padrão do perfil com os ajustes da pessoa por cima (services/rbacBlocos).
// Os ajustes moram em `User.permissoes_blocos`. Um cache curto evita uma ida
// ao banco por requisição — mudar a permissão de alguém invalida na hora.

const PERMISSOES_TTL_MS = 60_000
const cachePermissoes = new Map()   // id → { perfil, ajustes, ate }

/** Limpa o cache de uma pessoa (ou de todas, sem argumento). */
export function invalidarCachePermissoes(id) {
  if (id === undefined) cachePermissoes.clear()
  else cachePermissoes.delete(String(id))
}

/** Perfil e ajustes da pessoa. Banco fora do ar → só o perfil do token. */
async function dadosDaPessoa(auth) {
  const id = auth?.id ? String(auth.id) : null
  if (!id) return { perfil: auth?.perfil, ajustes: null }
  const memo = cachePermissoes.get(id)
  if (memo && memo.ate > Date.now()) return memo
  let registro = { perfil: auth.perfil, ajustes: null }
  let doBanco = false
  try {
    const mongoose = (await import('mongoose')).default
    if (mongoose.connection.readyState === 1) {
      const { default: User } = await import('../models/User.js')
      const u = await User.findById(id).select('perfil permissoes_blocos').lean()
      if (u) {
        registro = { perfil: normalizarPerfil(u.perfil || auth.perfil), ajustes: u.permissoes_blocos ?? null }
        doBanco = true
      }
    }
  } catch { /* sem banco: vale o perfil do token */ }
  // Só o que veio do banco vai para o cache: o perfil do token não é memória confiável.
  if (!doBanco) return registro
  if (cachePermissoes.size > 5000) cachePermissoes.clear()
  const completo = { ...registro, ate: Date.now() + PERMISSOES_TTL_MS }
  cachePermissoes.set(id, completo)
  return completo
}

/** Níveis efetivos da pessoa autenticada, um por bloco. */
export async function permissoesDaRequisicao(req) {
  const { perfil, ajustes } = await dadosDaPessoa(req.auth)
  return permissoesEfetivas(perfil, ajustes)
}

function negarBloco(res, req, { chaves, acao }) {
  return res.status(403).json({
    erro: `Acesso negado: sem permissão para ${acao} em ${chaves.join(' ou ')}.`,
    codigo: 'RBAC_NEGADO', blocos: chaves, acao, perfil: req.auth?.perfil,
  })
}

async function exigirBlocos(req, res, next, regra) {
  try {
    if (!req.auth) return negarAnonimo(res)
    const efetivas = await permissoesDaRequisicao(req)
    const liberado = regra.modo === 'qualquer'
      ? podeEmAlgum(efetivas, regra.chaves, regra.acao)
      : podeBloco(efetivas, regra.chaves[0], regra.acao)
    if (liberado) { req.permissoes = efetivas; return next() }
    return negarBloco(res, req, regra)
  } catch (err) {
    console.error('[RBAC] falha ao resolver permissões:', err.message)
    return res.status(500).json({ erro: 'Não foi possível verificar a permissão.', codigo: 'RBAC_ERRO' })
  }
}

/**
 * Protege uma rota por BLOCO(s). O nível exigido segue o método HTTP, salvo
 * `acao` explícita. `modo: 'qualquer'` libera quem tem o nível em algum bloco.
 */
export function protegerBloco(chaves, { modo = 'todos', acao = null, deleteExige = null, escritaExige = null } = {}) {
  const lista = Array.isArray(chaves) ? chaves : [chaves]
  for (const c of lista) if (!CHAVES_BLOCOS.includes(c)) throw new Error(`Bloco desconhecido: ${c}`)
  const leitura = (m) => m === 'GET' || m === 'HEAD'
  return (req, res, next) => {
    let exigido = acao ?? acaoDoMetodo(req.method)
    if (!acao && deleteExige && req.method === 'DELETE') exigido = deleteExige
    if (!acao && escritaExige && !leitura(req.method)) exigido = escritaExige
    return exigirBlocos(req, res, next, { chaves: lista, modo, acao: exigido })
  }
}

/** `/api/projetos-fv`: o bloco depende do recurso (proposta, homologação, ...). */
export function protegerProjetosFV(req, res, next) {
  return exigirBlocos(req, res, next,
    classificarProjetosFV({ method: req.method, path: req.path, body: req.body }))
}

/** `/api/projetos-ev`. */
export function protegerProjetosEV(req, res, next) {
  return exigirBlocos(req, res, next, classificarProjetosEV({ method: req.method, path: req.path }))
}
