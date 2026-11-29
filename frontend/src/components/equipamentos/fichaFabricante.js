/**
 * fichaFabricante.js — comparação campo a campo entre o cadastro e a ficha do
 * fabricante lida pelo AE (POST /api/equipamentos/:id/ficha).
 *
 * Só o que está no esquema único de campos entra. Nada é gravado aqui: a tela
 * mostra a lista, o operador marca o que aceita e o Salvar normal persiste.
 */
import { aplicarCampo, classificarCampos, errosDeCampos } from '@fortesolar/fv-shared/ai/campos-equipamento'

export const SITUACAO = Object.freeze({ NOVO: 'novo', CONFERE: 'confere', DIVERGE: 'diverge' })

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
 * @param {object} especAtual      especificacoes do formulário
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
export function aplicarFicha(especAtual, linhas, { url = null, modelo = null, em = new Date().toISOString() } = {}) {
  let especificacoes = { ...(especAtual || {}) }
  const fonte = {}
  for (const l of linhas || []) {
    if (!l.marcado || l.situacao === SITUACAO.CONFERE) continue
    especificacoes = aplicarCampo(especificacoes, l.campo, l.bruto ?? l.proposto)
    fonte[l.campo.key] = { fonte: 'ficha_fabricante', url, modelo_datasheet: modelo, em }
  }
  return { especificacoes, fonte, aplicados: Object.keys(fonte).length }
}
