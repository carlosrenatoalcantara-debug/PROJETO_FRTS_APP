/**
 * integridade.js — a Safira arrumando o catálogo (puro, sem banco).
 *
 *  • Marca: "DEYE" e "Deye" são o mesmo fabricante. A grafia certa é a mais
 *    usada no catálogo; no empate, a que não está toda em maiúsculas. Siglas
 *    (TCL, BYD, NEP) seguem maiúsculas porque são a forma mais usada.
 *  • Unificar: dois cadastros do mesmo equipamento viram um. O que fica só
 *    GANHA o que lhe falta; valor dos dois lados que não bate vira conflito
 *    para conferir na ficha — nunca é sobrescrito.
 *  • Reapontar: troca, em qualquer documento, a referência ao cadastro que sai
 *    pela do que fica (campos de referência conhecidos, em qualquer nível).
 */
import { chaveFabricante, fabricanteAusente } from '../equipamento/identidade.js'
import { certificadosDe } from '../catalogo/certificacao.js'

const presente = (v) => v !== null && v !== undefined && !(typeof v === 'string' && !v.trim())
  && !(Array.isArray(v) && !v.length) && !(typeof v === 'number' && !Number.isFinite(v))

/**
 * Chave da MARCA: ignora a razão social pendurada no nome
 * ("SAJ - Guangzhou Sanjing Electric Co.,Ltd." → "saj"; "Deye (Ningbo)" → "deye").
 */
export const chaveMarca = (f) => chaveFabricante(String(f ?? '').split(/\s+[-–]\s+|\s*\(|,/)[0])

const todaMaiuscula = (s) => /[A-Z]/.test(s) && s === s.toUpperCase()

/** Grafia certa de um fabricante entre as variantes encontradas. */
export function grafiaCanonica(grafias = []) {
  const conta = new Map()
  for (const g of grafias.map((x) => String(x ?? '').trim()).filter(Boolean)) conta.set(g, (conta.get(g) ?? 0) + 1)
  return [...conta.entries()].sort((a, b) => (b[1] - a[1])
    || (Number(todaMaiuscula(a[0])) - Number(todaMaiuscula(b[0])))
    || a[0].localeCompare(b[0]))[0]?.[0] ?? null
}

/**
 * Cadastros cuja marca está escrita diferente da grafia certa.
 * @param {Array<{_id, fabricante}>} equipamentos  catálogo inteiro (todas as categorias)
 * @returns {Array<{ chave, canonica, grafias: Record<string, number>, trocar: Array<{_id, de}> }>}
 */
export function normalizacoesDeMarca(equipamentos = []) {
  const grupos = new Map()
  for (const e of equipamentos) {
    if (!e?._id || fabricanteAusente(e.fabricante)) continue
    const k = chaveMarca(e.fabricante)
    if (!k) continue
    if (!grupos.has(k)) grupos.set(k, [])
    grupos.get(k).push(e)
  }
  const saida = []
  for (const [chave, membros] of grupos) {
    const nomes = membros.map((m) => String(m.fabricante).trim())
    if (new Set(nomes).size < 2) continue
    const canonica = grafiaCanonica(nomes)
    const grafias = {}
    for (const n of nomes) grafias[n] = (grafias[n] ?? 0) + 1
    saida.push({
      chave, canonica, grafias,
      trocar: membros.filter((m) => String(m.fabricante).trim() !== canonica).map((m) => ({ _id: String(m._id), de: m.fabricante })),
    })
  }
  return saida.sort((a, b) => a.canonica.localeCompare(b.canonica))
}

function mesmo(a, b) {
  const na = Number(a); const nb = Number(b)
  if (typeof a !== 'boolean' && typeof b !== 'boolean' && a !== '' && b !== '' && Number.isFinite(na) && Number.isFinite(nb)) {
    const m = Math.max(Math.abs(na), Math.abs(nb))
    return m === 0 || Math.abs(na - nb) / m <= 0.005
  }
  return JSON.stringify(a) === JSON.stringify(b)
}

/** Campos fora de `especificacoes` que também passam para o que fica, se lhe faltarem. */
const CAMPOS_RAIZ = ['datasheet_url', 'garantia_produto', 'garantia_performance', 'ficha_fabricante', 'datasheet_original', 'ficha_pdf']
const vazioRaiz = (k, v) => (k === 'datasheet_original' ? !v?.hash : k === 'ficha_pdf' ? !v?.caminho : k.startsWith('garantia_') ? !(Number(v?.value) > 0)
  : k === 'ficha_fabricante' ? !v?.formato : !presente(v))

/**
 * O que muda no cadastro que fica.
 * @returns {{ especificacoes, raiz: Record<string, any>, preenchidos: string[], conflitos: Array<{key, manter, remover}>, fabricante: string|null }}
 */
export function planoUnificacao(manter, remover) {
  if (!manter?._id || !remover?._id) throw new Error('manter e remover são obrigatórios')
  if (String(manter._id) === String(remover._id)) throw new Error('manter e remover são o mesmo cadastro')
  const a = { ...(manter.especificacoes ?? {}) }
  const b = remover.especificacoes ?? {}
  const preenchidos = []; const conflitos = []
  for (const [k, v] of Object.entries(b)) {
    if (!presente(v)) continue
    if (!presente(a[k])) { a[k] = v; preenchidos.push(k) } else if (!mesmo(a[k], v)) conflitos.push({ key: k, manter: a[k], remover: v })
  }
  const raiz = {}
  for (const k of CAMPOS_RAIZ) {
    if (vazioRaiz(k, manter[k]) && !vazioRaiz(k, remover[k])) { raiz[k] = remover[k]; preenchidos.push(k) }
  }
  // Certificados somam: o que só o removido tem passa para o que fica.
  const chaveCert = (c) => [c?.tipo, c?.norma, c?.numero, c?.norma || c?.numero ? '' : c?.hash].map((x) => x ?? '').join('|')
  const seus = new Set(certificadosDe(manter).map(chaveCert))
  const vindos = certificadosDe(remover).filter((c) => !seus.has(chaveCert(c)))
  if (vindos.length) { raiz.documentos_tecnicos = [...(manter.documentos_tecnicos ?? []), ...vindos]; preenchidos.push('certificados') }
  const fabricante = fabricanteAusente(manter.fabricante) && !fabricanteAusente(remover.fabricante) ? remover.fabricante : null
  if (fabricante) preenchidos.push('fabricante')
  return { especificacoes: a, raiz, preenchidos, conflitos, fabricante }
}

/** Campos que guardam o _id de um equipamento do catálogo (em qualquer nível). */
export const CHAVES_REFERENCIA = ['equipamento_id', 'equipamento_ref', 'modulo_ref', 'inversor_ref', 'otimizador_ref']

const ehId = (v, alvo) => v != null && typeof v !== 'object' ? String(v) === alvo
  : v != null && typeof v.toHexString === 'function' && v.toHexString() === alvo

/**
 * Troca `de` por `para` no documento (cópia). `criarId(texto)` produz o tipo
 * guardado (ObjectId) quando o original era ObjectId; texto continua texto.
 * O campo `id` (texto) também é trocado — é como o arranjo legado aponta.
 * @returns {{ doc, trocas: number, raizesAlteradas: string[] }}
 */
export function reapontarIds(doc, de, para, criarId = (s) => s) {
  const alvo = String(de); const novo = String(para)
  let trocas = 0
  const raizes = new Set()
  const andar = (v, raiz) => {
    if (Array.isArray(v)) return v.map((x) => andar(x, raiz))
    if (!v || typeof v !== 'object' || typeof v.toHexString === 'function' || v instanceof Date || Buffer.isBuffer?.(v)) return v
    const out = {}
    for (const [k, x] of Object.entries(v)) {
      if ((CHAVES_REFERENCIA.includes(k) || k === 'id') && ehId(x, alvo)) {
        out[k] = typeof x === 'string' ? novo : criarId(novo); trocas++; raizes.add(raiz)
      } else out[k] = andar(x, raiz)
    }
    return out
  }
  const saida = {}
  for (const [k, v] of Object.entries(doc ?? {})) {
    if (k === '_id') { saida[k] = v; continue }
    if (CHAVES_REFERENCIA.includes(k) && ehId(v, alvo)) { saida[k] = typeof v === 'string' ? novo : criarId(novo); trocas++; raizes.add(k); continue }
    saida[k] = andar(v, k)
  }
  return { doc: saida, trocas, raizesAlteradas: [...raizes] }
}

const ROTULO_FABRICANTE = 'Fabricante'
const PENDENTE = 'pendente'
/** Status em que a correção da marca transforma a proposta em algo a aprovar. */
const VIRAM_PENDENTE = new Set(['sem_novidade', 'sem_ficha', 'erro'])

/**
 * Acrescenta à proposta a correção da marca para a grafia certa do catálogo
 * (se a ficha não propôs fabricante). Puro: devolve outra proposta.
 */
export function comMarcaCerta(proposta, eq, canonica) {
  const atual = String(eq?.fabricante ?? '').trim()
  if (!proposta || !canonica || !atual || atual === canonica || fabricanteAusente(atual)) return proposta
  if ((proposta.campos ?? []).some((c) => c.key === 'fabricante')) return proposta
  const campo = { key: 'fabricante', label: ROTULO_FABRICANTE, atual: eq.fabricante, proposto: canonica, situacao: 'diverge', outra_versao_diz: null }
  return {
    ...proposta,
    campos: [campo, ...(proposta.campos ?? [])],
    status: VIRAM_PENDENTE.has(proposta.status) ? PENDENTE : proposta.status,
  }
}

/** Proposta só de marca, para cadastro completo escrito com outra grafia. */
export function propostaDeMarca(eq, canonica, grafias = {}) {
  const lista = Object.entries(grafias).map(([g, n]) => `"${g}" (${n})`).join(', ')
  return comMarcaCerta({
    equipamento_id: eq._id, tipo: eq.tipo, fabricante: eq.fabricante ?? null, modelo: eq.modelo ?? null,
    lacunas: { obrigatorios: [], complementares: [] }, status: 'sem_novidade', campos: [], confere: 0,
    fonte: { origem: 'grafia_catalogo' },
    mensagem: `A mesma marca está escrita de jeitos diferentes no catálogo: ${lista}. A grafia mais usada é "${canonica}" — é a que vai no formulário da concessionária.`,
  }, eq, canonica)
}

/** _id → grafia certa, só para quem está escrito diferente. */
export function mapaMarcaCerta(equipamentos = []) {
  const m = new Map()
  for (const n of normalizacoesDeMarca(equipamentos)) for (const t of n.trocar) m.set(t._id, { canonica: n.canonica, grafias: n.grafias })
  return m
}

/**
 * Equipamentos que um projeto usa: ids de referência (em qualquer nível de
 * `equipamentos` e `arranjos`) e, para item sem id, fabricante+modelo.
 * @returns {{ ids: string[], semId: Array<{fabricante, modelo}> }}
 */
export function equipamentosDoProjeto(projeto) {
  const ids = new Set(); const semId = []
  const andar = (v) => {
    if (Array.isArray(v)) { v.forEach(andar); return }
    if (!v || typeof v !== 'object' || typeof v.toHexString === 'function' || v instanceof Date) return
    let achou = false
    for (const k of [...CHAVES_REFERENCIA, 'id']) {
      const x = v[k]
      const s = x == null ? '' : typeof x.toHexString === 'function' ? x.toHexString() : String(x)
      if (/^[a-f0-9]{24}$/i.test(s)) { ids.add(s.toLowerCase()); achou = true }
    }
    if (!achou && v.modelo && (v.fabricante || v.marca)) semId.push({ fabricante: v.fabricante || v.marca, modelo: v.modelo })
    for (const x of Object.values(v)) if (x && typeof x === 'object') andar(x)
  }
  andar(projeto?.equipamentos); andar(projeto?.arranjos)
  return { ids: [...ids], semId }
}
