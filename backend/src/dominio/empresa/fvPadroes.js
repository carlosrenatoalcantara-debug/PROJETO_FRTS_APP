/**
 * fvPadroes — padrões do módulo FV definidos pela EMPRESA (EmpresaConfig.fv_padroes).
 *
 * Hoje: `eficiencia_padrao` — fator global de geração (HSP × 30 × fator) com que
 * um projeto NOVO nasce. Não é retroativo: projeto salvo mantém o valor dele.
 *
 * Faixa 0,50–1,00. Fora dela é erro de digitação (ex.: "75" no lugar de 0,75).
 * Sem configuração, o sistema usa EFICIENCIA_FALLBACK — e a tela diz que é o
 * "padrão do sistema", nunca finge que alguém configurou.
 */
export const EFICIENCIA_MIN = 0.5
export const EFICIENCIA_MAX = 1.0
export const EFICIENCIA_FALLBACK = 0.8

/**
 * FV-COM-001 — política comercial FV (`fv_padroes.comercial`). Alimenta o motor
 * `fv-shared/financeiro/precificacaoOpcao` e as premissas da cotação.
 *
 *   inflacao_energia_aa_pct        % a.a. ≥ 0, ou null
 *   pacote_pct                     % Forte Solar sobre (kit + extra de estrutura) ≥ 0, ou null
 *   extra_estrutura_r_por_modulo   { [tipo]: R$/módulo ≥ 0 }
 *   pagador_extra_estrutura        'distribuidora' | 'forte_solar' | null
 *   custos_adicionais              [{ descricao, base: 'por_modulo'|'fixo'|'pct', valor ≥ 0 }]
 *
 * Valor ausente é null (lacuna declarada), nunca um padrão inventado aqui.
 */
export const BASES_CUSTO = Object.freeze(['por_modulo', 'fixo', 'pct'])
export const PAGADORES_EXTRA = Object.freeze(['distribuidora', 'forte_solar'])
const LIMITE_CUSTOS = 30

const numeroOuNulo = (v) => v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 0)

export function validarPoliticaComercial(c) {
  const erro = (m) => ({ ok: false, erro: `comercial: ${m}` })
  if (c === null || typeof c !== 'object' || Array.isArray(c)) return erro('deve ser um objeto.')
  for (const k of ['inflacao_energia_aa_pct', 'pacote_pct']) {
    if (k in c && !numeroOuNulo(c[k])) return erro(`${k} deve ser número ≥ 0 ou vazio.`)
  }
  if ('extra_estrutura_r_por_modulo' in c) {
    const t = c.extra_estrutura_r_por_modulo
    if (t === null || typeof t !== 'object' || Array.isArray(t)) return erro('extra_estrutura_r_por_modulo deve ser um objeto.')
    for (const [tipo, v] of Object.entries(t)) {
      if (!numeroOuNulo(v)) return erro(`extra de estrutura "${tipo}" deve ser número ≥ 0 ou vazio.`)
    }
  }
  if ('pagador_extra_estrutura' in c && c.pagador_extra_estrutura !== null
    && !PAGADORES_EXTRA.includes(c.pagador_extra_estrutura)) {
    return erro(`pagador_extra_estrutura deve ser ${PAGADORES_EXTRA.join(' ou ')}.`)
  }
  if ('custos_adicionais' in c) {
    const l = c.custos_adicionais
    if (!Array.isArray(l)) return erro('custos_adicionais deve ser uma lista.')
    if (l.length > LIMITE_CUSTOS) return erro(`no máximo ${LIMITE_CUSTOS} custos adicionais.`)
    for (const [i, it] of l.entries()) {
      if (!it || typeof it !== 'object') return erro(`custo ${i + 1} inválido.`)
      if (typeof it.descricao !== 'string' || it.descricao.trim() === '') return erro(`custo ${i + 1} sem descrição.`)
      if (!BASES_CUSTO.includes(it.base)) return erro(`custo "${it.descricao}": base deve ser ${BASES_CUSTO.join(', ')}.`)
      if (typeof it.valor !== 'number' || !Number.isFinite(it.valor) || it.valor < 0) {
        return erro(`custo "${it.descricao}": valor deve ser número ≥ 0.`)
      }
    }
  }
  return { ok: true }
}

/** @returns {{ok: true} | {ok: false, erro: string}} */
export function validarFvPadroes(grupo) {
  if (grupo === undefined) return { ok: true }
  if (grupo === null || typeof grupo !== 'object' || Array.isArray(grupo)) {
    return { ok: false, erro: 'fv_padroes deve ser um objeto.' }
  }
  if ('comercial' in grupo) {
    const r = validarPoliticaComercial(grupo.comercial)
    if (!r.ok) return r
  }
  if ('eficiencia_padrao' in grupo) {
    const v = grupo.eficiencia_padrao
    // null limpa a configuração (volta ao padrão do sistema).
    if (v !== null) {
      const n = typeof v === 'number' ? v : NaN
      if (!Number.isFinite(n) || n < EFICIENCIA_MIN || n > EFICIENCIA_MAX) {
        return {
          ok: false,
          erro: `eficiencia_padrao deve ser um número entre ${EFICIENCIA_MIN} e ${EFICIENCIA_MAX} (ex.: 0.75 = 75%).`,
        }
      }
    }
  }
  return { ok: true }
}
