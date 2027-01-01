/**
 * catalogoBelenus.js — lê a lista de produtos e as fichas do site da BelEnergy
 * (2027-01-01), pelas mesmas rotas públicas que a página usa (robots.txt: permitido).
 * O site recusa pedidos rápidos (429): um de cada vez, com pausa, e a lista vale um dia.
 */
import { SITE, produtoDaVitrine, datasheetDoDetalhe, produtosDoEquipamento } from '../dominio/safira/belenus.js'

const API = `${SITE}api/catalogo/`
const VALIDADE_MS = 24 * 3600000
const ESPERA_ERRO_MS = 30 * 60000
const TIMEOUT_MS = 20000
const PAUSA_MS = 1200
const MAX_FICHAS = 2
const POR_PAGINA = 200
const dormirPadrao = (ms) => new Promise((r) => setTimeout(r, ms))

/** Pedido com pausa antes e nova tentativa no 429. */
function cliente({ fetchFn = fetch, dormir = dormirPadrao } = {}) {
  return async (rota, corpo = null) => {
    for (let i = 0; ; i++) {
      await dormir(i ? PAUSA_MS * 5 * i : PAUSA_MS)
      const ctrl = new AbortController()
      const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
      try {
        const res = await fetchFn(`${API}${rota}`, {
          method: corpo ? 'POST' : 'GET', signal: ctrl.signal, ...(corpo ? { body: JSON.stringify(corpo) } : {}),
          headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0 (compatible; FichaTecnica/1.0)' },
        })
        if (res.status === 429 && i < 3) continue
        if (!res.ok) throw new Error(`respondeu ${res.status}`)
        return await res.json()
      } finally { clearTimeout(t) }
    }
  }
}

/** Categorias do menu solar: [{ familia, tipo, categoria }]. Acessório e medidor ficam de fora. */
async function categorias(pedir) {
  const menu = (await pedir('ItensMenu'))?.data ?? []
  const solar = menu.find((d) => /energia solar/i.test(d?.departamentoNome ?? ''))
  const itens = Object.values(solar ?? {}).filter(Array.isArray).flat()
  const out = []
  for (const m of itens) {
    const nome = String(m?.departamentoNome ?? '')
    if (/painel/i.test(nome) && m.familiaId > 0) out.push({ familia: m.familiaId, tipo: 'modulo', categoria: nome })
    const tipo = /inversor/i.test(nome) ? 'inversor' : /bateria/i.test(nome) ? 'bateria' : null
    if (!tipo || !m.departamentoId) continue
    const andar = (n) => {
      if (Array.isArray(n)) { n.forEach(andar); return }
      if (!n || typeof n !== 'object') return
      const c = String(n.nomeDepartamento ?? '')
      // BESS é armário comercial com inversor dentro: não é bateria de catálogo.
      if (n.familiaId > 0 && !/medidor|acess|bess/i.test(c)) out.push({ familia: n.familiaId, tipo: /bateria/i.test(c) ? 'bateria' : tipo, categoria: c })
      Object.values(n).forEach(andar)
    }
    andar(await pedir('CatalogoDepartamento/submenu', { departamentoId: m.departamentoId, layoutMenu: m.tipoLayout ?? 'layout4' }))
  }
  return [...new Map(out.map((c) => [c.familia, c])).values()]
}

let guardado = { ate: 0, lista: [] }
let emCurso = null
/** Só para os testes. */
export const limparListaBelenus = () => { guardado = { ate: 0, lista: [] }; emCurso = null }

async function carregar(opcoes, agora) {
  try {
    const pedir = cliente(opcoes)
    const vistos = new Map()
    for (const c of await categorias(pedir)) {
      const v = await pedir('catalogo/vitrine', { siteId: null, familia: c.familia, filtros: [], skip: 1, take: POR_PAGINA, order: 0 })
      for (const o of (v?.produtos ?? []).flatMap((p) => p?.opcoes ?? [])) {
        const p = produtoDaVitrine(o, c)
        if (p && !vistos.has(p.sku)) vistos.set(p.sku, p)
      }
    }
    if (!vistos.size) throw new Error('nenhum produto na lista (mudou de formato?)')
    guardado = { ate: agora + VALIDADE_MS, lista: [...vistos.values()] }
  } catch (e) {
    console.warn('[busca-ficha] belenergy:', e?.message)
    guardado = { ate: agora + ESPERA_ERRO_MS, lista: guardado.lista }
  }
  return guardado.lista
}

/** Produtos do site (lista do dia). Fora do ar: a última boa; vazia se nunca leu. */
export async function listaBelenus({ agora = Date.now(), ...opcoes } = {}) {
  if (agora < guardado.ate) return guardado.lista
  emCurso ??= carregar(opcoes, agora).finally(() => { emCurso = null })
  return emCurso
}

/** Link do PDF da ficha de um produto; null = o produto não tem ficha. Site fora do ar: erro. */
export async function fichaDoProduto(produto, opcoes = {}) {
  return datasheetDoDetalhe(await cliente(opcoes)('NormasTecnicas/NormasProduto', { sku: produto.sku, familiaId: produto.familia }))
}

/**
 * Buscador "belenergy": fichas dos produtos da mesma marca e potência. O modelo só se
 * confirma lendo o PDF: se não for ele, a busca segue para os outros buscadores.
 * Sem produto ou fora do ar → null (não conta como "procurou na web").
 */
export async function viaBelenus(alvo, opcoes = {}) {
  const lista = await listaBelenus(opcoes)
  const urls = []
  for (const p of produtosDoEquipamento(lista, alvo).slice(0, MAX_FICHAS)) {
    try { const u = await fichaDoProduto(p, opcoes); if (u && !urls.includes(u)) urls.push(u) } catch { /* os outros buscadores seguem */ }
  }
  if (!urls.length) return null
  urls.frescas = new Set(urls)
  return urls
}
