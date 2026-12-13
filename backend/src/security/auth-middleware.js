/**
 * Middleware de Autenticação & Autorização
 * Valida JWT e gerencia acesso baseado em roles
 */

import JWTService from './jwt.js';
import { ipDoCliente } from './ipDoCliente.js'

const jwtService = new JWTService();

/**
 * Middleware: Valida JWT token
 * Requer: Authorization: Bearer <token>
 */
/**
 * Cache curto de "usuário ativo?" — evita uma ida ao banco em TODA requisição
 * autenticada (o banco fica em São Paulo e o servidor nos EUA; numa tela que
 * dispara 5 chamadas juntas, eram 5 consultas extras na mesma fila).
 *
 * Só guarda o veredito por ATIVO_TTL_MS. Desativar um usuário passa a valer em
 * até esse prazo para quem já está logado — o login novo continua bloqueado na
 * hora, porque ele não passa por aqui.
 */
const ATIVO_TTL_MS = 60_000
const cacheAtivo = new Map()   // id → { ativo:boolean, ate:number }

export function invalidarCacheAtivo(id) {
  if (id === undefined) cacheAtivo.clear()
  else cacheAtivo.delete(String(id))
}

async function usuarioInativo(id) {
  const chave = String(id)
  const agora = Date.now()
  const memo = cacheAtivo.get(chave)
  if (memo && memo.ate > agora) return memo.ativo === false
  const mongoose = (await import('mongoose')).default
  if (mongoose.connection.readyState !== 1) return false
  const { default: User } = await import('../models/User.js')
  const u = await User.findById(chave).select('ativo').lean()
  // Usuário inexistente não é "inativo" aqui (comportamento anterior preservado).
  const ativo = !(u && u.ativo === false)
  if (cacheAtivo.size > 5000) cacheAtivo.clear()
  cacheAtivo.set(chave, { ativo, ate: agora + ATIVO_TTL_MS })
  return !ativo
}

export const authenticateToken = async (req, res, next) => {
  try {
    const authHeader = req.headers['authorization'];
    const token = jwtService.extractTokenFromHeader(authHeader);

    if (!token) {
      return res.status(401).json({
        success: false,
        error: 'Token não fornecido',
        code: 'NO_TOKEN',
      });
    }

    const decoded = jwtService.verifyAccessToken(token);
    req.user = decoded;

    // S8.3.1: usuário inativo → 401 mesmo com JWT válido (não-bloqueante se DB off)
    try {
      if ((decoded.sub || decoded.id) && await usuarioInativo(decoded.sub || decoded.id)) {
        return res.status(401).json({ success: false, error: 'Usuário inativo', code: 'USER_INACTIVE' });
      }
    } catch { /* DB indisponível → não bloqueia (compat) */ }

    console.log(`[AUTH] Usuário ${decoded.sub} autenticado`);

    next();
  } catch (error) {
    console.error('[AUTH ERROR]', error.message);

    // A biblioteca escreve "jwt expired": sem isto o vencido virava 403 "inválido"
    // e o frontend descartava a sessão em vez de renovar.
    if (/expirado|expired/i.test(error.message)) {
      return res.status(401).json({
        success: false,
        error: 'Token expirado',
        code: 'TOKEN_EXPIRED',
      });
    }

    return res.status(403).json({
      success: false,
      error: 'Token inválido',
      code: 'INVALID_TOKEN',
    });
  }
};

/**
 * Middleware: Valida permissões do usuário (RBAC)
 * @param {string[]} allowedRoles - Roles permitidas
 * @returns {Function} Middleware
 */
export const authorize = (allowedRoles = []) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        error: 'Usuário não autenticado',
      });
    }

    const userRole = req.user.role || 'user';

    if (allowedRoles.length > 0 && !allowedRoles.includes(userRole)) {
      console.warn(`[AUTHZ] Usuário ${req.user.sub} tentou acessar recurso com role ${userRole}`);

      return res.status(403).json({
        success: false,
        error: 'Acesso negado',
        code: 'FORBIDDEN',
        requiredRoles: allowedRoles,
        userRole: userRole,
      });
    }

    next();
  };
};

/**
 * Middleware: Valida permissões específicas
 * @param {string[]} requiredPermissions - Permissões necessárias
 * @returns {Function} Middleware
 */
export const requirePermission = (requiredPermissions = []) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        error: 'Usuário não autenticado',
      });
    }

    const userPermissions = req.user.permissions || [];
    const hasPermission = requiredPermissions.every((perm) => userPermissions.includes(perm));

    if (!hasPermission) {
      console.warn(
        `[AUTHZ] Usuário ${req.user.sub} sem permissão ${requiredPermissions.join(', ')}`
      );

      return res.status(403).json({
        success: false,
        error: 'Permissão insuficiente',
        code: 'INSUFFICIENT_PERMISSION',
        requiredPermissions,
      });
    }

    next();
  };
};

/**
 * Middleware: Valida propriedade do recurso
 * Garante que usuário só acessa seus próprios recursos
 * @param {string} userIdField - Campo que contém ID do usuário no recurso
 * @returns {Function} Middleware
 */
export const verifyResourceOwnership = (userIdField = 'userId') => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ success: false, error: 'Não autenticado' });
    }

    // Verificar se o recurso pertence ao usuário
    const resourceUserId = req.body[userIdField] || req.params[userIdField];

    if (resourceUserId && resourceUserId !== req.user.sub) {
      console.warn(
        `[AUTHZ] Usuário ${req.user.sub} tentou acessar recurso de ${resourceUserId}`
      );

      return res.status(403).json({
        success: false,
        error: 'Acesso negado - recurso não pertence ao usuário',
      });
    }

    next();
  };
};

/**
 * Middleware: Rate limiting por IP
 * Protege contra brute force
 */
export const createRateLimiter = (maxAttempts = 5, windowMs = 15 * 60 * 1000) => {
  const attempts = new Map();

  return (req, res, next) => {
    const ip = ipDoCliente(req);
    const now = Date.now();

    if (!attempts.has(ip)) {
      attempts.set(ip, []);
    }

    // Limpar tentativas antigas
    const ips = attempts.get(ip).filter((time) => now - time < windowMs);
    attempts.set(ip, ips);

    if (ips.length >= maxAttempts) {
      console.warn(`[RATE_LIMIT] IP ${ip} excedeu limite de tentativas`);

      return res.status(429).json({
        success: false,
        error: 'Muitas tentativas. Tente novamente em 15 minutos.',
        code: 'RATE_LIMIT_EXCEEDED',
        retryAfter: Math.ceil((ips[0] + windowMs - now) / 1000),
      });
    }

    ips.push(now);
    attempts.set(ip, ips);

    next();
  };
};

/**
 * Middleware: CSRF Protection (tokens)
 * Previne ataques Cross-Site Request Forgery
 */
export const csrfProtection = (req, res, next) => {
  const csrfToken = req.body._csrf || req.headers['x-csrf-token'];

  if (!csrfToken) {
    return res.status(403).json({
      success: false,
      error: 'CSRF token inválido',
      code: 'INVALID_CSRF_TOKEN',
    });
  }

  // Verificar CSRF token na sessão/armazenamento
  // Implementar com store de sessão (Redis, memória, etc)

  next();
};

/**
 * Middleware: Logging de auditoria
 * Registra todas as ações críticas
 */
// S7.3: deriva o módulo a partir do path (para filtros de auditoria)
function _moduloDoPath(p = '') {
  if (p.includes('/projetos-fv')) return 'fv'
  if (p.includes('/projetos-ev')) return 'ev'
  if (p.includes('/financeiro')) return 'financeiro'
  if (p.includes('/crm')) return 'crm'
  if (p.includes('/governanca')) return 'governanca'
  if (p.includes('/catalogo') || p.includes('/equipamentos')) return 'catalogo'
  if (p.includes('/gestao') || p.includes('/empresa') || p.includes('/configuracoes')) return 'configuracoes'
  return 'outro'
}

// S7.3: grava a entrada de auditoria (lazy import p/ evitar ciclos; só se Mongo on)
async function persistirAuditoria(entry, req) {
  try {
    const mongoose = (await import('mongoose')).default
    if (mongoose.connection.readyState !== 1) return
    const { AuditLog } = await import('../models/AuditLog.js')
    await AuditLog.create({
      timestamp: entry.timestamp, usuario: entry.userId, perfil: entry.perfil,
      empresa: entry.empresa, modulo: _moduloDoPath(req.path), acao: req.method,
      metodo: req.method, path: req.path, status: entry.statusCode, ip: entry.ip,
    })
  } catch { /* silencioso */ }
}

export const auditLogger = (req, res, next) => {
  const startTime = Date.now();

  // Interceptar resposta
  const originalSend = res.send;
  res.send = function (data) {
    const duration = Date.now() - startTime;

    const auditEntry = {
      timestamp: new Date().toISOString(),
      userId: req.auth?.id || req.user?.sub || 'anonymous',
      // S7.2.1: trilha enriquecida com perfil e empresa
      perfil: req.auth?.perfil || req.user?.role || null,
      empresa: req.auth?.empresa_id || null,
      method: req.method,
      path: req.path,
      ip: ipDoCliente(req),
      userAgent: req.get('user-agent'),
      statusCode: res.statusCode,
      duration: duration,
    };

    // Logar eventos críticos
    if (res.statusCode >= 400 || ['POST', 'PUT', 'DELETE', 'PATCH'].includes(req.method)) {
      console.log('[AUDIT]', JSON.stringify(auditEntry));
      // S7.3: persiste a trilha (consultável). Não-bloqueante e tolerante a falha.
      persistirAuditoria(auditEntry, req).catch(() => {});
    }

    res.send = originalSend;
    return res.send(data);
  };

  next();
};

export default {
  authenticateToken,
  authorize,
  requirePermission,
  verifyResourceOwnership,
  createRateLimiter,
  csrfProtection,
  auditLogger,
};
