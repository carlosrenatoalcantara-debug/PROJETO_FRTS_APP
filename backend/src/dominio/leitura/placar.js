/**
 * placar.js — 2026-12-13 (etapa 4: placar do leitor + treino medido)
 *
 * Casos verificados (ficha + valores que uma pessoa aprovou) medem o leitor
 * campo a campo. Os erros encontrados viram "correções conhecidas" daquele
 * fabricante, entregues ao leitor junto com o PDF. Só se liga em produção
 * (LEITOR_DICAS=1) depois que o placar A/B mostrar ganho.
 *
 * Regra de medição honesta: o caso medido NUNCA recebe as próprias correções
 * (deixa-um-fora) — senão o placar mede a cola, não o aprendizado.
 */
import { mesmoValor } from '@fortesolar/fv-shared/equipamentos/comparacao-ficha'
import { classificarCampos } from '@fortesolar/fv-shared/ai/campos-equipamento'
import { normalizarEntradasPorMppt } from '../../equipamentos/inversores/index.js'

export const CAMPOS_PLACAR = Object.freeze({
  modulo: Object.freeze(['potencia_wp', 'voc', 'vmp', 'isc', 'imp', 'eficiencia', 'coef_temp_pmax', 'coef_temp_voc', 'coef_temp_isc', 'noct', 'fusivel_serie_max', 'tensao_max_sistema']),
  inversor: Object.freeze(['potencia_kw', 'potencia_maxima_kw', 'corrente_ac_saida', 'fases', 'n_mppts', 'strings_por_mppt', 'entradas_por_mppt',
    'tensao_max_entrada', 'tensao_mppt_min', 'tensao_mppt_max', 'corrente_max_por_mppt', 'entradas', 'corrente_max_entrada', 'potencia_modulo_max_w']),
})

export const RESULTADO = Object.freeze({ ACERTO: 'acerto', ERRO: 'erro', FALTOU: 'faltou' })

const presente = (v) => v != null && !(typeof v === 'string' && v.trim() === '')

/** "Trina Solar" / "TRINA" / "Trinasolar" → "trina" (1ª palavra, só letras e números). */
export function chaveFabricante(f) {
  const primeira = String(f ?? '').trim().split(/[\s,./-]+/)[0] ?? ''
  const k = primeira.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '')
  return k.replace(/solar$/, '') || k
}

const _rotulos = new Map()
export function rotuloDoCampo(tipo, key) {
  const id = `${tipo}:${key}`
  if (!_rotulos.has(id)) {
    let r = key
    try { r = classificarCampos(tipo, { [key]: 1 }, {}, {}).find((c) => c.key === key)?.label ?? key } catch { /* rótulo é só texto */ }
    _rotulos.set(id, r)
  }
  return _rotulos.get(id)
}

/** Valores esperados do caso: só campos do placar, presentes no cadastro aprovado. */
export function esperadoDoCadastro(tipo, especificacoes = {}) {
  const out = {}
  for (const k of CAMPOS_PLACAR[tipo] ?? []) if (presente(especificacoes?.[k])) out[k] = especificacoes[k]
  return out
}

/**
 * Mesmo valor, aceitando lista de valores iguais como o próprio valor:
 * "2,2,2,2,2,2" = 2 (Huawei, entradas por MPPT) — é formato, não erro de leitura.
 */
export function equivalente(a, b) {
  if (mesmoValor(a, b)) return true
  const partes = (v) => {
    if (Array.isArray(v)) return v.length > 1 ? v.map(String) : null
    return typeof v === 'string' && /^[\d.\s]+([,;/][\d.\s]+)+$/.test(v.trim()) ? v.split(/[,;/]/).map((x) => x.trim()) : null
  }
  const pa = partes(a), pb = partes(b)
  if (pa && !pb) return pa.every((x) => mesmoValor(x, b))
  if (pb && !pa) return pb.every((x) => mesmoValor(a, x))
  // "2 / 2" = "2/2"; ["2","2"] = "2,2"
  if (pa && pb) return pa.length === pb.length && pa.every((x, i) => mesmoValor(x, pb[i]))
  return false
}

// Contagem por MPPT tem vários jeitos de escrever ("A:2;B:1" = "2/1" = [2,1]; "2+2" = [2,2]).
const POR_MPPT = new Set(['entradas_por_mppt', 'strings_por_mppt'])
const contagemPorMppt = (v) => normalizarEntradasPorMppt({ entradas_por_mppt: v }) ?? v

/** Compara a leitura com o esperado. Campo que o cadastro não tem não conta. */
export function compararLeitura(tipo, esperado = {}, lido = {}) {
  return Object.entries(esperado).map(([key, esp]) => {
    const l = lido?.[key]
    const igual = POR_MPPT.has(key) ? equivalente(contagemPorMppt(esp), contagemPorMppt(l)) || equivalente(esp, l) : equivalente(esp, l)
    const resultado = !presente(l) ? RESULTADO.FALTOU : igual ? RESULTADO.ACERTO : RESULTADO.ERRO
    return { key, label: rotuloDoCampo(tipo, key), esperado: esp, lido: presente(l) ? l : null, resultado }
  })
}

const pct = (a, t) => (t ? Math.round((1000 * a) / t) / 10 : null)

/**
 * @param {Array<{estado:string, campos?:Array<{key,resultado}>}>} casos
 * Caso não lido (cota, link morto) fica fora da % — conta em `nao_lidos`.
 */
export function resumirPlacar(casos = []) {
  const porCampo = {}
  let acertos = 0, erros = 0, faltas = 0, lidos = 0
  for (const c of casos) {
    if (!c?.campos) continue
    lidos++
    for (const f of c.campos) {
      const p = (porCampo[f.key] ??= { acerto: 0, erro: 0, faltou: 0 })
      p[f.resultado]++
      if (f.resultado === RESULTADO.ACERTO) acertos++
      else if (f.resultado === RESULTADO.ERRO) erros++
      else faltas++
    }
  }
  for (const p of Object.values(porCampo)) p.pct = pct(p.acerto, p.acerto + p.erro + p.faltou)
  const total = acertos + erros + faltas
  return { casos: casos.length, lidos, nao_lidos: casos.length - lidos, campos_avaliados: total, acertos, erros, faltas, acerto_pct: pct(acertos, total), por_campo: porCampo }
}

/**
 * Texto das correções conhecidas para o prompt. Só ERRO entra (FALTOU não ensina
 * nada concreto). Deixa-um-fora: `excluirModelo` tira as correções do próprio modelo.
 * @param {Array<{modelo, key, label, lido, esperado}>} erros
 */
export function montarDicas(erros = [], { excluirModelo = null, max = 8 } = {}) {
  const fora = String(excluirModelo ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  const vistos = new Set()
  const linhas = []
  for (const e of erros) {
    if (fora && String(e.modelo ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '') === fora) continue
    const id = `${e.key}|${e.lido}|${e.esperado}`
    if (vistos.has(id) || !presente(e.lido) || !presente(e.esperado)) continue
    vistos.add(id)
    linhas.push(`- ${e.modelo}: "${e.label ?? e.key}" foi lido como ${e.lido}; o correto na ficha é ${e.esperado}.`)
    if (linhas.length >= max) break
  }
  if (!linhas.length) return ''
  return [
    'CORREÇÕES JÁ CONFERIDAS POR UMA PESSOA EM FICHAS DESTE FABRICANTE (erros que a leitura automática cometeu antes).',
    'Use para não repetir o mesmo tipo de engano (rótulo, unidade, coluna). Os valores são de OUTROS modelos: leia sempre o valor DESTE documento.',
    ...linhas,
  ].join('\n')
}
