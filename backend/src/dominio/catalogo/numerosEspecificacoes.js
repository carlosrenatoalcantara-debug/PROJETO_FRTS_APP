/**
 * Números do catálogo gravados como texto ("2", "20", "18,5") viram número.
 *
 * Só converte o que é número limpo, sem ambiguidade. Texto com informação
 * própria fica como está: "2/2" (strings por MPPT assimétricas), "220/380"
 * (tensões), "50/60", "< 3". Esses valores são lidos por quem os entende
 * (listaEntradas, parser matricial) e transformá-los perderia dado.
 *
 * "1.000" e "1,000" não são convertidos: pode ser milhar ou decimal.
 */

// Chaves de `especificacoes` que guardam UM número. Lista tirada do
// dicionário canônico (conhecimentoCatalogo.js) e das chaves que já são
// número no catálogo de produção (levantamento de 12/12/2026).
export const CAMPOS_NUMERICOS = new Set([
  // inversor / micro
  'potencia_kw', 'potencia_maxima_kw', 'potencia_aparente_kva', 'potencia_max_entrada_cc',
  'potencia_cc_max_recomendada_kw', 'tensao_ac', 'corrente_ac_saida', 'fases', 'frequencia_hz',
  'fator_potencia', 'thdi', 'n_mppts', 'strings_por_mppt', 'entradas_por_mppt', 'entradas',
  'total_entradas_cc', 'modulos_por_entrada', 'tensao_max_entrada', 'tensao_nominal_cc',
  'tensao_mppt_min', 'tensao_mppt_max', 'tensao_partida', 'tensao_partida_max',
  'corrente_max_por_mppt', 'corrente_max_entrada', 'corrente_isc_max',
  'potencia_modulo_min_w', 'potencia_modulo_max_w', 'max_por_cabo_tronco',
  'eficiencia_maxima', 'eficiencia_europeia', 'eficiencia_cec', 'eficiencia_mppt',
  // módulo
  'potencia_wp', 'voc', 'vmp', 'isc', 'imp', 'eficiencia', 'celulas', 'num_celulas',
  'tensao_max_sistema', 'fusivel_serie_max', 'coef_temp_pmax', 'coef_temp_voc',
  'coef_temp_isc', 'noct',
  // gerais
  'peso_kg', 'garantia_anos', 'garantia_produto_anos', 'garantia_performance_anos',
])

const LIMPO = /^-?\d+(?:[.,]\d+)?$/
const AMBIGUO = /^-?\d{1,3}[.,]\d{3}$/

/** "18" → 18, "18,5" → 18.5; qualquer outra coisa → null. */
export function numeroLimpo(v) {
  if (typeof v !== 'string') return null
  const s = v.trim()
  if (!LIMPO.test(s) || AMBIGUO.test(s)) return null
  const n = Number(s.replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

/**
 * Devolve cópia de `especificacoes` com os números limpos convertidos e a
 * lista do que mudou. Não altera o objeto recebido.
 */
export function normalizarNumerosEspecificacoes(esp) {
  if (!esp || typeof esp !== 'object' || Array.isArray(esp)) return { especificacoes: esp, convertidos: [] }
  const out = { ...esp }
  const convertidos = []
  for (const [campo, valor] of Object.entries(esp)) {
    if (!CAMPOS_NUMERICOS.has(campo)) continue
    const n = numeroLimpo(valor)
    if (n == null) continue
    out[campo] = n
    convertidos.push({ campo, de: valor, para: n })
  }
  return { especificacoes: out, convertidos }
}

/** Campos numéricos que ainda estão como número-em-texto (para a verificação). */
export function numerosComoTexto(esp) {
  return normalizarNumerosEspecificacoes(esp).convertidos.map((c) => c.campo)
}

/**
 * Ajusta um update do Mongoose (findOneAndUpdate/updateOne/updateMany) no
 * lugar: `especificacoes` inteiro ou `especificacoes.<campo>`, direto ou em $set.
 * Devolve quantos valores converteu.
 */
export function normalizarNumerosNoUpdate(update) {
  if (!update || typeof update !== 'object' || Array.isArray(update)) return 0
  let total = 0
  const tratar = (alvo) => {
    if (!alvo || typeof alvo !== 'object') return
    for (const k of Object.keys(alvo)) {
      if (k === 'especificacoes') {
        const r = normalizarNumerosEspecificacoes(alvo[k])
        if (r.convertidos.length) { alvo[k] = r.especificacoes; total += r.convertidos.length }
      } else if (k.startsWith('especificacoes.')) {
        const campo = k.slice('especificacoes.'.length)
        const n = CAMPOS_NUMERICOS.has(campo) ? numeroLimpo(alvo[k]) : null
        if (n != null) { alvo[k] = n; total++ }
      }
    }
  }
  tratar(update)
  tratar(update.$set)
  tratar(update.$setOnInsert)
  return total
}
