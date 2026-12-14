/**
 * microsOrfaos.js — micros[] que não pertencem mais ao inversor do arranjo.
 *
 * ── O defeito ───────────────────────────────────────────────────────────────
 * `arranjos[].configuracao_eletrica.micros[]` é o FATO que classifica o arranjo
 * como microinversor (`arranjosCanonicos`, regra 1: micros[] vence até a
 * topologia declarada). Ao trocar o inversor de um projeto — de Hoymiles para
 * um Solis string — o frontend regravava o arranjo preservando todo o resto, e
 * os `micros[]` do inversor antigo sobreviviam. Resultado: o Orçamento mostrava
 * 88 módulos e um inversor de 50 kW, enquanto Engenharia, Memorial, Unifilar e
 * Lista de material liam 6 Hoymiles e 24 módulos (14,88 kWp).
 *
 * ── A regra ─────────────────────────────────────────────────────────────────
 * Um `micros[]` só é válido se o seu `equipamento_id` está entre os inversores
 * do MESMO arranjo. O que não está é resto de composição anterior e sai.
 * Não-inferência: sem `equipamento_id` no micro, ou sem inversores no arranjo,
 * não há como julgar — o item fica. Arranjo existente/somente leitura nunca é
 * tocado.
 */

const ehCongelado = (a) => a?.tipo === 'existente' || a?.somente_leitura === true

/** @returns {object|null} `{ removidos, mantidos }` quando há órfãos; senão null. */
export function microsOrfaosDoArranjo(arranjo) {
  if (!arranjo || ehCongelado(arranjo)) return null
  const micros = arranjo?.configuracao_eletrica?.micros
  if (!Array.isArray(micros) || micros.length === 0) return null
  const ids = new Set(
    (Array.isArray(arranjo.inversores) ? arranjo.inversores : [])
      .map((i) => i?.equipamento_id).filter((v) => v !== null && v !== undefined && v !== '').map(String),
  )
  if (ids.size === 0) return null
  const mantidos = []
  const removidos = []
  for (const m of micros) {
    if (!m?.equipamento_id || ids.has(String(m.equipamento_id))) mantidos.push(m)
    else removidos.push(m)
  }
  return removidos.length ? { removidos, mantidos } : null
}

/** Lista de arranjos sem os micros órfãos. Não muta a entrada. */
export function removerMicrosOrfaos(lista) {
  if (!Array.isArray(lista)) return lista
  return lista.map((a) => {
    const o = microsOrfaosDoArranjo(a)
    if (!o) return a
    return { ...a, configuracao_eletrica: { ...a.configuracao_eletrica, micros: o.mantidos } }
  })
}
