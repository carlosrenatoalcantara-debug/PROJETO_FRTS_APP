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
import { getAnthropicKey, getGoogleKey, getOpenAIKey } from '../ai/aiKeys.js'
import { modelosBuscaGemini, ehErroDeModelo, ehErroDeCapacidade } from '../ai/geminiModelos.js'
import { CLAUDE_MODELO_PADRAO } from '../ai/adapters/claudeAdapter.js'
import { urlPermitida } from '../dominio/equipamento/fichaFabricante.js'
import { registrarUsoGemini } from '../ai/filaGemini.js'
import { lerCota, registrarBuscas } from './cotaBuscaGemini.js'
import { viaFotus } from './catalogoFotus.js'
import { viaBelenus } from './catalogoBelenus.js'

const TIMEOUT_MS = 45000
const MAX_CANDIDATOS = 10

const pergunta = ({ fabricante, modelo, tipo, foco }) => foco === 'pagina' ? [
  `Pesquise no Google a página oficial do produto "${modelo}" no site do fabricante "${fabricante || 'desconhecido'}", onde fica o download da ficha técnica (datasheet).`,
  'Use os resultados da pesquisa, não a sua memória. Liste os links, um por linha: a página do produto e, se aparecer, o PDF da ficha. Não invente links.',
].join('\n') : [
  `Pesquise no Google a ficha técnica (datasheet) ${tipo === 'bateria' ? 'da bateria de armazenamento' : 'do equipamento solar'} "${modelo}" do fabricante "${fabricante || 'desconhecido'}".`,
  'Use os resultados da pesquisa, não a sua memória: links lembrados costumam estar desatualizados.',
  'Liste, um por linha: (1) o link do PDF atual da ficha técnica e (2) a página oficial do produto no site do fabricante.',
  'Prefira o site oficial do fabricante; distribuidores só se o fabricante não publicar. Não invente links.',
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
/** Gemini com a cota da busca esgotada: não espera de novo por 30 min (cada espera custa até 65 s por equipamento). */
let geminiSemCotaAte = 0

/** O buscador não respondeu (cota, crédito, rede) — diferente de "procurou e não achou". */
export class BuscadorIndisponivel extends Error {
  constructor(nome, motivo) { super(`${nome}: ${motivo}`); this.nome = nome; this.motivo = motivo }
}

/**
 * O Google devolve os resultados da pesquisa como link de redirecionamento
 * (vertexaisearch.cloud.google.com/grounding-api-redirect/...). Segue UM passo
 * para obter o endereço real; link comum passa direto. null = não resolveu.
 */
export async function resolverRedirecionamento(uri, { fetchFn = fetch } = {}) {
  let host = ''
  try { host = new URL(uri).hostname } catch { return null }
  if (!/(^|\.)vertexaisearch\.cloud\.google\.com$/i.test(host)) return uri
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), 8000)
  try {
    const res = await fetchFn(uri, { redirect: 'manual', signal: ctrl.signal })
    const destino = res.headers?.get?.('location')
    return destino ? new URL(destino, uri).toString() : null
  } catch { return null } finally { clearTimeout(t) }
}

/** Gemini + Google Search (REST: a ferramenta google_search não depende da versão do SDK). */
export async function viaGemini(alvo, { fetchFn = fetch, jaEsperou = false, dormir = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const key = getGoogleKey()
  if (!key) return []
  const real = fetchFn === fetch
  if (real && Date.now() < geminiSemCotaAte) throw new BuscadorIndisponivel('gemini', 'cota gratuita da busca esgotada (429)')
  // Trava de custo (2026-12-31): passou da cota grátis do mês, não busca (só com GEMINI_BUSCA_PAGA=sim).
  if (real) {
    const cota = await lerCota()
    if (!cota.podeBuscar) throw new BuscadorIndisponivel('gemini', `cota grátis do mês usada (${cota.usadas}/${cota.cota} buscas); volta no mês que vem`)
  }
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
      registrarUsoGemini(j?.usageMetadata)   // tokens da busca também são cobrados (2027-01-01)
      const cand = j?.candidates?.[0]
      const texto = (cand?.content?.parts ?? []).map((p) => p.text ?? '').join('\n')
      // Cada consulta que o Google fez é cobrada além da cota: conta todas.
      if (real) await registrarBuscas(cand?.groundingMetadata?.webSearchQueries?.length ?? 1)
      const fontes = (cand?.groundingMetadata?.groundingChunks ?? []).map((c) => c?.web?.uri).filter(Boolean)
      // Os links dos resultados da pesquisa vêm por redirecionamento do Google: resolve para o endereço real.
      // Eles são o que a pesquisa achou agora; os links do texto vêm da memória do modelo (podem estar mortos).
      const frescas = (await Promise.all(fontes.map((u) => resolverRedirecionamento(u, { fetchFn })))).filter(Boolean).map(limparUrl)
      const lista = [...frescas, ...(texto.match(RE_URL) ?? []).map(limparUrl)]
      lista.frescas = new Set(frescas)
      return lista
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
  if (esgotados.length && real) geminiSemCotaAte = Date.now() + 30 * 60000
  throw new BuscadorIndisponivel('gemini', esgotados.length ? 'cota gratuita esgotada (429)' : 'todos os modelos sem capacidade agora')
}

/**
 * Brave Search (2026-12-08) — busca comum, sem IA: só devolve links. Chave em
 * BRAVE_SEARCH_API_KEY (faixa gratuita). Vem primeiro: a cota da busca do
 * Gemini e o crédito da Anthropic esgotaram; quem lê o PDF é outro passo.
 */
export async function viaBrave(alvo, { fetchFn = fetch, env = process.env } = {}) {
  const key = String(env.BRAVE_SEARCH_API_KEY ?? '').trim()
  if (!key) return null   // sem chave: pulado (não conta como "procurou e não achou")
  const q = `${alvo.fabricante ?? ''} ${alvo.modelo ?? ''} ${alvo.foco === 'pagina' ? 'download' : 'datasheet pdf'}`.replace(/\s+/g, ' ').trim()
  const urls = []
  for (const consulta of [q, `${q} filetype:pdf`]) {
    const ctrl = new AbortController()
    const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
    try {
      const res = await fetchFn(`https://api.search.brave.com/res/v1/web/search?count=10&q=${encodeURIComponent(consulta)}`, {
        signal: ctrl.signal, headers: { Accept: 'application/json', 'X-Subscription-Token': key },
      })
      if (!res.ok) {
        throw new BuscadorIndisponivel('brave', res.status === 429 ? 'cota esgotada (429)' : `recusou (${res.status})`)
      }
      const j = await res.json().catch(() => ({}))
      urls.push(...(j?.web?.results ?? []).map((r) => r?.url).filter(Boolean))
      if (urls.some((u) => /\.pdf($|[?#])/i.test(u))) break
    } catch (e) {
      if (e instanceof BuscadorIndisponivel) throw e
      throw new BuscadorIndisponivel('brave', String(e?.message ?? e).slice(0, 120))
    } finally {
      clearTimeout(t)
    }
  }
  const lista = urls.map(limparUrl)
  lista.frescas = new Set(lista)   // busca comum: tudo é resultado de agora
  return lista
}

/** ChatGPT + web_search (Responses API da OpenAI). Chave em OPENAI_API_KEY; modelo em OPENAI_BUSCA_MODELO. */
export async function viaOpenAI(alvo, { fetchFn = fetch, env = process.env } = {}) {
  const key = env === process.env ? getOpenAIKey() : String(env.OPENAI_API_KEY ?? '').trim()
  if (!key) return null   // sem chave: pulado
  const modelo = String(env.OPENAI_BUSCA_MODELO ?? '').trim() || 'gpt-4.1-mini'
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
  try {
    const res = await fetchFn('https://api.openai.com/v1/responses', {
      method: 'POST', signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: modelo, tools: [{ type: 'web_search' }], input: pergunta(alvo) }),
    })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) {
      const motivo = res.status === 429 ? 'cota ou crédito esgotado (429)' : `recusou (${res.status} ${String(j?.error?.message ?? '').slice(0, 80)})`
      throw new BuscadorIndisponivel('openai', motivo)
    }
    const urls = []
    for (const item of j?.output ?? []) {
      for (const c of item?.content ?? []) {
        if (c?.text) urls.push(...(c.text.match(RE_URL) ?? []))
        for (const a of c?.annotations ?? []) if (a?.url) urls.push(a.url)
      }
      for (const src of item?.action?.sources ?? []) if (src?.url) urls.push(src.url)
    }
    return urls.map(limparUrl)
  } catch (e) {
    if (e instanceof BuscadorIndisponivel) throw e
    throw new BuscadorIndisponivel('openai', String(e?.message ?? e).slice(0, 120))
  } finally {
    clearTimeout(t)
  }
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
export function ordenarCandidatos(urls, { fabricante, frescas = null } = {}) {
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
    // "fresca" = veio dos resultados da pesquisa de agora, não da memória do modelo.
    const fresca = !!frescas && (frescas.has(u) || frescas.has(v.url))
    lista.push({ url: v.url, pdf, oficial, fresca, peso: (pdf ? 2 : 0) + (oficial ? 1 : 0) + (fresca ? 2 : 0) })
  }
  return lista.sort((a, b) => b.peso - a.peso).slice(0, MAX_CANDIDATOS)
}

/**
 * @param {{fabricante:string, modelo:string}} alvo
 * @param {{buscadores?: Array<Function>}} [cfg]  injetável em teste
 * @returns {Promise<{candidatos: Array<{url,pdf,oficial}>, buscadores: string[], indisponiveis: string[]}>}
 */
// Ordem: fichas da Fotus e da BelEnergy (de graça, sem IA) → busca comum (Brave) → Gemini → ChatGPT → Claude. Sem chave, o buscador é pulado.
/** Marca do buscador que falhou na lista de buscadores da mensagem. */
export const SEM_RESPOSTA = '(sem resposta)'
export const BUSCADORES_PADRAO = Object.freeze([['fotus', viaFotus], ['belenergy', viaBelenus], ['brave', viaBrave], ['gemini', viaGemini], ['openai', viaOpenAI], ['claude', viaClaude]])
/** `pular`: nomes de buscadores que já procuraram este modelo (os PDFs deles não serviram). */
export async function localizarFichaNaWeb(alvo, { buscadores = BUSCADORES_PADRAO, pular = [] } = {}) {
  const usados = []
  const indisponiveis = []
  let candidatos = []
  let firmes = []   // sem os links "parciais" (mesmo código, outra potência), que não encerram a busca
  const frescas = new Set()
  for (const [nome, buscar] of buscadores) {
    if (pular.includes(nome)) continue
    let urls = []
    let falhou = false
    try {
      const r = await buscar(alvo)
      if (r === null) continue   // buscador sem chave configurada
      urls = r ?? []
      for (const f of urls.frescas ?? []) frescas.add(f)
    } catch (e) {
      if (!(e instanceof BuscadorIndisponivel)) throw e
      indisponiveis.push(e.message)
      falhou = true
    }
    // Quem não respondeu (cota, faturamento) fica marcado: "sem ficha" depois disso
    // não quer dizer que o Gemini procurou (2026-12-31).
    usados.push(falhou ? `${nome} ${SEM_RESPOSTA}` : nome)
    candidatos = ordenarCandidatos([...candidatos.map((c) => c.url), ...urls], { ...alvo, frescas })
    if (!urls.parcial) firmes = [...firmes, ...urls]
    if (ordenarCandidatos(firmes, alvo).some((c) => c.pdf)) break   // achou PDF: não gasta o segundo buscador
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
  if (doModelo.length) return doModelo.slice(0, 3)
  const comNome = lista.filter((u) => /datasheet|ficha|spec/i.test(u))
  // Página de um produto só (ENF Solar) linka o PDF com nome qualquer ("166-EN-144-V2.pdf").
  return (comNome.length || lista.length > 2 ? comNome : lista).slice(0, 3)
}

/**
 * Confronto dos MPPTs (2026-12-31): pergunta INDEPENDENTE à busca do Google,
 * pelo Gemini, sobre os MPPTs do inversor — sem mostrar a leitura do PDF (para
 * não induzir a resposta). Respeita a cota grátis do mês. Só Gemini: é o único
 * buscador daqui que devolve as fontes junto com a resposta.
 * @returns {Promise<{texto: string, fontes: string[]}|null>}  null = não perguntou (sem chave/cota)
 */
export const perguntaMppt = ({ fabricante, modelo }) => [
  `Pesquise no Google a ficha técnica (datasheet) do inversor solar "${modelo}" do fabricante "${fabricante || 'desconhecido'}".`,
  'Use só o que a pesquisa mostrar: primeiro o site ou o PDF do fabricante; se não houver, sites de distribuidores. Não use a memória.',
  'Responda SÓ com um JSON, sem texto fora dele, com UMA entrada por site consultado (até 4), cada uma com o que AQUELE site diz:',
  '{"fontes":[{"url":"https://...","mppts":[{"strings":2,"corrente_max_a":25,"isc_max_a":32}]}]}',
  'Em "mppts", uma entrada por MPPT, na ordem da ficha: strings (entradas) daquele MPPT, corrente máxima de entrada (A) e corrente de curto-circuito máxima (Isc, A) daquele MPPT.',
  'Se o site não informar um valor, use null. Não copie o valor de um site para outro. Se não achar este modelo exato, responda {"fontes":[]}.',
].join('\n')

export const perguntarMpptsNaWeb = (alvo, opcoes) => perguntarNaWeb(perguntaMppt(alvo), opcoes)

/** Pergunta livre à busca do Google pelo Gemini, com as fontes. null = não respondeu (sem chave, cota ou serviço). */
export async function perguntarNaWeb(pergunta, { fetchFn = fetch, cota = lerCota, registrar = registrarBuscas } = {}) {
  const key = getGoogleKey()
  if (!key) return null
  if (Date.now() < geminiSemCotaAte) return null
  const c = await cota()
  if (!c.podeBuscar) return null
  const corpo = { contents: [{ parts: [{ text: pergunta }] }], tools: [{ google_search: {} }] }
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
        if (res.status === 429 || ehErroDeModelo(msg) || ehErroDeCapacidade(msg)) continue
        return null
      }
      registrarUsoGemini(j?.usageMetadata)
      const cand = j?.candidates?.[0]
      await registrar(cand?.groundingMetadata?.webSearchQueries?.length ?? 1)
      const texto = (cand?.content?.parts ?? []).map((p) => p.text ?? '').join('\n')
      const brutas = (cand?.groundingMetadata?.groundingChunks ?? []).map((x) => x?.web?.uri).filter(Boolean)
      const fontes = (await Promise.all(brutas.map((u) => resolverRedirecionamento(u, { fetchFn })))).filter(Boolean).map(limparUrl)
      return { texto, fontes }
    } catch (e) {
      if (!ehErroDeCapacidade(e)) return null
    } finally {
      clearTimeout(t)
    }
  }
  return null
}
