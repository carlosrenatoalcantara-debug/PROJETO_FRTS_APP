/**
 * guardasDeArea.js — guardas por BLOCO de cada montagem do server.js (2026-12-01).
 *
 * Ficam aqui (e não no server.js) para que os checks testem exatamente o que
 * roda em produção.
 */
import { protegerBloco } from './rbacMiddleware.js'
import { BLOCOS_DE_CADASTRO, BLOCOS_DO_FV } from '../services/rbacRotas.js'
import { CHAVES_BLOCOS } from '../services/rbacBlocos.js'

// 2026-12-01 — permissões por pessoa e por bloco (services/rbacBlocos.js).
// Cada montagem diz QUAL bloco protege; o nível segue o método HTTP.
export const CADASTRO = protegerBloco(BLOCOS_DE_CADASTRO, { modo: 'qualquer', deleteExige: 'administrar' })
export const PAINEL_FV = protegerBloco(BLOCOS_DO_FV, { modo: 'qualquer' })
export const CATALOGO = protegerBloco('catalogo', { deleteExige: 'administrar' })
export const CONFIGURACOES = protegerBloco('configuracoes')
// IA: leitura (saúde) para quem vê Configurações; chamadas pagas só administrador.
export const IA = protegerBloco('configuracoes', { escritaExige: 'administrar' })
// /api/empresa: a leitura serve a TODA a aplicação (marca, premissas de
// cálculo); alterar exige Configurações; permissões exigem administrar.
export const EMPRESA = (req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD') {
    return protegerBloco(CHAVES_BLOCOS, { modo: 'qualquer', acao: 'visualizar' })(req, res, next)
  }
  if (req.path.startsWith('/permissoes')) return protegerBloco('configuracoes', { acao: 'administrar' })(req, res, next)
  return protegerBloco('configuracoes', { acao: 'editar' })(req, res, next)
}
// Cálculos técnicos puros (BESS, simulação, unifilar, strings): não gravam nada,
// então basta VER algum bloco de projeto FV ou EV. POST aqui não é edição: com
// o nível pelo método, visualizador e financeiro perderiam as próprias telas.
export const CALCULO_TECNICO = protegerBloco(
  [...BLOCOS_DO_FV, 'ev.cadastro', 'ev.comercial', 'ev.contrato', 'ev.engenharia'],
  { modo: 'qualquer', acao: 'visualizar' },
)
// /api/integrations guarda chaves de API pagas: ver a lista é de quem vê
// Configurações; cadastrar, girar, excluir e DECIFRAR a chave é administrar.
export const INTEGRACOES = (req, res, next) => {
  const leitura = (req.method === 'GET' || req.method === 'HEAD') && !/\/decrypt\/?$/.test(req.path)
  return protegerBloco('configuracoes', { acao: leitura ? 'visualizar' : 'administrar' })(req, res, next)
}
// /api/reconectar força desconectar/reconectar o banco: só administrador.
// Com o banco fora do ar o RBAC usa o perfil do token, então continua usável.
export const ADMINISTRADOR = protegerBloco('configuracoes', { acao: 'administrar' })
export const QUALQUER_AREA = protegerBloco(CHAVES_BLOCOS, { modo: 'qualquer', acao: 'visualizar' })
// /api/templates (2026-12-05): quem gera documento (Formalização) precisa ler
// os templates; cadastrar, editar e arquivar é Configurações.
export const TEMPLATES = (req, res, next) => (req.method === 'GET' || req.method === 'HEAD'
  ? QUALQUER_AREA(req, res, next)
  : protegerBloco('configuracoes', { acao: 'editar' })(req, res, next))
// /api/gestao: as listas de técnicos e vendedores alimentam o cadastro do
// projeto (todos leem); usuários, equipe e permissões são Configurações.
export const GESTAO = (req, res, next) => {
  const leituraDeApoio = (req.method === 'GET' || req.method === 'HEAD')
    && /^\/(tecnicos|vendedores|empresas)(\/|$)/.test(req.path)
  if (leituraDeApoio) return QUALQUER_AREA(req, res, next)
  // Equipe (usuários: criar, perfil, ativar, excluir) e permissões = administrar.
  // Sem isso, quem só edita Configurações criaria um administrador.
  const equipe = req.path.includes('/permissoes')
    || (/^\/usuarios(\/|$)/.test(req.path) && req.method !== 'GET' && req.method !== 'HEAD')
  if (equipe) return protegerBloco('configuracoes', { acao: 'administrar' })(req, res, next)
  return CONFIGURACOES(req, res, next)
}
// /api/painel: registrar evento de documento é de todos; o resto é Configurações.
export const PAINEL = (req, res, next) => (req.method === 'POST' && req.path === '/evento'
  ? QUALQUER_AREA(req, res, next)
  : CONFIGURACOES(req, res, next))
