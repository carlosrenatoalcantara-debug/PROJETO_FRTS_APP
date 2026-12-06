/**
 * buscaWebFicha.js — o AE procura a ficha técnica na web quando o cadastro não
 * tem nenhuma.
 *
 * Quem procura: Gemini com Google Search ("modo IA" do Google) e, de reserva,
 * Claude com busca web. Os dois só INDICAM links; o dado técnico continua vindo
 * do PDF baixado e lido pelo pipeline de sempre — nunca da resposta da IA.
 *
 * Saída: candidatos ordenados (PDF no site do fabricante primeiro). Sem I/O de
 * banco; chaves só via aiKeys; nada de segredo em log.
 */
import { getAnthropicKey, getGoogleKey } from '../ai/aiKeys.js'
import { modelosBuscaGemini, ehErroDeModelo, ehErroDeCapacidade } from '../ai/geminiModelos.js'
import { CLAUDE_MODELO_PADRAO } from '../ai/adapters/claudeAdapter.js'
import { urlPermitida } from '../dominio/equipamento/fichaFabricante.js'

const TIMEOUT_MS = 45000
const MAX_CANDIDATOS = 8

const pergunta = ({ fabricante, modelo }) => [
  `Encontre a ficha técnica oficial (datasheet em PDF) do equipamento solar "${modelo}" do fabricante "${fabricante || 'desconhecido'}".`,
  'Prefira o site oficial do fabricante; distribuidores só se o fabricante não publicar.',
  'Responda SOMENTE com os links diretos dos arquivos PDF encontrados, um por linha, do mais confiável ao menos.',
  'Se não achar PDF, liste as páginas oficiais do produto. Não invente links.',
].join('\n')

const RE_URL = /https?:\/\/[^\s<>"'`)\]]+/gi
const limparUrl = (u) => String(u).replace(/[.,;:]+$/, '')

const ESPERA_MAX_MS = 65000
/** Tempo que o Google pede no 429 (RetryInfo.retryDelay "37s"); sem isso, 30 s. */
export function esperaPedida(corpo) {
  const d = (corpo?.error?.details ?? []).find((x) => x?.retryDelay)?.retryDelay
  const s = Number(String(d ?? '').replace(/s$/, ''))
  return Number.isFinite(s) && s > 0 ? Math.ceil(s * 1000) + 1000 : 30000
}

/** Claude sem crédito: não insiste por 30 min (cada chamada só devolveria o mesmo erro). */
let claudeSemCreditoAte = 0

/** O buscador não respondeu (cota, crédito, rede) — diferente de "procurou e não achou". */
export class BuscadorIndisponivel extends Error {
  constructor(nome, motivo) { super(`${nome}: ${motivo}`); this.nome = nome; this.motivo = motivo }
}

/** Gemini + Google Search (REST: a ferramenta google_search não depende da versão do SDK). */
export async function viaGemini(alvo, { fetchFn = fetch, jaEsperou = false, dormir = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const key = getGoogleKey()
  if (!key) return []
  const esgotados = []
  const corpo = { contents: [{ parts: [{ text: pergunta(alvo) }] }], tools: [{ google_search: {} }] }
  for (const modelo of modelosBuscaGemini()) {
    const ctrl = new AbortController()
    const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
    try {
      const res = await fetchFn(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`, {
        method: 'POST', signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(corpo),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        const msg = `${res.status} ${j?.error?.message ?? ''}`
        if (ehErroDeModelo(msg) || ehErroDeCapacidade(msg)) continue
        // Cota gratuita (429): cada modelo tem a sua — tenta o próximo; no último, espera o tempo pedido e repete uma vez.
        if (res.status === 429) {
          esgotados.push({ modelo, espera: esperaPedida(j) })
          continue
        }
        console.warn('[busca-ficha] gemini recusou:', res.status)
        throw new BuscadorIndisponivel('gemini', res.status === 429 ? 'cota esgotada (429)' : `recusou (${res.status})`)
      }
      const cand = j?.candidates?.[0]
      const texto = (cand?.content?.parts ?? []).map((p) => p.text ?? '').join('\n')
      const fontes = (cand?.groundingMetadata?.groundingChunks ?? []).map((c) => c?.web?.uri).filter(Boolean)
      return [...(texto.match(RE_URL) ?? []), ...fontes].map(limparUrl)
    } catch (e) {
      if (e instanceof BuscadorIndisponivel) throw e
      if (!ehErroDeCapacidade(e)) { console.warn('[busca-ficha] gemini falhou:', e?.message); throw new BuscadorIndisponivel('gemini', String(e?.message ?? e).slice(0, 120)) }
    } finally {
      clearTimeout(t)
    }
  }
  if (esgotados.length && !jaEsperou) {
    const espera = Math.min(Math.max(...esgotados.map((x) => x.espera)), ESPERA_MAX_MS)
    console.warn(`[busca-ficha] gemini: cota gratuita no limite, aguardando ${Math.round(espera / 1000)} s`)
    await dormir(espera)
    return viaGemini(alvo, { fetchFn, jaEsperou: true, dormir })
  }
  throw new BuscadorIndisponivel('gemini', esgotados.length ? 'cota gratuita esgotada (429)' : 'todos os modelos sem capacidade agora')
}

/** Claude + web_search (ferramenta do servidor da Anthropic). */
async function viaClaude(alvo) {
  const key = getAnthropicKey()
  if (!key) return []
  if (Date.now() < claudeSemCreditoAte) throw new BuscadorIndisponivel('claude', 'sem crédito na conta da Anthropic')
  try {
    const { default: Anthropic } = await import('@anthropic-ai/sdk')
    const client = new Anthropic({ apiKey: key, timeout: TIMEOUT_MS })
    const r = await client.messages.create({
      model: CLAUDE_MODELO_PADRAO, max_tokens: 1024,
      tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 4 }],
      messages: [{ role: 'user', content: pergunta(alvo) }],
    })
    const urls = []
    for (const b of r?.content ?? []) {
      if (b.type === 'text') urls.push(...(b.text.match(RE_URL) ?? []))
      if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) {
        for (const x of b.content) if (x?.url) urls.push(x.url)
      }
    }
    return urls.map(limparUrl)
  } catch (e) {
    console.warn('[busca-ficha] claude falhou:', e?.message)
    const msg = String(e?.message ?? e)
    if (/credit balance/i.test(msg)) { claudeSemCreditoAte = Date.now() + 30 * 60000; throw new BuscadorIndisponivel('claude', 'sem crédito na conta da Anthropic') }
    throw new BuscadorIndisponivel('claude', msg.slice(0, 120))
  }
}

/**
 * Ordena e filtra: só links que o servidor aceita baixar; PDF antes de página;
 * site do fabricante antes de terceiros; sem repetidos.
 */
export function ordenarCandidatos(urls, { fabricante } = {}) {
  const marca = String(fabricante ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
  const vistos = new Set()
  const lista = []
  for (const u of urls ?? []) {
    const v = urlPermitida(u)
    if (!v.ok || vistos.has(v.url)) continue
    vistos.add(v.url)
    const host = new URL(v.url).hostname.toLowerCase()
    const pdf = /\.pdf($|[?#])/i.test(v.url)
    const oficial = marca.length >= 3 && host.replace(/[^a-z0-9]/g, '').includes(marca)
    lista.push({ url: v.url, pdf, oficial, peso: (pdf ? 2 : 0) + (oficial ? 1 : 0) })
  }
  return lista.sort((a, b) => b.peso - a.peso).slice(0, MAX_CANDIDATOS)
}

/**
 * @param {{fabricante:string, modelo:string}} alvo
 * @param {{buscadores?: Array<Function>}} [cfg]  injetável em teste
 * @returns {Promise<{candidatos: Array<{url,pdf,oficial}>, buscadores: string[], indisponiveis: string[]}>}
 */
export async function localizarFichaNaWeb(alvo, { buscadores = [['gemini', viaGemini], ['claude', viaClaude]] } = {}) {
  const usados = []
  const indisponiveis = []
  let candidatos = []
  for (const [nome, buscar] of buscadores) {
    let urls = []
    try { urls = (await buscar(alvo)) ?? [] } catch (e) {
      if (!(e instanceof BuscadorIndisponivel)) throw e
      indisponiveis.push(e.message)
    }
    usados.push(nome)
    candidatos = ordenarCandidatos([...candidatos.map((c) => c.url), ...urls], alvo)
    if (candidatos.some((c) => c.pdf)) break   // achou PDF: não gasta o segundo buscador
  }
  return { candidatos, buscadores: usados, indisponiveis }
}

/** Links .pdf dentro de uma página HTML (a busca às vezes devolve a página do produto). */
export function pdfsDaPagina(html, base, modelo) {
  const chave = String(modelo ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)
  const links = new Set()
  for (const m of String(html).matchAll(/href\s*=\s*["']([^"']+\.pdf[^"']*)["']/gi)) {
    try { links.add(new URL(m[1], base).toString()) } catch { /* link quebrado */ }
  }
  const lista = [...links]
  const doModelo = lista.filter((u) => chave && u.toUpperCase().replace(/[^A-Z0-9]/g, '').includes(chave))
  return (doModelo.length ? doModelo : lista.filter((u) => /datasheet|ficha|spec/i.test(u))).slice(0, 3)
}
