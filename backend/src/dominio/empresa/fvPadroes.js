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
 * Absorvidos do antigo CFG-04 (que vivia só no navegador):
 *   impostos_pct, comissao_pct     % (0–100) — imposto sobre o que a Forte Solar recebe
 *   lucro_minimo_pct               % sobre o custo — piso do alerta de margem
 *   validade_proposta_dias, reajuste_tarifa_aa_pct, tarifa_kwh_padrao,
 *   degradacao_aa_pct, boleto_taxa_am_pct
 *   financiamento                  { taxa_am_pct, parcelas, carencia_meses }
 *   cartao                         { parcelas_max, parcelas_padrao, acrescimo_pct[n−1] }
 *                                  acréscimo TOTAL sobre o valor para n parcelas
 *
 * Valor ausente é null (lacuna declarada), nunca um padrão inventado aqui.
 */
export const BASES_CUSTO = Object.freeze(['por_modulo', 'fixo', 'pct'])
export const PAGADORES_EXTRA = Object.freeze(['distribuidora', 'forte_solar'])
const LIMITE_CUSTOS = 30

const LIMITE_PARCELAS_CARTAO = 24

const numeroOuNulo = (v) => v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 0)
const inteiroOuNulo = (v, min) => v === null || (Number.isInteger(v) && v >= min)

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
  // FV-COM-001 — campos absorvidos do antigo CFG-04 (2026-11-29).
  for (const k of ['impostos_pct', 'comissao_pct']) {
    if (k in c && !(numeroOuNulo(c[k]) && (c[k] === null || c[k] < 100))) return erro(`${k} deve ser número entre 0 e 100 ou vazio.`)
  }
  for (const k of ['lucro_minimo_pct', 'reajuste_tarifa_aa_pct', 'tarifa_kwh_padrao', 'degradacao_aa_pct', 'boleto_taxa_am_pct']) {
    if (k in c && !numeroOuNulo(c[k])) return erro(`${k} deve ser número ≥ 0 ou vazio.`)
  }
  if ('validade_proposta_dias' in c && !inteiroOuNulo(c.validade_proposta_dias, 0)) {
    return erro('validade_proposta_dias deve ser inteiro ≥ 0 ou vazio.')
  }
  if ('financiamento' in c) {
    const f = c.financiamento
    if (f === null || typeof f !== 'object' || Array.isArray(f)) return erro('financiamento deve ser um objeto.')
    if ('taxa_am_pct' in f && !numeroOuNulo(f.taxa_am_pct)) return erro('financiamento.taxa_am_pct deve ser número ≥ 0 ou vazio.')
    if ('parcelas' in f && !inteiroOuNulo(f.parcelas, 1)) return erro('financiamento.parcelas deve ser inteiro ≥ 1 ou vazio.')
    if ('carencia_meses' in f && !inteiroOuNulo(f.carencia_meses, 0)) return erro('financiamento.carencia_meses deve ser inteiro ≥ 0 ou vazio.')
  }
  if ('cartao' in c) {
    const k = c.cartao
    if (k === null || typeof k !== 'object' || Array.isArray(k)) return erro('cartao deve ser um objeto.')
    if ('parcelas_max' in k && !(inteiroOuNulo(k.parcelas_max, 1) && (k.parcelas_max ?? 0) <= LIMITE_PARCELAS_CARTAO)) {
      return erro(`cartao.parcelas_max deve ser inteiro de 1 a ${LIMITE_PARCELAS_CARTAO}.`)
    }
    if ('parcelas_padrao' in k && !inteiroOuNulo(k.parcelas_padrao, 1)) return erro('cartao.parcelas_padrao deve ser inteiro ≥ 1.')
    if (k.parcelas_padrao != null && k.parcelas_max != null && k.parcelas_padrao > k.parcelas_max) {
      return erro('cartao.parcelas_padrao não pode passar de parcelas_max.')
    }
    if ('acrescimo_pct' in k) {
      const l = k.acrescimo_pct
      if (!Array.isArray(l) || l.length > LIMITE_PARCELAS_CARTAO) return erro('cartao.acrescimo_pct deve ser uma lista (1 valor por nº de parcelas).')
      if (!l.every((v) => numeroOuNulo(v))) return erro('cartao.acrescimo_pct: cada valor deve ser número ≥ 0 ou vazio.')
    }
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
  // Chaves de função nova (P1-FV-LOCAL-01, P1-COT-KIT-01). Desligada (padrão) = como sempre foi.
  for (const chave of ['telhado_na_necessidade', 'cotacao_kit', 'resposta_kit', 'lista_kit']) {
    if (chave in grupo && typeof grupo[chave] !== 'boolean') return { ok: false, erro: `${chave} deve ser verdadeiro ou falso.` }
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
