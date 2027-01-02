/**
 * rbacRotas.js — qual BLOCO cada rota exige (2026-12-01).
 *
 * Funções PURAS: recebem método, caminho (relativo ao ponto de montagem do
 * router) e corpo, devolvem `{ chaves, modo, acao }`:
 *   chaves — blocos candidatos
 *   modo   — 'todos' (um bloco só) | 'qualquer' (basta um deles)
 *   acao   — nível mínimo exigido no bloco
 *
 * Regra de ouro: rota desconhecida cai no CADASTRO, nunca em "sem proteção".
 * O nível mínimo segue o método HTTP (GET ver; POST/PUT/PATCH editar), com
 * uma exceção: excluir o PROJETO exige `administrar` no cadastro.
 */

const ACAO_POR_METODO = {
  GET: 'visualizar', HEAD: 'visualizar',
  POST: 'editar', PUT: 'editar', PATCH: 'editar',
}

/** Etapa salva por `PUT /:id/etapa` → bloco dono do dado. */
export const BLOCO_DA_ETAPA_FV = Object.freeze({
  // A página Orçamento (necessidade, kit, MPPT, preço) é do Comercial.
  localizacao: 'fv.comercial', local_instalacao: 'fv.comercial', dimensionamento: 'fv.comercial', equipamentos: 'fv.comercial',
  orcamento: 'fv.comercial', proposta: 'fv.comercial', workflow: 'fv.comercial', arranjos: 'fv.comercial',
  // Engenharia e operação.
  layout_solar: 'fv.engenharia', protecoes: 'fv.engenharia', unifilar: 'fv.engenharia',
  engenharia_eletrica: 'fv.engenharia',
  // Cadastro.
  fatura: 'fv.cadastro', instalacao_ref: 'fv.cadastro',
})

const VISTA_DO_PROJETO = ['fv.cadastro', 'fv.comercial', 'fv.engenharia', 'fv.homologacao', 'fv.contrato']

const um = (chave, acao) => ({ chaves: [chave], modo: 'todos', acao })

/** `/api/projetos-fv` (montado na raiz do router). */
export function classificarProjetosFV({ method = 'GET', path = '/', body = null } = {}) {
  const m = String(method).toUpperCase()
  const seg = String(path).split('/').filter(Boolean)
  const acaoBase = ACAO_POR_METODO[m] ?? 'editar'

  // Funil e listagens: cadastro.
  if (seg.length === 0 || ['preparar-com-fatura', 'finalizar-com-fatura', 'cliente'].includes(seg[0])) {
    return um('fv.cadastro', acaoBase)
  }
  // P1-COT-KIT-01 e P1-COT-LISTA-01: distribuidor de kit e a tabela de preços dele são do Comercial, como o pedido.
  if (seg[0] === 'distribuidores' || seg[0] === 'listas-kit') return um('fv.comercial', acaoBase)
  // Excluir o projeto (ou uma opção, que é um projeto).
  if (m === 'DELETE' && seg.length === 1) return um('fv.cadastro', 'administrar')

  const recurso = seg[1]
  const acao = m === 'DELETE' ? 'editar' : acaoBase

  switch (recurso) {
    case undefined: return um('fv.cadastro', acao)
    case 'homologacao': case 'parecer': case 'conexao':
      return um('fv.homologacao', acao)
    case 'financeiro':
      // Indicadores (payback, VPL, TIR): cálculo puro, não grava — basta ver.
      return um('fv.comercial', seg[2] === 'calcular' ? 'visualizar' : acao)
    case 'proposta': case 'opcoes': case 'orcamentos': case 'cotacoes': case 'cotacoes-kit': case 'kits-de-lista':
      return um('fv.comercial', acao)
    case 'governanca':
      return um(seg[2] === 'comercial' ? 'fv.comercial' : 'fv.engenharia', acao)
    case 'unifilar': case 'telhado':
      return um('fv.engenharia', acao)
    // 2026-12-07: documentos técnicos, Executivo e envio para campo. Ver: qualquer
    // área do projeto; emitir, enviar e revogar: Engenharia.
    case 'executivo': case 'documentos-tecnicos': case 'memorial-calculo': case 'lista-material': case 'campo':
    // 2026-12-08: Entrega (execução da obra, comissionamento, As-Built) — mesma régua.
    case 'entrega': case 'asbuilt':
      if (acao === 'visualizar') return { chaves: VISTA_DO_PROJETO, modo: 'qualquer', acao }
      return um('fv.engenharia', 'editar')
    case 'caixa': {
      // Livro caixa: ver = visualizar; lançar/realizar/pedir quitação = editar;
      // estornar e decidir quitação = aprovar (rótulo do nível no bloco).
      if (acao === 'visualizar') return um('financeiro', 'visualizar')
      const ultimo = seg[seg.length - 1]
      const exigeAprovar = ultimo === 'estornar' || (seg[2] === 'quitacao' && ['aprovar', 'rejeitar'].includes(ultimo))
      return um('financeiro', exigeAprovar ? 'aprovar' : 'editar')
    }
    case 'trilhas': {
      // Ler: qualquer área do projeto ou o financeiro. Marcar: quem edita o bloco da trilha.
      if (acao === 'visualizar') return { chaves: [...VISTA_DO_PROJETO, 'financeiro'], modo: 'qualquer', acao }
      const bloco = { financeiro: 'financeiro', homologacao: 'fv.homologacao', engenharia: 'fv.engenharia' }[seg[2]]
      return um(bloco ?? 'fv.cadastro', 'editar')
    }
    case 'contrato':
      // 2026-12-05 — Formalização: ver = qualquer área do projeto; gerar
      // (prévia, rascunho, contrato) = quem edita o comercial OU a homologação.
      if (acao === 'visualizar') return { chaves: VISTA_DO_PROJETO, modo: 'qualquer', acao }
      return { chaves: ['fv.comercial', 'fv.homologacao'], modo: 'qualquer', acao: 'editar' }
    case 'baseline': case 'gate': case 'fases': case 'totais':
      // Leituras de situação: qualquer área do projeto as usa.
      return { chaves: VISTA_DO_PROJETO, modo: 'qualquer', acao }
    case 'conta':
      // 2026-12-22 — conta de energia do projeto: grava UC/fatura (cadastro do projeto).
      return um('fv.cadastro', acao)
    case 'etapa': {
      const chave = BLOCO_DA_ETAPA_FV[body?.etapa] ?? 'fv.cadastro'
      return um(chave, acao)
    }
    default:
      return um('fv.cadastro', acao)
  }
}

/** `/api/projetos-ev`. O EV edita tudo por PUT /:id; os documentos são Engenharia. */
export function classificarProjetosEV({ method = 'GET', path = '/' } = {}) {
  const m = String(method).toUpperCase()
  const seg = String(path).split('/').filter(Boolean)
  const acaoBase = ACAO_POR_METODO[m] ?? 'editar'
  if (m === 'DELETE' && seg.length === 1) return um('ev.cadastro', 'administrar')
  const acao = m === 'DELETE' ? 'editar' : acaoBase
  switch (seg[1] ?? seg[0]) {
    case 'pdf': case 'calcular-normas':
      return um('ev.engenharia', acao)
    case 'snapshot-carregador':
      return um('ev.comercial', acao)
    case 'manutencao':
      return um('configuracoes', 'editar')
    default:
      return um('ev.cadastro', acao)
  }
}

/** Ação mínima de uma rota que só mapeia método → nível. */
export function acaoDoMetodo(method) {
  const m = String(method).toUpperCase()
  if (m === 'DELETE') return 'editar'
  return ACAO_POR_METODO[m] ?? 'editar'
}

/** Blocos de cadastro (clientes e CRM, que é consulta). */
export const BLOCOS_DE_CADASTRO = ['fv.cadastro', 'ev.cadastro']
/** Painéis gerais: qualquer área do FV. */
export const BLOCOS_DO_FV = VISTA_DO_PROJETO
