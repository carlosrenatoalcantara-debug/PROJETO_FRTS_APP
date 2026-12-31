/**
 * confrontoMppt.js — segunda fonte para os MPPTs do inversor (2026-12-31).
 *
 * A leitura da ficha (PDF) diz quantos MPPTs, strings por MPPT, corrente e Isc
 * de cada um. Uma pergunta INDEPENDENTE à busca web diz o mesmo; aqui as duas
 * são comparadas. Regras:
 *   · nunca corrige nada: divergência vira alerta e a proposta vai para revisão;
 *   · confirma: o site do FABRICANTE (endereço com a marca) OU, sem ele, ao
 *     menos DOIS sites diferentes (distribuidores) que a busca de fato usou,
 *     todos iguais à leitura — decisão do usuário, 2026-12-31 — desde que o
 *     valor não destoe muito dos inversores parecidos do catálogo;
 *   · um site só, fonte que a busca não usou ou resposta sem fonte = "indício";
 *   · ordem dos MPPTs pode mudar entre fontes: compara como conjunto;
 *   · campo que uma das fontes não informa não diverge (fica "não conferido");
 *   · tolerância: strings exatas; corrente e Isc ±2 % (arredondamento de ficha).
 * Puro: sem I/O.
 */
import { mpptsDosGrupos, validarGruposMppt } from '../../equipamentos/inversores/index.js'

export const SITUACAO_CONFRONTO = Object.freeze({
  CONFERE: 'confere',           // fabricante, ou 2+ distribuidores, e tudo igual
  INDICIO: 'indicio',           // igual, mas um site só / não visitado / destoa dos parecidos
  DIVERGE: 'diverge',           // algum dado diferente (qualquer fonte)
  INCONCLUSIVO: 'inconclusivo', // a web não respondeu nada aproveitável
})
const TOLERANCIA = 0.02

const num = (v) => {
  if (v === null || v === undefined || v === '') return null
  const n = typeof v === 'number' ? v : Number(String(v).trim().replace(',', '.').replace(/\s*a$/i, ''))
  return Number.isFinite(n) && n > 0 ? n : null
}
const intPos = (v) => { const n = num(v); return n !== null && Number.isInteger(n) ? n : null }

/**
 * Resposta da IA (texto com JSON) → { porFonte: [{url, mppts}], mppts, fonte_url }.
 * Aceita uma entrada por site (`fontes`) ou o formato simples (`mppts` + `fonte_url`).
 * Qualquer coisa fora do esperado → null (não chuta); site ilegível é descartado.
 */
const lerMppts = (lista) => {
  if (!Array.isArray(lista) || !lista.length || lista.length > 32) return null
  const mppts = lista.map((m) => ({ strings: intPos(m?.strings), corrente_max: num(m?.corrente_max_a), isc_max: num(m?.isc_max_a) }))
  return mppts.some((m) => m.strings === null || m.strings > 8) ? null : mppts
}
const urlOk = (u) => (typeof u === 'string' && /^https?:\/\//i.test(u.trim()) ? u.trim() : null)

export function lerRespostaMppt(texto) {
  const s = String(texto ?? '')
  const ini = s.indexOf('{')
  const fim = s.lastIndexOf('}')
  if (ini < 0 || fim <= ini) return null
  let j
  try { j = JSON.parse(s.slice(ini, fim + 1)) } catch { return null }
  const porFonte = Array.isArray(j?.fontes)
    ? j.fontes.slice(0, 10).map((f) => ({ url: urlOk(f?.url), mppts: lerMppts(f?.mppts) })).filter((f) => f.mppts)
    : (() => { const m = lerMppts(j?.mppts); return m ? [{ url: urlOk(j?.fonte_url), mppts: m }] : [] })()
  if (!porFonte.length) return null
  return { porFonte, mppts: porFonte[0].mppts, fonte_url: porFonte[0].url }
}

/** O endereço é do fabricante? (marca no nome do site, como na escolha dos links da ficha). */
export function fonteDoFabricante(url, fabricante) {
  const marca = String(fabricante ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
  if (marca.length < 3 || !url) return false
  try { return new URL(url).hostname.toLowerCase().replace(/[^a-z0-9]/g, '').includes(marca) } catch { return false }
}

const perto = (a, b) => Math.abs(a - b) <= TOLERANCIA * Math.max(a, b)
const ordenar = (ls) => [...ls].sort((a, b) => (b.strings - a.strings) || ((b.corrente_max ?? 0) - (a.corrente_max ?? 0)) || ((b.isc_max ?? 0) - (a.isc_max ?? 0)))
const fmt = (v) => (v == null ? '?' : String(v).replace('.', ','))

/** Domínio do site, sem "www." (duas páginas da mesma loja contam como um site). */
export function dominio(url) {
  try { return new URL(url).hostname.toLowerCase().replace(/^www\./, '') } catch { return null }
}

/** Diferenças entre a ficha (linhas por MPPT) e o que um site diz. */
function diferencasCom(ficha, daWeb) {
  const diferencas = []
  let naoConferidos = 0
  if (ficha.length !== daWeb.length) return { diferencas: [`nº de MPPTs: ficha ${ficha.length}, web ${daWeb.length}`], naoConferidos }
  ficha.forEach((f, i) => {
    const w = daWeb[i]
    const r = `MPPT ${i + 1}`
    if (f.strings !== w.strings) diferencas.push(`${r} strings: ficha ${f.strings}, web ${w.strings}`)
    for (const [k, nome] of [['corrente_max', 'corrente'], ['isc_max', 'Isc']]) {
      if (f[k] == null || w[k] == null) { naoConferidos++; continue }
      if (!perto(f[k], w[k])) diferencas.push(`${r} ${nome}: ficha ${fmt(f[k])} A, web ${fmt(w[k])} A`)
    }
  })
  return { diferencas, naoConferidos }
}

/** Mediana (lista não vazia). */
const mediana = (xs) => { const o = [...xs].sort((a, b) => a - b); const m = Math.floor(o.length / 2); return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2 }
export const MIN_PARES = 3
export const DESVIO_PARES = 0.5

/**
 * A leitura destoa muito dos inversores PARECIDOS do catálogo (mesmo fabricante,
 * potência próxima)? Compara a maior corrente e o maior Isc por MPPT com a
 * mediana dos pares; mais de 50 % de diferença com ≥ 3 pares → motivo. Sem
 * pares suficientes, não acusa (ausência não vira suspeita).
 * @param {Array} gruposFicha
 * @param {Array<Array>} paresGrupos  grupos_mppt de cada par
 * @returns {string|null}
 */
export function discrepanciaComPares(gruposFicha, paresGrupos = []) {
  const v = Array.isArray(gruposFicha) ? validarGruposMppt(gruposFicha) : { ok: false }
  if (!v.ok) return null
  const maior = (gs, k) => { const xs = mpptsDosGrupos(gs).map((l) => l[k]).filter((x) => x != null); return xs.length ? Math.max(...xs) : null }
  for (const [k, nome] of [['isc_max', 'Isc'], ['corrente_max', 'corrente']]) {
    const meu = maior(v.grupos, k)
    const dosPares = paresGrupos.map((g) => { const vg = validarGruposMppt(g); return vg.ok ? maior(vg.grupos, k) : null }).filter((x) => x != null)
    if (meu == null || dosPares.length < MIN_PARES) continue
    const med = mediana(dosPares)
    if (med > 0 && Math.abs(meu - med) / med > DESVIO_PARES) {
      return `${nome} máx. por MPPT ${fmt(meu)} A, longe dos ${dosPares.length} inversores parecidos do catálogo (mediana ${fmt(med)} A)`
    }
  }
  return null
}

/**
 * @param {Array} gruposFicha  grupos_mppt lidos no PDF
 * @param {{porFonte, mppts, fonte_url}|null} web  resposta de `lerRespostaMppt`
 * @param {{fabricante?: string, fontes?: string[], pares?: Array<Array>}} ctx
 *   fontes = links que a busca de fato usou; pares = grupos dos inversores parecidos
 * @returns {{situacao, base: 'fabricante'|'distribuidores'|null, diferencas: string[], oficial: boolean,
 *            fonte: string|null, sites: string[], nao_conferidos: number, pares: string|null}}
 */
export function confrontarMppts(gruposFicha, web, { fabricante = null, fontes = [], pares = [] } = {}) {
  const v = Array.isArray(gruposFicha) ? validarGruposMppt(gruposFicha) : { ok: false }
  const vazio = { diferencas: [], oficial: false, base: null, sites: [], nao_conferidos: 0, pares: null }
  const porFonte = web?.porFonte ?? (web?.mppts?.length ? [{ url: web.fonte_url ?? null, mppts: web.mppts }] : [])
  if (!v.ok || !porFonte.length) return { ...vazio, situacao: SITUACAO_CONFRONTO.INCONCLUSIVO, fonte: web?.fonte_url ?? null }
  const ficha = ordenar(mpptsDosGrupos(v.grupos))
  // Site que a busca de fato visitou (não só citado de memória pela IA).
  const usados = new Set(fontes.map(dominio).filter(Boolean))
  const visitado = (u) => !!u && usados.has(dominio(u))

  const diferencas = []
  let naoConferidos = 0
  const iguais = []
  for (const f of porFonte) {
    const d = diferencasCom(ficha, ordenar(f.mppts))
    naoConferidos = Math.max(naoConferidos, d.naoConferidos)
    if (d.diferencas.length) diferencas.push(...d.diferencas.map((x) => (porFonte.length > 1 && f.url ? `${x} (${dominio(f.url)})` : x)))
    else iguais.push(f.url)
  }
  // Oficial: o site do fabricante concordou (o link pode vir do JSON ou só das fontes da busca).
  // Link do fabricante só vale se a busca visitou o site (a IA pode citar endereço de memória).
  const oficialNoJson = iguais.find((u) => fonteDoFabricante(u, fabricante) && visitado(u))
  const oficialNaBusca = porFonte.length === 1 && iguais.length === 1 && !iguais[0] ? fontes.find((u) => fonteDoFabricante(u, fabricante)) : null
  const oficial = oficialNoJson ?? oficialNaBusca ?? null
  const sites = [...new Set(iguais.filter((u) => visitado(u) && !fonteDoFabricante(u, fabricante)).map(dominio))]
  const base = { ...vazio, diferencas, nao_conferidos: naoConferidos, sites }
  if (diferencas.length) return { ...base, situacao: SITUACAO_CONFRONTO.DIVERGE, oficial: !!oficial, fonte: oficial ?? porFonte[0].url ?? null }
  if (oficial) return { ...base, situacao: SITUACAO_CONFRONTO.CONFERE, base: 'fabricante', oficial: true, fonte: oficial }
  if (sites.length >= 2) {
    const fora = discrepanciaComPares(v.grupos, pares)
    const fonte = iguais.find(visitado) ?? null
    if (fora) return { ...base, situacao: SITUACAO_CONFRONTO.INDICIO, fonte, pares: fora }
    return { ...base, situacao: SITUACAO_CONFRONTO.CONFERE, base: 'distribuidores', fonte }
  }
  return { ...base, situacao: SITUACAO_CONFRONTO.INDICIO, fonte: iguais[0] ?? fontes[0] ?? null }
}

/** Texto do alerta da proposta (divergência sempre vai para revisão). */
export function alertaDoConfronto(c) {
  if (c?.situacao !== SITUACAO_CONFRONTO.DIVERGE) return null
  return `Conferência na web ${c.oficial ? '(site do fabricante)' : '(fonte não oficial)'} diverge da leitura da ficha: ${c.diferencas.join('; ')}. Confira no PDF antes de aprovar.`
}
