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

import { camposNumericos, obterCamposEditaveis, TIPOS_COM_ESQUEMA } from '@fortesolar/fv-shared/ai/campos-equipamento'

const chavesDe = (c) => [c.key, ...(c.aliases || [])]

// Chave que é número em todo tipo onde aparece ('fases' e 'tensao_v' são texto
// no carregador EV, por isso ficam de fora). Fonte: o esquema da tela.
const TEXTO_EM_ALGUM_TIPO = new Set(TIPOS_COM_ESQUEMA.flatMap((t) =>
  obterCamposEditaveis(t).filter((c) => c.tipo !== 'number').flatMap(chavesDe)))
export const NUMERICOS_DO_ESQUEMA = new Set(TIPOS_COM_ESQUEMA
  .flatMap((t) => camposNumericos(t).flatMap(chavesDe))
  .filter((k) => !TEXTO_EM_ALGUM_TIPO.has(k)))

// Chaves de `especificacoes` que guardam UM número: o esquema da tela (campo
// 'number') mais as do levantamento de 12/12/2026 (dicionário canônico e
// chaves que já eram número em produção). Converte só número limpo, então
// texto com informação ('220/380', '50/60', '<3%') continua intacto.
export const CAMPOS_NUMERICOS = new Set([
  ...NUMERICOS_DO_ESQUEMA,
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

// ─── Só número (2026-12-22) ──────────────────────────────────────────────────
// Campo 'number' do esquema aceita: número finito, número limpo em texto (é
// convertido) ou vazio. Qualquer outra coisa ("18 A", "1.000", "≈600") é
// inválida: a rota do operador recusa; os caminhos automáticos descartam o
// campo e registram no log.

function valorInvalido(v) {
  if (v === null || v === undefined) return false
  if (typeof v === 'number') return !Number.isFinite(v)
  if (typeof v === 'string') return v.trim() !== '' && numeroLimpo(v) === null
  return true // array, objeto, booleano
}

/**
 * Campos numéricos do tipo com valor que não é número.
 * @returns {Array<{campo:string, label:string, valor:any}>}
 */
export function numerosInvalidos(tipo, esp) {
  if (!esp || typeof esp !== 'object' || Array.isArray(esp)) return []
  const out = []
  for (const c of camposNumericos(tipo)) {
    for (const k of chavesDe(c)) {
      if (k in esp && valorInvalido(esp[k])) out.push({ campo: k, label: c.label, valor: esp[k] })
    }
  }
  return out
}

/** Mensagem para o operador: um campo por frase. */
export function mensagemNumerosInvalidos(invalidos) {
  return invalidos.map((i) => `${i.label}: "${String(i.valor)}" não é número.`).join(' ')
}

/** Cópia de `esp` sem os campos numéricos inválidos do tipo. */
export function descartarNumerosInvalidos(tipo, esp) {
  const descartados = numerosInvalidos(tipo, esp)
  if (!descartados.length) return { especificacoes: esp, descartados }
  const out = { ...esp }
  for (const d of descartados) delete out[d.campo]
  return { especificacoes: out, descartados }
}

// No update por query o tipo do documento não vem junto: valem só as chaves
// que são número em todo tipo. As correntes por MPPT ficam: "25/12.5" alimenta
// os grupos de MPPT, que a reprojeção pós-update converte em número.
const ALIMENTAM_GRUPOS = new Set(['corrente_max_por_mppt', 'corrente_isc_max'])

/**
 * Remove, no lugar, os campos numéricos inválidos de um update do Mongoose
 * (`especificacoes` inteiro ou `especificacoes.<campo>`, direto ou em $set).
 * @returns {Array<{campo:string, valor:any}>} o que foi descartado
 */
export function descartarNumerosInvalidosNoUpdate(update) {
  if (!update || typeof update !== 'object' || Array.isArray(update)) return []
  const descartados = []
  const pode = (k) => NUMERICOS_DO_ESQUEMA.has(k) && !ALIMENTAM_GRUPOS.has(k)
  const tratar = (alvo) => {
    if (!alvo || typeof alvo !== 'object') return
    for (const k of Object.keys(alvo)) {
      if (k === 'especificacoes' && alvo[k] && typeof alvo[k] === 'object' && !Array.isArray(alvo[k])) {
        for (const c of Object.keys(alvo[k])) {
          if (pode(c) && valorInvalido(alvo[k][c])) { descartados.push({ campo: c, valor: alvo[k][c] }); alvo[k] = { ...alvo[k] }; delete alvo[k][c] }
        }
      } else if (k.startsWith('especificacoes.')) {
        const c = k.slice('especificacoes.'.length)
        if (pode(c) && valorInvalido(alvo[k])) { descartados.push({ campo: c, valor: alvo[k] }); delete alvo[k] }
      }
    }
  }
  tratar(update)
  tratar(update.$set)
  tratar(update.$setOnInsert)
  return descartados
}
