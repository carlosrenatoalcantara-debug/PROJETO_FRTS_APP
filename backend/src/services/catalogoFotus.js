/**
 * catalogoFotus.js — fichas que a distribuidora Fotus publica em uma página só
 * (2027-01-01). São as placas e inversores vendidos no Brasil; o operador achava lá
 * o que a busca da web não trazia (Pulling, ZNShine, Leapton).
 *
 * Só INDICA links, como os outros buscadores: o dado vem do PDF baixado e lido, e a
 * escolha do modelo continua com `escolherVariante`. A página é lida no máximo uma vez
 * por dia e só quando há o que pesquisar (robots.txt: busca permitida).
 */
import { mesmaMarca, versaoLVDiferente } from '../dominio/equipamento/identidade.js'

export const URL_FOTUS = 'https://fotus.com.br/suporte/'
const VALIDADE_MS = 24 * 3600000
const ESPERA_ERRO_MS = 30 * 60000
const TIMEOUT_MS = 20000
const LIMITE_HTML = 5 * 1024 * 1024
const MAX_LINKS = 3
const MIN_CODIGO = 5
const MIN_CODIGO_BATERIA = 4   // "SE-F5", "W5-E6": a marca igual já restringe

const chave = (v) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
const decodificar = (t) => String(t).replace(/&#0?38;|&amp;/g, '&').replace(/&#8211;|&ndash;/g, '-').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'")

/** Itens "[MARCA] Datasheet - …" da página: [{ marca, titulo, url }]. */
export function fichasDaPagina(html) {
  const vistos = new Set()
  const out = []
  for (const [tag] of String(html ?? '').matchAll(/<a\b[^>]*>/gi)) {
    const href = tag.match(/\bhref="([^"]+\.pdf)"/i)?.[1]
    const m = decodificar(tag.match(/\btitle="([^"]+)"/i)?.[1] ?? '').match(/^\s*\[([^\]]+)\]\s*(.+)$/)
    if (!href || !m || !/data\s*sheet|ficha t[ée]cnica/i.test(m[2])) continue
    let url
    try { url = new URL(decodificar(href), URL_FOTUS) } catch { continue }
    if (url.protocol !== 'https:' || !/(^|\.)fotus\.com\.br$/i.test(url.hostname) || vistos.has(url.href)) continue
    vistos.add(url.href)
    out.push({ marca: m[1].trim(), titulo: m[2].replace(/^.*?(?:data\s*sheet|ficha t[ée]cnica)\s*[-–:]?\s*/i, '').trim(), url: url.href })
  }
  return out
}

// Potência de placa no nome: 300 a 750, sozinha ou em faixa ("(560W-585W)", "590W~630W", "560_580").
const FAIXA = /(?<!\d)([3-7]\d{2})\s*W?\s*[-~–_]\s*([3-7]\d{2})(?!\d)\s*\)?\s*W?/gi
const SOLTA = /(?<!\d)([3-7]\d{2})(?!\d)(?:\s*W(?:P)?(?![A-Z]))?/gi
const semPotencia = (t) => chave(String(t ?? '').replace(FAIXA, ' ').replace(SOLTA, ' '))

/** O título cobre esta potência? null = o título não diz potência nenhuma. */
function cobre(titulo, p) {
  const faixas = [...titulo.matchAll(FAIXA)].map((m) => [Number(m[1]), Number(m[2])]).filter(([a, b]) => a < b)
  const soltas = [...titulo.matchAll(SOLTA)].map((m) => Number(m[1]))
  if (!faixas.length && !soltas.length) return null
  return faixas.some(([a, b]) => p >= a && p <= b) || soltas.includes(Math.round(p))
}

/** "SUN-(6 e 7.5)K-G05P1" com alvo de 6 kW → "SUN-6K-G05P1"; "(12-25)K" vale para toda a faixa. */
const GRUPO_KW = /\(?\s*(\d+(?:[.,]\d+)?)\s*K?\s*(-|~|a|e|\/)\s*(\d+(?:[.,]\d+)?)\s*K?\s*\)?\s*K?(?=-)/i
function tituloNaPotencia(titulo, modelo) {
  const k = String(modelo ?? '').match(/(?<![\d.,])(\d+(?:[.,]\d+)?)\s*K/i)?.[1]
  const g = titulo.match(GRUPO_KW)
  if (!k || !g || !/K/i.test(g[0])) return titulo
  const [n, a, b] = [k, g[1], g[3]].map((x) => Number(x.replace(',', '.')))
  const serve = /^[e/]$/i.test(g[2]) ? n === a || n === b : a < b && n >= a && n <= b
  return serve ? titulo.replace(g[0], `${k}K`) : titulo
}

/**
 * Fichas da página para o equipamento. `certas`: mesma marca e código (e, na placa, a
 * potência). `provaveis`: mesmo código em outra potência — a ficha costuma trazer a
 * família toda, mas os outros buscadores ainda precisam procurar.
 */
export function fichasDoModelo(lista, { fabricante, modelo, tipo, potenciaWp } = {}) {
  const placa = tipo === 'modulo'
  const codigo = placa ? semPotencia(modelo) : chave(modelo)
  const p = Number(potenciaWp)
  const certas = []; const provaveis = []
  if (codigo.length < (tipo === 'bateria' ? MIN_CODIGO_BATERIA : MIN_CODIGO)) return { certas, provaveis }
  for (const f of lista ?? []) {
    if (!mesmaMarca(f.marca, fabricante) || versaoLVDiferente(f.titulo, modelo)) continue
    if (!(placa ? semPotencia(f.titulo) : chave(tituloNaPotencia(f.titulo, modelo))).includes(codigo)) continue
    if (placa && p > 0 && cobre(f.titulo, p) === false) provaveis.push(f.url)
    else certas.push(f.url)
  }
  return { certas: certas.slice(0, MAX_LINKS), provaveis: provaveis.slice(0, MAX_LINKS) }
}

let guardado = { ate: 0, lista: [] }

async function listaFotus({ fetchFn = fetch, agora = Date.now() } = {}) {
  if (agora < guardado.ate) return guardado.lista
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
  try {
    const res = await fetchFn(URL_FOTUS, { signal: ctrl.signal, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; FichaTecnica/1.0)' } })
    if (!res.ok) throw new Error(`respondeu ${res.status}`)
    const html = await res.text()
    if (html.length > LIMITE_HTML) throw new Error('página grande demais')
    const lista = fichasDaPagina(html)
    if (!lista.length) throw new Error('nenhuma ficha na página (mudou de formato?)')
    guardado = { ate: agora + VALIDADE_MS, lista }
  } catch (e) {
    // Fora do ar: usa a última lista boa, se houver, e tenta de novo em 30 min.
    console.warn('[busca-ficha] fotus:', e?.message)
    guardado = { ate: agora + ESPERA_ERRO_MS, lista: guardado.lista }
  } finally { clearTimeout(t) }
  return guardado.lista
}

/**
 * Buscador "fotus". Sem ficha lá → null (pulado): não conta como "procurou na web",
 * senão uma pane dos outros buscadores viraria "ficha não existe".
 */
export async function viaFotus(alvo, opcoes = {}) {
  const { certas, provaveis } = fichasDoModelo(await listaFotus(opcoes), alvo)
  if (!certas.length && !provaveis.length) return null
  const urls = certas.length ? certas : provaveis
  urls.parcial = !certas.length
  if (certas.length) urls.frescas = new Set(certas)
  return urls
}
