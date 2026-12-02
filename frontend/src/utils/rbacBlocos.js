/**
 * rbacBlocos.js (frontend) — 2026-12-01
 *
 * Permissões por PESSOA e por BLOCO. A fonte é o servidor
 * (`GET /api/minhas-permissoes`); aqui só a comparação de níveis e a ponte
 * para as telas antigas, que ainda perguntam por módulo (fv, ev, crm…).
 * Espelho de backend/src/services/rbacBlocos.js.
 */
export const ORDEM = { nenhum: 0, visualizar: 1, editar: 2, aprovar: 3, administrar: 4 }

export const ROTULO_NIVEL = {
  nenhum: 'sem acesso', visualizar: 'ver', editar: 'editar', aprovar: 'aprovar', administrar: 'administrar',
}

const GRUPOS_LEGADOS = {
  fv: ['fv.cadastro', 'fv.comercial', 'fv.contrato', 'fv.engenharia', 'fv.homologacao'],
  ev: ['ev.cadastro', 'ev.comercial', 'ev.contrato', 'ev.engenharia'],
  financeiro: ['financeiro'],
  crm: ['fv.cadastro', 'ev.cadastro'],
  catalogo: ['catalogo'],
  configuracoes: ['configuracoes'],
  governanca: ['fv.engenharia'],
}

/** Nível da pessoa num bloco (`fv.comercial`) ou módulo antigo (`fv`): o maior do grupo. */
export function nivelEfetivo(efetivas, chave) {
  const chaves = GRUPOS_LEGADOS[chave] ?? [chave]
  return chaves.reduce((max, c) => {
    const n = efetivas?.[c] ?? 'nenhum'
    return (ORDEM[n] ?? 0) > (ORDEM[max] ?? 0) ? n : max
  }, 'nenhum')
}

export function podeNivel(efetivas, chave, acao = 'visualizar') {
  return (ORDEM[nivelEfetivo(efetivas, chave)] ?? 0) >= (ORDEM[acao] ?? 99)
}

/** Blocos exibidos numa aba da tela de permissões (Financeiro em FV e EV). */
export function blocosDaAba(blocos, aba) {
  if (aba === 'fv' || aba === 'ev') return blocos.filter((b) => b.aba === aba || b.chave === 'financeiro')
  return blocos.filter((b) => b.aba === aba)
}
