/**
 * comparacaoFicha.js — comparação campo a campo entre o cadastro e a ficha do
 * fabricante, e as lacunas que impedem o cálculo.
 *
 * Fonte única para a tela de edição (painel "Buscar na ficha do fabricante") e
 * para a Safira (robô que pesquisa fichas e monta a fila de aprovação). Só o
 * que está no esquema único de campos entra. Nada é gravado aqui.
 */
import { aplicarCampo, classificarCampos, errosDeCampos } from '../ai/camposEquipamento.js'
import { normalizarEntradasPorMppt } from './inversores/dicionarioInversor.js'

export const SITUACAO = Object.freeze({ NOVO: 'novo', CONFERE: 'confere', DIVERGE: 'diverge' })

/**
 * Campos sem os quais o motor estrito recusa o unifilar (engenhariaNormativa,
 * `montarModeloEletrico({ estrito: true })`). `complementares` só geram aviso.
 */
export const CAMPOS_ESSENCIAIS = Object.freeze({
  modulo: Object.freeze({ obrigatorios: ['potencia_wp', 'voc', 'vmp', 'isc', 'coef_temp_voc'], complementares: ['noct', 'fusivel_serie_max'] }),
  // Complementares do inversor: a janela CC que o dimensionamento confere
  // (string: MPPT, tensões, corrente por MPPT; micro: entradas, faixa MPPT,
  // corrente de entrada e potência de módulo — nunca oversizing, ver micro).
  inversor: Object.freeze({
    obrigatorios: ['potencia_kw', 'corrente_ac_saida'],
    complementares: ['fases', 'n_mppts', 'entradas_por_mppt', 'tensao_max_entrada', 'tensao_mppt_min', 'tensao_mppt_max', 'corrente_max_por_mppt', 'corrente_isc_max'],
    complementaresMicro: ['entradas', 'tensao_mppt_min', 'tensao_mppt_max', 'corrente_max_entrada', 'potencia_modulo_max_w'],
  }),
  // Bateria: só a capacidade trava a escolha no projeto (utilizavelProjeto); o resto casa com o inversor.
  bateria: Object.freeze({
    obrigatorios: ['capacidade_kwh'],
    complementares: ['tensao_nominal_v', 'tensao_min_v', 'tensao_max_v', 'corrente_carga_max_a', 'corrente_descarga_max_a', 'profundidade_descarga_pct', 'ciclos_vida'],
  }),
})

/** Microinversor pela especificação (topologia, subtipo ou nº de entradas). */
export function ehMicro(espec = {}) {
  const t = `${espec?.tipo_topologia ?? ''} ${espec?.subtipo ?? ''}`.toUpperCase()
  return /MICRO/.test(t) || (Number(espec?.entradas) > 0 && !(Number(espec?.n_mppts) > 1 && /STRING/.test(t)))
}

const presente = (v) => v != null && !(typeof v === 'string' && v.trim() === '') && !(Array.isArray(v) && !v.length)

/** Mesmo valor? Número com tolerância de 0,5 %; texto sem caixa nem espaços. */
export function mesmoValor(a, b) {
  const na = Number(a)
  const nb = Number(b)
  if (Number.isFinite(na) && Number.isFinite(nb) && String(a).trim() !== '' && String(b).trim() !== '') {
    if (na === nb) return true
    return Math.abs(na - nb) <= Math.max(Math.abs(na), Math.abs(nb)) * 0.005
  }
  const t = (v) => String(Array.isArray(v) ? v.join('/') : v).trim().toLowerCase().replace(/\s+/g, ' ')
  return t(a) === t(b)
}

/** Valor bruto do campo na especificação (chave ou nome antigo). */
function valorBruto(espec, campo) {
  let v = espec?.[campo.key]
  for (const a of campo.aliases || []) if (!presente(v)) v = espec?.[a]
  return presente(v) ? v : null
}

/**
 * @param {string} tipo            'inversor' | 'modulo'
 * @param {object} especAtual      especificacoes do cadastro
 * @param {object} especFicha      especificacoes propostas pela ficha
 * @param {{micro?:boolean}} ctx
 * @returns {Array<{campo, atual, proposto, bruto, situacao, marcado}>}
 *   Só campos que a ficha traz e que passam na faixa física. `novo` vem
 *   marcado; `diverge` desmarcado (o operador decide); `confere` não se aplica.
 */
export function compararComFicha(tipo, especAtual = {}, especFicha = {}, ctx = {}) {
  // Micro sem topologia no cadastro: a ficha (ou as entradas) decide, para os campos de micro entrarem.
  if (ctx?.micro === undefined && tipo === 'inversor') ctx = { ...ctx, micro: ehMicro(especAtual) || ehMicro(especFicha) }
  // Strings por MPPT é nome antigo (não vira linha): se a ficha só traz ele, o
  // valor segue como entradas por MPPT ("2/1" → [2, 1]).
  if (tipo === 'inversor' && especFicha && !presente(especFicha.entradas_por_mppt) && presente(especFicha.strings_por_mppt)) {
    const ent = normalizarEntradasPorMppt({ n_mppts: especFicha.n_mppts, strings_por_mppt: especFicha.strings_por_mppt })
    if (ent) especFicha = { ...especFicha, entradas_por_mppt: ent }
  }
  const atuais = classificarCampos(tipo, especAtual || {}, {}, ctx)
  const propostos = new Map(classificarCampos(tipo, especFicha || {}, {}, ctx).map((c) => [c.key, c]))
  const linhas = []
  for (const c of atuais) {
    if (c.compat) continue   // nome antigo do mesmo dado (strings_por_mppt): não vira linha duplicada
    const p = propostos.get(c.key)
    if (!p || !presente(p.valor)) continue
    if (errosDeCampos([p]).length) continue
    const situacao = !presente(c.valor) ? SITUACAO.NOVO
      : mesmoValor(c.valor, p.valor) ? SITUACAO.CONFERE : SITUACAO.DIVERGE
    linhas.push({
      campo: c, atual: presente(c.valor) ? c.valor : null, proposto: p.valor,
      bruto: valorBruto(especFicha, c), situacao, marcado: situacao === SITUACAO.NOVO,
    })
  }
  // Ficha com grupos de MPPT: a linha dos grupos já diz nº de MPPT, strings,
  // corrente e Isc por MPPT. As quatro linhas antigas sairiam redundantes (e
  // poderiam ser aprovadas em desacordo com os grupos) — ficam de fora.
  if (linhas.some((l) => l.campo.key === 'grupos_mppt')) {
    return linhas.filter((l) => !CAMPOS_COBERTOS_POR_GRUPOS.includes(l.campo.key))
  }
  return linhas
}

/** Campos antigos que os grupos de MPPT determinam. */
export const CAMPOS_COBERTOS_POR_GRUPOS = Object.freeze(['n_mppts', 'entradas_por_mppt', 'corrente_max_por_mppt', 'corrente_isc_max'])

/**
 * Aplica as linhas marcadas às especificações e devolve SÓ a proveniência
 * nova (o PUT mescla; reenviar a antiga a reescreveria).
 * @returns {{especificacoes:object, fonte:object, aplicados:number}}
 */
export function aplicarFicha(especAtual, linhas, {
  url = null, modelo = null, em = new Date().toISOString(), fonte: rotuloFonte = 'ficha_fabricante',
} = {}) {
  let especificacoes = { ...(especAtual || {}) }
  const fonte = {}
  for (const l of linhas || []) {
    if (!l.marcado || l.situacao === SITUACAO.CONFERE) continue
    especificacoes = aplicarCampo(especificacoes, l.campo, l.bruto ?? l.proposto)
    fonte[l.campo.key] = { fonte: rotuloFonte, url, modelo_datasheet: modelo, em }
  }
  return { especificacoes, fonte, aplicados: Object.keys(fonte).length }
}

/**
 * Campos essenciais ausentes no cadastro. Valor zero ou não numérico conta
 * como ausente (é o que o motor estrito faz).
 * @returns {{ obrigatorios: string[], complementares: string[] }}
 */
export function lacunasDoEquipamento(tipo, especificacoes = {}) {
  const regra = CAMPOS_ESSENCIAIS[tipo]
  if (!regra) return { obrigatorios: [], complementares: [] }
  const micro = tipo === 'inversor' && ehMicro(especificacoes)
  const valores = new Map(classificarCampos(tipo, especificacoes || {}, {}, { micro }).map((c) => [c.key, c.valor]))
  // Número tem de ser número ≠ 0; texto (ex.: entradas por MPPT "2/2") basta estar presente.
  const falta = (k) => {
    const v = valores.get(k)
    if (!presente(v)) return true
    const n = Number(v)
    return typeof v !== 'string' || /^[\d.,\s-]+$/.test(v) ? !(Number.isFinite(n) && n !== 0) : false
  }
  const complementares = micro && regra.complementaresMicro ? regra.complementaresMicro : regra.complementares
  return { obrigatorios: regra.obrigatorios.filter(falta), complementares: complementares.filter(falta) }
}
