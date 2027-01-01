/**
 * projetoHistorico.js — projeto importado do SolarMarket que é só arquivo (puro).
 *
 * Regra do operador (2027-01-01): orçamento com mais de um mês é refeito, com preço,
 * estoque e equipamento novos; o que veio do SolarMarket é histórico. A importação não
 * trouxe se a venda fechou, então vale o que foi marcado no app: aprovado, em execução,
 * concluído, em homologação ou ligado à rede volta a contar como projeto de verdade.
 * O equipamento do arquivo continua sendo pesquisado (enriquece o catálogo), depois dos
 * projetos atuais; só não é pendência. Aqui nada bloqueia nem altera projeto.
 */
const STATUS_VIVO = new Set(['aprovado', 'em_execucao', 'concluido'])
const WORKFLOW_VIVO = new Set(['APROVADO', 'ASSINADO', 'IMPLANTACAO', 'CONCLUIDO'])

/** Campos que `projetoHistorico` lê (projeção do Mongo). */
export const CAMPOS_HISTORICO = Object.freeze({
  'origem.tipo': 1, status: 1, 'homologacao.status': 1, 'homologacao.status_homologacao': 1, 'conexao.conectada_em': 1,
  'governanca.comercial.workflow_status': 1, 'governanca.comercial.cenarios_governanca': 1,
})

/** true = arquivo: não é pendência. Projeto criado no app nunca é histórico. */
export function projetoHistorico(p) {
  if (p?.origem?.tipo !== 'import_solarmarket') return false
  if (STATUS_VIVO.has(p.status) || p.conexao?.conectada_em) return false
  const h = p.homologacao ?? {}
  if ((h.status && h.status !== 'rascunho') || (h.status_homologacao && h.status_homologacao !== 'nao_iniciado')) return false
  const com = p.governanca?.comercial
  return ![com, ...Object.values(com?.cenarios_governanca ?? {})].some((c) => WORKFLOW_VIVO.has(c?.workflow_status))
}
