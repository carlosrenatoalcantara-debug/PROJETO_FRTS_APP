/**
 * atlasInpe.js — leitura do Atlas Brasileiro de Energia Solar 2017 (INPE/LABREN).
 *
 * O LABREN não tem consulta online: publica, por estado, um CSV com a grade de
 * 0,1° (~11 km). Cada linha: ID;UF;LON;LAT;ANNUAL;JAN…DEC, em Wh/m²·dia.
 * Este módulo é puro (sem rede, sem banco): o serviço baixa, aqui se lê.
 *
 * Fonte a citar: Pereira, E. B. et al. Atlas Brasileiro de Energia Solar,
 * 2ª ed. São José dos Campos: INPE, 2017.
 */
export const MESES = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
export const FONTE_INPE = 'INPE/LABREN — Atlas Brasileiro de Energia Solar 2017'
/** Além disso o ponto mais próximo não representa o local (mar, outro estado). */
export const DISTANCIA_MAX_KM = 15

export const UFS = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA',
  'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO']

const NOMES = {
  acre: 'AC', alagoas: 'AL', amapa: 'AP', amazonas: 'AM', bahia: 'BA', ceara: 'CE', 'distrito federal': 'DF',
  'espirito santo': 'ES', goias: 'GO', maranhao: 'MA', 'mato grosso': 'MT', 'mato grosso do sul': 'MS',
  'minas gerais': 'MG', para: 'PA', paraiba: 'PB', parana: 'PR', pernambuco: 'PE', piaui: 'PI',
  'rio de janeiro': 'RJ', 'rio grande do norte': 'RN', 'rio grande do sul': 'RS', rondonia: 'RO',
  roraima: 'RR', 'santa catarina': 'SC', 'sao paulo': 'SP', sergipe: 'SE', tocantins: 'TO',
}

/** "RN", "rn", "Rio Grande do Norte" → "RN"; desconhecido → null. */
export function siglaUF(v) {
  if (v == null) return null
  const s = String(v).trim()
  if (UFS.includes(s.toUpperCase())) return s.toUpperCase()
  const k = s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ')
  return NOMES[k] ?? null
}

const kwh = (wh) => {
  const n = Number(wh)
  // Faixa física de GHI média diária (0,5–9 kWh/m²·dia); fora disso é linha ruim.
  return Number.isFinite(n) && n >= 500 && n <= 9000 ? +(n / 1000).toFixed(3) : null
}

/**
 * CSV do Atlas → Map(id → {id, lat, lon, anual, mensal[12]}). Linhas com
 * qualquer valor fora da faixa física são descartadas (não se inventa mês).
 */
export function lerCsvAtlas(texto) {
  const linhas = String(texto ?? '').split(/\r?\n/).filter((l) => l.trim())
  if (!linhas.length) return new Map()
  const cab = linhas[0].split(';').map((c) => c.trim().toUpperCase())
  const i = (c) => cab.indexOf(c)
  const faltam = ['ID', 'LON', 'LAT', 'ANNUAL', ...MESES].filter((c) => i(c) < 0)
  if (faltam.length) throw new Error(`CSV do Atlas sem as colunas: ${faltam.join(', ')}`)
  const out = new Map()
  for (const l of linhas.slice(1)) {
    const c = l.split(';')
    const lat = Number(c[i('LAT')]); const lon = Number(c[i('LON')])
    const anual = kwh(c[i('ANNUAL')])
    const mensal = MESES.map((m) => kwh(c[i(m)]))
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || anual === null || mensal.includes(null)) continue
    out.set(String(c[i('ID')]).trim(), { id: String(c[i('ID')]).trim(), lat, lon, anual, mensal })
  }
  return out
}

/** Junta horizontal e inclinado (mesma grade, mesmo ID) em pontos do banco. */
export function montarPontos(uf, horizontal, inclinado) {
  const pontos = []
  for (const [id, h] of horizontal) {
    const t = inclinado.get(id)
    pontos.push({
      _id: `${uf}-${id}`, uf, lat: h.lat, lon: h.lon,
      horizontal: { anual: h.anual, mensal: h.mensal },
      inclinado: t ? { anual: t.anual, mensal: t.mensal } : null,
    })
  }
  return pontos
}

export function distanciaKm(lat1, lon1, lat2, lon2) {
  const R = 6371; const rad = Math.PI / 180
  const dLat = (lat2 - lat1) * rad; const dLon = (lon2 - lon1) * rad
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(a))
}

/** Ponto mais próximo e a distância; null se lista vazia. */
export function pontoMaisProximo(pontos, lat, lon) {
  let melhor = null
  for (const p of pontos) {
    const d = distanciaKm(lat, lon, p.lat, p.lon)
    if (!melhor || d < melhor.distancia_km) melhor = { ponto: p, distancia_km: d }
  }
  return melhor && { ...melhor, distancia_km: +melhor.distancia_km.toFixed(1) }
}

/** Resposta no mesmo formato da NASA (hsp_dia, hsp_anual, hsp_mensal). */
export function respostaDoPonto(ponto, distancia_km) {
  const DIAS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  const m = ponto.horizontal.mensal
  return {
    hsp_dia: +ponto.horizontal.anual.toFixed(2),
    hsp_anual: +m.reduce((s, v, i) => s + v * DIAS[i], 0).toFixed(2),
    hsp_mensal: Object.fromEntries(MESES.map((k, i) => [k, +m[i].toFixed(2)])),
    inclinado_latitude: ponto.inclinado
      ? { hsp_dia: +ponto.inclinado.anual.toFixed(2),
          hsp_mensal: Object.fromEntries(MESES.map((k, i) => [k, +ponto.inclinado.mensal[i].toFixed(2)])) }
      : null,
    ponto: { lat: ponto.lat, lon: ponto.lon, uf: ponto.uf, distancia_km },
    referencia: FONTE_INPE,
  }
}
