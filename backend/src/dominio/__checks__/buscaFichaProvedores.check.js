/**
 * buscaFichaProvedores.check.js — 2026-12-08
 *
 * Brave Search e ChatGPT (web_search) como buscadores da ficha: só devolvem
 * links; sem chave são pulados; cota/recusa = buscador indisponível (não
 * "ficha inexistente"). Brave vem antes do Gemini (cota da busca esgotada).
 *
 *   node backend/src/dominio/__checks__/buscaFichaProvedores.check.js
 */
import { viaBrave, viaOpenAI, BUSCADORES_PADRAO, BuscadorIndisponivel, localizarFichaNaWeb } from '../../services/buscaWebFicha.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const resp = (status, corpo) => async () => ({ ok: status < 300, status, json: async () => corpo })
const alvo = { fabricante: 'Trina Solar', modelo: 'TSM-NEG21C' }

ok(BUSCADORES_PADRAO.map(([n]) => n).join(',') === 'fotus,belenergy,brave,gemini,openai,claude', 'ordem: fotus → belenergy → brave → gemini → openai → claude')

ok((await viaBrave(alvo, { env: {} })) === null, 'Brave sem chave: pulado (null)')
let pedido = null
const braveOk = async (url, init) => { pedido = { url, init }; return { ok: true, status: 200, json: async () => ({ web: { results: [{ url: 'https://static.trinasolar.com/NEG21C.pdf' }, { url: 'https://x.com/p' }] } }) } }
const b = await viaBrave(alvo, { env: { BRAVE_SEARCH_API_KEY: 'k' }, fetchFn: braveOk })
ok(b.includes('https://static.trinasolar.com/NEG21C.pdf'), 'Brave devolve os links dos resultados')
ok(pedido.init.headers['X-Subscription-Token'] === 'k' && decodeURIComponent(pedido.url).includes('Trina Solar TSM-NEG21C datasheet pdf'), 'Brave: chave no cabeçalho, consulta fabricante + modelo + datasheet pdf')
let e = null
try { await viaBrave(alvo, { env: { BRAVE_SEARCH_API_KEY: 'k' }, fetchFn: resp(429, {}) }) } catch (x) { e = x }
ok(e instanceof BuscadorIndisponivel && /429/.test(e.message), 'Brave 429 = indisponível')

ok((await viaOpenAI(alvo, { env: {} })) === null, 'ChatGPT sem chave: pulado (null)')
let corpo = null
const oa = async (_u, init) => { corpo = JSON.parse(init.body); return { ok: true, status: 200, json: async () => ({ output: [
  { type: 'web_search_call', action: { sources: [{ url: 'https://a.com/x.pdf' }] } },
  { type: 'message', content: [{ type: 'output_text', text: 'https://b.com/y.pdf', annotations: [{ type: 'url_citation', url: 'https://c.com/z' }] }] },
] }) } }
const o = await viaOpenAI(alvo, { env: { OPENAI_API_KEY: 'k' }, fetchFn: oa })
ok(['https://a.com/x.pdf', 'https://b.com/y.pdf', 'https://c.com/z'].every((u) => o.includes(u)), 'ChatGPT: links do texto, das citações e das fontes')
ok(corpo.tools?.[0]?.type === 'web_search' && corpo.model === 'gpt-4.1-mini', 'ChatGPT: ferramenta web_search, modelo padrão')
e = null
try { await viaOpenAI(alvo, { env: { OPENAI_API_KEY: 'k' }, fetchFn: resp(401, { error: { message: 'bad key' } }) }) } catch (x) { e = x }
ok(e instanceof BuscadorIndisponivel && /401/.test(e.message), 'ChatGPT recusado = indisponível')

// Sem chave não conta como buscador usado: com os demais fora do ar, segue BUSCA_INDISPONIVEL.
const fora = async () => { throw new BuscadorIndisponivel('gemini', 'cota (429)') }
const semChave = await localizarFichaNaWeb(alvo, { buscadores: [['brave', async () => null], ['gemini', fora]] })
ok(semChave.buscadores.join() === 'gemini (sem resposta)' && semChave.indisponiveis.length === 1, 'buscador sem chave fica fora da conta (não vira "sem ficha")')

// Brave achou PDF: não gasta os outros.
let chamouOutro = false
const r = await localizarFichaNaWeb(alvo, { buscadores: [['brave', async () => ['https://static.trinasolar.com/NEG21C.pdf']], ['openai', async () => { chamouOutro = true; return [] }]] })
ok(r.candidatos[0]?.pdf && !chamouOutro, 'achou PDF no 1º buscador: para ali')

console.log(falhas ? `\n${falhas} falha(s)` : '\nOK')
process.exit(falhas ? 1 : 0)
