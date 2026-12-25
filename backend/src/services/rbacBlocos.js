/**
 * rbacBlocos.js — permissões por PESSOA e por BLOCO (2026-12-01).
 *
 * Substitui a matriz perfil × módulo como fonte de decisão. O perfil continua
 * existindo, mas só como PONTO DE PARTIDA: cada pessoa nasce com os níveis do
 * perfil e o administrador ajusta as exceções.
 *
 *   precedência:  ajuste da pessoa  >  padrão do perfil  >  'nenhum'
 *
 * Blocos (espelham as trilhas da Situação do projeto):
 *   FV  — cadastro · comercial · contrato · engenharia · homologacao
 *   EV  — cadastro · comercial · contrato · engenharia      (EV não tem homologação)
 *   Financeiro — UM só para FV e EV ("quem cuida de um dinheiro cuida do outro")
 *   Sistema    — catalogo · configuracoes (premissas, margens, equipe, permissões)
 *
 * Níveis são ordenados: nenhum < visualizar < editar < aprovar < administrar.
 * Conceder um nível inclui os inferiores. Cada bloco só OFERECE os níveis que
 * têm sentido nele (ver `niveis`).
 *
 * Módulo PURO: sem banco, sem Express. A leitura da pessoa e o middleware
 * ficam em `middleware/rbacMiddleware.js`.
 */
import { normalizarPerfil } from './rbac.js'

export const ORDEM = { nenhum: 0, visualizar: 1, editar: 2, aprovar: 3, administrar: 4 }
export const NIVEIS_VALIDOS = Object.keys(ORDEM)

const SEM_EDICAO = ['nenhum', 'visualizar', 'editar']
const COM_APROVAR = ['nenhum', 'visualizar', 'editar', 'aprovar']

/**
 * Catálogo dos blocos. `aba` agrupa na tela; `niveis` são os oferecidos;
 * `rotuloNivel` explica o que o nível significa ali (só onde não é óbvio).
 */
export const CATALOGO_BLOCOS = Object.freeze([
  { chave: 'fv.cadastro',     aba: 'fv', rotulo: 'Cadastro',
    niveis: ['nenhum', 'visualizar', 'editar', 'administrar'], rotuloNivel: { administrar: 'editar e excluir' } },
  { chave: 'fv.comercial',    aba: 'fv', rotulo: 'Comercial',
    niveis: COM_APROVAR, rotuloNivel: { visualizar: 'ver (só preço de venda)', aprovar: 'aprovar (custo, margem e desconto)' } },
  { chave: 'fv.contrato',     aba: 'fv', rotulo: 'Contrato', niveis: SEM_EDICAO },
  { chave: 'fv.engenharia',   aba: 'fv', rotulo: 'Engenharia e operação', niveis: SEM_EDICAO },
  { chave: 'fv.homologacao',  aba: 'fv', rotulo: 'Homologação', niveis: SEM_EDICAO },

  { chave: 'ev.cadastro',     aba: 'ev', rotulo: 'Cadastro',
    niveis: ['nenhum', 'visualizar', 'editar', 'administrar'], rotuloNivel: { administrar: 'editar e excluir' } },
  { chave: 'ev.comercial',    aba: 'ev', rotulo: 'Comercial',
    niveis: COM_APROVAR, rotuloNivel: { visualizar: 'ver (só preço de venda)', aprovar: 'aprovar (custo, margem e desconto)' } },
  // O EV ainda não tem fluxo de contrato: o bloco existe para já estar pronto.
  { chave: 'ev.contrato',     aba: 'ev', rotulo: 'Contrato', niveis: SEM_EDICAO, emBreve: true },
  { chave: 'ev.engenharia',   aba: 'ev', rotulo: 'Engenharia e operação', niveis: SEM_EDICAO },

  // Compartilhado: aparece nas abas FV e EV, é gravado uma vez.
  { chave: 'financeiro',      aba: 'financeiro', rotulo: 'Financeiro',
    niveis: COM_APROVAR, rotuloNivel: { aprovar: 'aprovar (desconto à vista, estorno)' } },

  // Forte Charge (2026-12-25): fora do padrão de todos os perfis, menos o administrador.
  { chave: 'charge',          aba: 'sistema', rotulo: 'Forte Charge',
    niveis: ['nenhum', 'visualizar', 'editar', 'administrar'], rotuloNivel: { visualizar: 'ver (inclui receita e contatos)', editar: 'importar e fechar o mês' } },

  { chave: 'catalogo',        aba: 'sistema', rotulo: 'Catálogo',
    niveis: ['nenhum', 'visualizar', 'editar', 'administrar'], rotuloNivel: { administrar: 'editar e excluir' } },
  { chave: 'configuracoes',   aba: 'sistema', rotulo: 'Configurações',
    niveis: ['nenhum', 'visualizar', 'editar', 'administrar'],
    rotuloNivel: { administrar: 'editar + equipe e permissões' } },
])

export const CHAVES_BLOCOS = Object.freeze(CATALOGO_BLOCOS.map((b) => b.chave))
const PORCHAVE = Object.fromEntries(CATALOGO_BLOCOS.map((b) => [b.chave, b]))

/** Blocos exibidos em cada aba. O Financeiro aparece em FV e EV (mesma chave). */
export function blocosDaAba(aba) {
  if (aba === 'fv' || aba === 'ev') {
    return CATALOGO_BLOCOS.filter((b) => b.aba === aba || b.chave === 'financeiro')
  }
  return CATALOGO_BLOCOS.filter((b) => b.aba === aba)
}

const todos = (nivel) => Object.fromEntries(CHAVES_BLOCOS.map((c) => [c, nivel]))

/**
 * Ponto de partida por perfil. Aprovado pelo usuário em 2026-12-01:
 *   comercial  — cadastro e comercial editam; financeiro sem acesso
 *   engenheiro — engenharia edita; homologação só ver
 *   financeiro — financeiro aprova
 *   técnico    — engenharia edita
 *   diretor    — aprova comercial, financeiro e configurações
 */
const PADRAO_PERFIL = {
  administrador: todos('administrar'),
  diretor: {
    'fv.cadastro': 'editar', 'fv.comercial': 'aprovar', 'fv.contrato': 'aprovar',
    'fv.engenharia': 'visualizar', 'fv.homologacao': 'visualizar',
    'ev.cadastro': 'editar', 'ev.comercial': 'aprovar', 'ev.contrato': 'aprovar', 'ev.engenharia': 'visualizar',
    financeiro: 'aprovar', catalogo: 'editar', configuracoes: 'aprovar',
  },
  engenheiro: {
    'fv.cadastro': 'editar', 'fv.comercial': 'visualizar', 'fv.contrato': 'visualizar',
    'fv.engenharia': 'editar', 'fv.homologacao': 'visualizar',
    'ev.cadastro': 'editar', 'ev.comercial': 'visualizar', 'ev.contrato': 'visualizar', 'ev.engenharia': 'editar',
    financeiro: 'nenhum', catalogo: 'editar', configuracoes: 'nenhum',
  },
  tecnico: {
    'fv.cadastro': 'visualizar', 'fv.comercial': 'visualizar', 'fv.contrato': 'nenhum',
    'fv.engenharia': 'editar', 'fv.homologacao': 'nenhum',
    'ev.cadastro': 'visualizar', 'ev.comercial': 'visualizar', 'ev.contrato': 'nenhum', 'ev.engenharia': 'editar',
    financeiro: 'nenhum', catalogo: 'visualizar', configuracoes: 'nenhum',
  },
  comercial: {
    'fv.cadastro': 'editar', 'fv.comercial': 'editar', 'fv.contrato': 'editar',
    'fv.engenharia': 'visualizar', 'fv.homologacao': 'visualizar',
    'ev.cadastro': 'editar', 'ev.comercial': 'editar', 'ev.contrato': 'editar', 'ev.engenharia': 'visualizar',
    financeiro: 'nenhum', catalogo: 'visualizar', configuracoes: 'nenhum',
  },
  financeiro: {
    'fv.cadastro': 'visualizar', 'fv.comercial': 'visualizar', 'fv.contrato': 'visualizar',
    'fv.engenharia': 'nenhum', 'fv.homologacao': 'nenhum',
    'ev.cadastro': 'visualizar', 'ev.comercial': 'visualizar', 'ev.contrato': 'visualizar', 'ev.engenharia': 'nenhum',
    financeiro: 'aprovar', catalogo: 'visualizar', configuracoes: 'nenhum',
  },
  visualizador: {
    'fv.cadastro': 'visualizar', 'fv.comercial': 'visualizar', 'fv.contrato': 'visualizar',
    'fv.engenharia': 'visualizar', 'fv.homologacao': 'visualizar',
    'ev.cadastro': 'visualizar', 'ev.comercial': 'visualizar', 'ev.contrato': 'visualizar', 'ev.engenharia': 'visualizar',
    financeiro: 'nenhum', catalogo: 'visualizar', configuracoes: 'nenhum',
  },
}

/** Níveis do perfil, um por bloco (sempre todos os blocos preenchidos). */
export function padraoDoPerfil(perfil) {
  const base = PADRAO_PERFIL[normalizarPerfil(perfil)] ?? PADRAO_PERFIL.visualizador
  return Object.fromEntries(CHAVES_BLOCOS.map((c) => [c, base[c] ?? 'nenhum']))
}

/**
 * Limpa os ajustes de uma pessoa: só blocos conhecidos e níveis que o bloco
 * oferece. O que não passa é descartado (nunca vira acesso por acidente).
 */
export function sanitizarAjustes(ajustes) {
  const limpo = {}
  if (!ajustes || typeof ajustes !== 'object') return limpo
  for (const [chave, nivel] of Object.entries(ajustes)) {
    const bloco = PORCHAVE[chave]
    if (bloco && bloco.niveis.includes(nivel)) limpo[chave] = nivel
  }
  return limpo
}

/** Níveis efetivos: padrão do perfil com os ajustes da pessoa por cima. */
export function permissoesEfetivas(perfil, ajustes = null) {
  return { ...padraoDoPerfil(perfil), ...sanitizarAjustes(ajustes) }
}

export function nivelDe(efetivas, chave) {
  return efetivas?.[chave] ?? 'nenhum'
}

/** A pessoa pode `acao` no bloco `chave`? */
export function podeBloco(efetivas, chave, acao) {
  return (ORDEM[nivelDe(efetivas, chave)] ?? 0) >= (ORDEM[acao] ?? 99)
}

/** Pode `acao` em pelo menos um dos blocos? */
export function podeEmAlgum(efetivas, chaves, acao) {
  return chaves.some((c) => podeBloco(efetivas, c, acao))
}

/**
 * Ajustes mínimos: só o que difere do padrão do perfil. É o que se grava —
 * mudar o padrão do perfil depois atualiza quem não foi ajustado.
 */
export function ajustesMinimos(perfil, efetivas) {
  const base = padraoDoPerfil(perfil)
  const limpo = sanitizarAjustes(efetivas)
  return Object.fromEntries(Object.entries(limpo).filter(([c, n]) => n !== base[c]))
}

/**
 * Ponte para a interface antiga, que pergunta por módulo (fv, ev, financeiro,
 * crm, catalogo, configuracoes). Devolve o maior nível entre os blocos do módulo.
 */
export function nivelDoModuloLegado(efetivas, modulo) {
  const grupos = {
    fv: ['fv.cadastro', 'fv.comercial', 'fv.contrato', 'fv.engenharia', 'fv.homologacao'],
    ev: ['ev.cadastro', 'ev.comercial', 'ev.contrato', 'ev.engenharia'],
    financeiro: ['financeiro'],
    crm: ['fv.cadastro', 'ev.cadastro'],
    catalogo: ['catalogo'],
    configuracoes: ['configuracoes'],
    governanca: ['fv.engenharia'],
  }
  const chaves = grupos[modulo]
  if (!chaves) return 'nenhum'
  return chaves.reduce((max, c) => (ORDEM[nivelDe(efetivas, c)] > ORDEM[max] ? nivelDe(efetivas, c) : max), 'nenhum')
}
