/**
 * normalizarBateria.js — 2027-01-01
 *
 * Ficha de bateria → 1 item por modelo, com os nomes do esquema. Antes disto a
 * leitura trazia os números no topo do JSON e eles se perdiam: só `variantes` era
 * lido, e a bateria saía sem nenhum dado.
 *
 * Número duvidoso vira ausente, nunca palpite. PURO: sem I/O.
 */
import { criarSchemaInterno } from './schema.js'

const NUMEROS = {
  capacidade_kwh: ['capacidade_kwh', 'capacidade_nominal_kwh', 'energia_kwh'],
  capacidade_util_kwh: ['capacidade_util_kwh', 'energia_util_kwh'],
  capacidade_ah: ['capacidade_ah'],
  profundidade_descarga_pct: ['profundidade_descarga_pct', 'dod_pct', 'dod'],
  ciclos_vida: ['ciclos_vida', 'ciclos_vida_uteis', 'ciclos'],
  tensao_nominal_v: ['tensao_nominal_v', 'tensao_nominal', 'capacidade_nominal_v', 'tensao_v'],
  tensao_min_v: ['tensao_min_v'],
  tensao_max_v: ['tensao_max_v'],
  corrente_carga_max_a: ['corrente_carga_max_a', 'corrente_maxima_carga_a'],
  corrente_descarga_max_a: ['corrente_descarga_max_a', 'corrente_maxima_descarga_a'],
  potencia_carga_max_kw: ['potencia_carga_max_kw'],
  potencia_descarga_max_kw: ['potencia_descarga_max_kw'],
  max_em_paralelo: ['max_em_paralelo'],
  peso_kg: ['peso_kg'],
  garantia_anos: ['garantia_anos'],
}
const TEXTOS = {
  dimensoes: ['dimensoes', 'dimensoes_mm'],
  grau_protecao_ip: ['grau_protecao_ip'],
  comunicacao: ['comunicacao'],
  temperatura_operacao: ['temperatura_operacao', 'temperatura_operacao_c'],
  certificacoes: ['certificacoes'],
}
/** Sem nenhum destes não houve leitura da bateria (ex.: PDF só de inversor). */
const PROVA = ['capacidade_kwh', 'capacidade_ah', 'tensao_nominal_v', 'tensao_max_v']

const texto = (v) => { const t = Array.isArray(v) ? v.join(', ') : v == null || typeof v === 'object' ? '' : String(v).trim(); return t || null }

/**
 * 51.2, "51,2 V", "≥ 6000", "4.608 kWh" → número. Faixa ou dois valores → null.
 * "6.000"/"6,000": milhar só em contagem (ciclos); em medida, são casas decimais.
 */
export function numeroDaFicha(v, { contagem = false } = {}) {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v : null
  if (typeof v !== 'string') return null
  const m = v.trim().match(/^[≥>≤<=~≈±\s]*(\d+(?:[.,]\d+)*)\s*([a-zµ°%]*)\.?$/i)
  if (!m) return null
  let s = m[1]
  if ((s.match(/[.,]/g) ?? []).length > 1) return null
  if (contagem && /^\d{1,3}[.,]\d{3}$/.test(s)) s = s.replace(/[.,]/, '')
  const n = Number(s.replace(',', '.')) / (/^(wh|w)$/i.test(m[2]) ? 1000 : 1)
  return Number.isFinite(n) && n > 0 ? n : null
}

/** O nome do catálogo para a química, para "LiFePO₄(LFP)" e "Fosfato de Ferro e Lítio" serem o mesmo. */
export function quimicaDaFicha(v) {
  const t = texto(v)
  if (!t) return null
  const k = t.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  if (/life\s*po|\blfp\b|ferro|iron/.test(k)) return 'LiFePO4'
  if (/\bnmc\b|\bnca\b|niquel|nickel/.test(k)) return 'Li-NMC'
  if (/chumbo|lead|\bagm\b|\bgel\b/.test(k)) return 'Chumbo-Ácido'
  return t
}

const faixa = (v) => {
  const m = String(v ?? '').match(/^\s*(\d+(?:[.,]\d+)?)\s*V?\s*(?:~|-|–|—|a|to)\s*(\d+(?:[.,]\d+)?)\s*V?\s*$/i)
  if (!m) return null
  const [a, b] = [m[1], m[2]].map((x) => Number(x.replace(',', '.')))
  return a > 0 && a < b ? [a, b] : null
}

const primeiro = (o, nomes, ler) => { for (const n of nomes) { const x = ler(o?.[n]); if (x !== null) return x } return null }

export function especificacoesDaBateria(v = {}) {
  const esp = {}
  for (const [k, nomes] of Object.entries(NUMEROS)) {
    const n = primeiro(v, nomes, (x) => numeroDaFicha(x, { contagem: k === 'ciclos_vida' }))
    if (n !== null) esp[k] = n
  }
  for (const [k, nomes] of Object.entries(TEXTOS)) { const t = primeiro(v, nomes, texto); if (t !== null) esp[k] = t }
  const q = quimicaDaFicha(v.quimica ?? v.tecnologia ?? v.tipo_quimica)
  if (q) esp.quimica = q
  const f = faixa(v.faixa_tensao_v)
  if (f && esp.tensao_min_v === undefined && esp.tensao_max_v === undefined) [esp.tensao_min_v, esp.tensao_max_v] = f
  // "5120 Wh" lido como 5120 kWh: a própria ficha (V × Ah) prova a unidade.
  const wh = (esp.tensao_nominal_v ?? 0) * (esp.capacidade_ah ?? 0)
  for (const k of ['capacidade_kwh', 'capacidade_util_kwh']) {
    if (wh > 0 && esp[k] > wh * 0.5 && esp[k] <= wh * 1.06) esp[k] = Math.round(esp[k]) / 1000
  }
  // 0,9 = 90 %.
  if (esp.profundidade_descarga_pct <= 1) esp.profundidade_descarga_pct = Math.round(esp.profundidade_descarga_pct * 1000) / 10
  return esp
}

export function normalizarBateria(raw = {}) {
  const fabricante = texto(raw.fabricante)
  const familia = especificacoesDaBateria(raw.cabecalho || {})
  const variantes = (Array.isArray(raw.variantes) ? raw.variantes : []).filter((v) => v && typeof v === 'object')
  // Com vários modelos, só o que é físico vale para todos: capacidade e corrente mudam de um para o outro.
  const comum = variantes.length > 1 ? Object.fromEntries(['quimica', 'certificacoes', 'comunicacao', 'garantia_anos', 'grau_protecao_ip', 'temperatura_operacao'].filter((k) => familia[k] !== undefined).map((k) => [k, familia[k]])) : familia
  const itens = []
  const vistos = new Set()
  for (const v of variantes.length ? variantes : [{}]) {
    const modelo = texto(v.modelo_variante) ?? texto(v.modelo) ?? (variantes.length > 1 ? null : texto(raw.modelo))
    const especificacoes = { ...comum, ...especificacoesDaBateria(v) }
    if (!modelo || vistos.has(modelo.toLowerCase()) || !PROVA.some((k) => especificacoes[k] > 0)) continue
    vistos.add(modelo.toLowerCase())
    itens.push(criarSchemaInterno({ fabricante, modelo, tipo: 'bateria', especificacoes, _meta: { multi: variantes.length > 1 } }))
  }
  return itens
}
