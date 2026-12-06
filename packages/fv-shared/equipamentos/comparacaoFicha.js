/**
 * comparacaoFicha.js — comparação campo a campo entre o cadastro e a ficha do
 * fabricante, e as lacunas que impedem o cálculo.
 *
 * Fonte única para a tela de edição (painel "Buscar na ficha do fabricante") e
 * para a Safira (robô que pesquisa fichas e monta a fila de aprovação). Só o
 * que está no esquema único de campos entra. Nada é gravado aqui.
 */
import { aplicarCampo, classificarCampos, errosDeCampos } from '../ai/camposEquipamento.js'

export const SITUACAO = Object.freeze({ NOVO: 'novo', CONFERE: 'confere', DIVERGE: 'diverge' })

/**
 * Campos sem os quais o motor estrito recusa o unifilar (engenhariaNormativa,
 * `montarModeloEletrico({ estrito: true })`). `complementares` só geram aviso.
 */
export const CAMPOS_ESSENCIAIS = Object.freeze({
  modulo: Object.freeze({ obrigatorios: ['potencia_wp', 'voc', 'vmp', 'isc', 'coef_temp_voc'], complementares: ['noct', 'fusivel_serie_max'] }),
  inversor: Object.freeze({ obrigatorios: ['potencia_kw', 'corrente_ac_saida'], complementares: [] }),
})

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
  const atuais = classificarCampos(tipo, especAtual || {}, {}, ctx)
  const propostos = new Map(classificarCampos(tipo, especFicha || {}, {}, ctx).map((c) => [c.key, c]))
  const linhas = []
  for (const c of atuais) {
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
  return linhas
}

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
  const valores = new Map(classificarCampos(tipo, especificacoes || {}).map((c) => [c.key, c.valor]))
  const falta = (k) => {
    const n = Number(valores.get(k))
    return !(presente(valores.get(k)) && Number.isFinite(n) && n !== 0)
  }
  return { obrigatorios: regra.obrigatorios.filter(falta), complementares: regra.complementares.filter(falta) }
}
