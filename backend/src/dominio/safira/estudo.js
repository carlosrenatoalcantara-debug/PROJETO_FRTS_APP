/**
 * estudo.js — o que a Safira estuda quando a fila acaba (2027-01-01). Puro.
 */
import { chaveFabricante, chaveModelo, fabricanteAusente, versaoLVDiferente } from '../equipamento/identidade.js'

export const LIMITE_PADRAO = 10
export const LIMITE_MAXIMO = 200
const DIA = 86400000
const NOME_TIPO = { modulo: 'módulos (placas) fotovoltaicos', inversor: 'inversores solares on-grid, híbridos e microinversores', bateria: 'baterias de lítio para energia solar' }
const FAIXA = { modulo: [300, 800], inversor: [0.2, 400], bateria: [1, 300] }
export const UNIDADE = { modulo: 'W', inversor: 'kW', bateria: 'kWh' }
const MIN_DO_CATALOGO = 3
const MAX_MODELOS = 15

/** Limite em reais digitado na tela; fora da faixa → null (não grava). */
export function limiteValido(v) {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean' || Array.isArray(v)) return null
  const n = Number(String(v).trim().replace(',', '.'))
  return Number.isFinite(n) && n >= 0 && n <= LIMITE_MAXIMO ? Math.round(n * 100) / 100 : null
}

export const perguntaModelos = ({ tipo, fabricante }) => [
  `Pesquise no Google quais ${NOME_TIPO[tipo]} da marca "${fabricante}" estão À VENDA HOJE no Brasil (site do fabricante no Brasil e distribuidores).`,
  'Use só o que a pesquisa mostrar, não a memória. Não inclua modelo fora de linha.',
  ...(tipo === 'inversor' ? ['Só para rede 220 V monofásica ou 380 V trifásica. Não inclua modelos trifásicos 127/220 V (com "LV" no nome).'] : []),
  `Responda SÓ com um JSON, sem texto fora dele: {"modelos":[{"modelo":"código completo do fabricante","potencia":0}]} com até ${MAX_MODELOS} modelos, um por potência.`,
  `"potencia" em ${UNIDADE[tipo]}. Não abrevie nem junte modelos no código. Se não achar, responda {"modelos":[]}.`,
].join('\n')

/** Resposta da IA → [{ modelo, potencia }]; null = resposta ilegível. Só nome de um modelo, com potência plausível. */
/** Nome de cada número na pergunta ao Google. */
const ROTULO = {
  potencia_wp: 'potência máxima (Wp)', voc: 'tensão de circuito aberto Voc em STC (V)', vmp: 'tensão em máxima potência Vmp em STC (V)',
  isc: 'corrente de curto-circuito Isc em STC (A)', imp: 'corrente em máxima potência Imp em STC (A)',
  corrente_ac_saida: 'corrente de saída CA (A)', tensao_max_entrada: 'tensão CC máxima de entrada (V)', n_mppts: 'número de MPPTs',
  corrente_max_por_mppt: 'corrente máxima de entrada por MPPT (A)', corrente_isc_max: 'corrente de curto-circuito máxima por MPPT (A)',
  corrente_max_entrada: 'corrente máxima de entrada (A)', corrente_max_por_entrada: 'corrente máxima por entrada (A)',
  corrente_isc_max_entrada: 'corrente de curto-circuito máxima por entrada (A)',
  tensao_nominal_v: 'tensão nominal (V)', capacidade_kwh: 'energia nominal (kWh)', capacidade_ah: 'capacidade (Ah)', corrente_descarga_max_a: 'corrente máxima de descarga (A)',
}

/** Pergunta os números do datasheet SEM dizer o que a Safira leu, para não induzir a resposta. */
export function perguntaNumeros({ tipo, fabricante, modelo }, campos) {
  return `Procure o datasheet oficial do ${NOME_TIPO[tipo] ?? tipo} ${fabricante} modelo exato "${modelo}" e copie os valores dele, da coluna deste modelo exato, não de outro da mesma série.\n`
    + campos.filter((k) => ROTULO[k]).map((k) => `- ${k}: ${ROTULO[k]}`).join('\n')
    + '\nValor que você não encontrar escrito: null. Não calcule nem estime. Responda só com JSON: {"modelo": "modelo como está no datasheet", "valores": {"campo": numero ou null}}'
}

/** Cadastro × Google: o que bate, o que difere e o que ficou sem resposta. */
export function compararComGoogle(esp, valores, campos, perto) {
  const meus = campos.filter((k) => Number(esp?.[k]) > 0)
  const difere = meus.filter((k) => valores?.[k] > 0 && !perto(esp[k], valores[k]))
  const batem = meus.filter((k) => perto(esp[k], valores?.[k]))
  const br = (v) => String(v).replace('.', ',')
  return {
    estado: difere.length ? 'diverge' : meus.length && batem.length === meus.length ? 'confere' : batem.length ? 'indicio' : 'inconclusivo',
    diferencas: difere.map((k) => `${ROTULO[k] ?? k}: cadastro ${br(esp[k])}, Google ${br(valores[k])}`),
  }
}

/** Resposta → valores por campo; null = ilegível ou de outro modelo. */
export function lerNumeros(texto, { modelo }, campos) {
  const m = String(texto ?? '').match(/\{[\s\S]*\}/)
  let j = null
  try { j = m ? JSON.parse(m[0]) : null } catch { return null }
  if (!j?.valores || typeof j.valores !== 'object' || chaveModelo(j.modelo) !== chaveModelo(modelo)) return null
  const out = {}
  for (const k of campos) {
    const v = j.valores[k]
    const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d+(?:[.,]\d+)?$/.test(v.trim()) ? Number(v.trim().replace(',', '.')) : NaN
    if (Number.isFinite(n) && n > 0) out[k] = n
  }
  return out
}

export function lerModelos(texto, { tipo } = {}) {
  const s = String(texto ?? '')
  const [a, b] = [s.indexOf('{'), s.lastIndexOf('}')]
  let j = null
  try { j = a >= 0 && b > a ? JSON.parse(s.slice(a, b + 1)) : null } catch { return null }
  if (!Array.isArray(j?.modelos)) return null
  const vistos = new Set(); const out = []
  for (const m of j.modelos) {
    const modelo = typeof m?.modelo === 'string' ? m.modelo.trim() : ''
    const k = chaveModelo(modelo)
    const potencia = typeof m?.potencia === 'number' || typeof m?.potencia === 'string' ? Number(String(m.potencia).replace(',', '.')) : NaN
    const [min, max] = FAIXA[tipo] ?? [Infinity, 0]
    if (k.length < 5 || modelo.length > 60 || !/\d/.test(k) || !/[A-Z]/.test(k) || /~|\(\s*\d+\s*-\s*\d+|x{3}|\s(?:a|e|ou)\s/i.test(modelo)) continue
    if (!(potencia >= min && potencia <= max) || vistos.has(k)) continue
    if (tipo === 'inversor' && versaoLVDiferente(modelo, modelo.replace(/[\s-]*LV\b/gi, ''))) continue
    vistos.add(k); out.push({ modelo, potencia })
    if (out.length >= MAX_MODELOS) break
  }
  return out
}

/** Marcas a estudar: as que o distribuidor vende e as que o catálogo já usa de verdade. */
export function marcasParaEstudar({ produtos = [], equipamentos = [], estudadas = new Map(), agora = Date.now(), validadeDias = 60 } = {}) {
  const m = new Map()
  const somar = (tipo, fabricante, n, vende) => {
    if (!NOME_TIPO[tipo] || fabricanteAusente(fabricante)) return
    const k = `${tipo}:${chaveFabricante(fabricante)}`
    const x = m.get(k) ?? { chave: `marca:${k}`, tipo, fabricante: String(fabricante).trim(), n: 0, vende: false }
    x.n += n; x.vende ||= vende
    m.set(k, x)
  }
  for (const e of equipamentos) somar(e.tipo, e.fabricante, 1, false)
  for (const p of produtos) if (!p.rede_127) somar(p.tipo, p.marca, 0, true)
  return [...m.values()].filter((x) => (x.vende || x.n >= MIN_DO_CATALOGO) && !(agora - new Date(estudadas.get(x.chave) ?? 0).getTime() < validadeDias * DIA))
    .sort((a, b) => Number(b.vende) - Number(a.vende) || b.n - a.n)
}
