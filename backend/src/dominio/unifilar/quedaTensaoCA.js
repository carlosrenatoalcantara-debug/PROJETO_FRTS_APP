/**
 * Queda de tensão do circuito CA do sistema FV — 2026-12-15.
 *
 * Trecho: saída do inversor (ou junção dos micros) até o quadro/padrão de
 * entrada, com a DISTÂNCIA informada na etapa Unifilar
 * (`projeto.unifilar_opcoes.distancia_ca_m`).
 *
 *   ΔU% = k · ρ · L · Ib / S / V × 100
 *   k = 2 (mono/bifásico) ou √3 (trifásico); ρ = 0,0206 Ω·mm²/m (Cu, 70 °C).
 *   V = tensão AC do sistema (tensão de linha — no trifásico 220/127 usa 220,
 *   o caso conservador).
 *
 * Limite de projeto 3 % (NBR 5410 6.2.7: máx. 4 % no circuito terminal). Acima
 * dele o cabo sobe de seção até atender: o disjuntor NÃO muda — cabo maior só
 * aumenta Iz, então Ib·1,05 ≤ In ≤ Iz continua valendo.
 *
 * Sem distância (projeto antigo), nada muda: status `nao_avaliada`.
 */

export const RHO_CU_70C = 0.0206
export const LIMITE_QUEDA_CA_PCT = 3
export const SECOES_PADRAO_MM2 = Object.freeze([2.5, 4, 6, 10, 16, 25, 35, 50, 70, 95, 120, 150, 185, 240])

const _num = (v) => {
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : Number(v)
  return Number.isFinite(n) ? n : null
}

/** Distância válida (m) ou null. Aceita só 0 < d ≤ 1000. */
export function normalizarDistanciaCA(v) {
  if (v === null || v === undefined || v === '') return null
  const d = _num(v)
  return d !== null && d > 0 && d <= 1000 ? +d.toFixed(1) : null
}

/** ΔU% do trecho, ou null se faltar dado. */
export function calcularQuedaCA({ corrente, secao, distancia, fases, tensao }) {
  const i = _num(corrente)
  const s = _num(secao)
  const l = _num(distancia)
  const v = _num(tensao)
  if (i === null || s === null || l === null || v === null || i <= 0 || s <= 0 || l <= 0 || v <= 0) return null
  const k = Number(fases) === 3 ? Math.sqrt(3) : 2
  return +((k * RHO_CU_70C * l * i) / s / v * 100).toFixed(2)
}

/**
 * Avalia o trecho e, se passar de 3 %, devolve a menor seção padrão que atende.
 * Nunca devolve seção MENOR que a do critério de corrente.
 */
export function avaliarQuedaCA({ corrente, secao, distancia, fases, tensao }) {
  const d = normalizarDistanciaCA(distancia)
  const secaoOriginal = _num(secao)
  const base = { distancia_m: d, limite_pct: LIMITE_QUEDA_CA_PCT, secao_criterio_corrente_mm2: secaoOriginal }
  if (d === null) return { ...base, status: 'nao_avaliada', motivo: 'distância CA não informada', queda_pct: null, secao_mm2: secaoOriginal }
  const q0 = calcularQuedaCA({ corrente, secao: secaoOriginal, distancia: d, fases, tensao })
  if (q0 === null) return { ...base, status: 'nao_avaliada', motivo: 'corrente, cabo ou tensão CA ausentes', queda_pct: null, secao_mm2: secaoOriginal }
  if (q0 <= LIMITE_QUEDA_CA_PCT) return { ...base, status: 'ok', queda_pct: q0, queda_criterio_corrente_pct: q0, secao_mm2: secaoOriginal }
  for (const s of SECOES_PADRAO_MM2) {
    if (s <= secaoOriginal) continue
    const q = calcularQuedaCA({ corrente, secao: s, distancia: d, fases, tensao })
    if (q !== null && q <= LIMITE_QUEDA_CA_PCT) {
      return { ...base, status: 'redimensionado', queda_pct: q, queda_criterio_corrente_pct: q0, secao_mm2: s }
    }
  }
  // Nem a maior seção atende: o cabo NÃO é trocado (seria um valor sem sentido
  // de obra); fica o do critério de corrente e a não conformidade é declarada.
  const sMax = SECOES_PADRAO_MM2[SECOES_PADRAO_MM2.length - 1]
  return { ...base, status: 'excede', queda_pct: q0, queda_criterio_corrente_pct: q0, secao_mm2: secaoOriginal,
    queda_secao_maxima_pct: calcularQuedaCA({ corrente, secao: Math.max(sMax, secaoOriginal), distancia: d, fases, tensao }) }
}

const _secaoTexto = (s) => String(s)

/**
 * Aplica a avaliação ao modelo de STRING (cabos.ac). Não altera o objeto
 * recebido (pode ser o da composição): devolve um modelo novo.
 */
export function aplicarQuedaCAString(modelo, distancia) {
  const queda = avaliarQuedaCA({
    corrente: modelo?.iac, secao: modelo?.cabos?.ac?.secao ?? null, distancia,
    fases: modelo?.sistema?.fasesAC, tensao: modelo?.sistema?.tensaoAC,
  })
  // Sem distância: o modelo sai IDÊNTICO (mesmo objeto) — projeto antigo não muda.
  if (queda.distancia_m === null || !modelo?.cabos?.ac) return { modelo, queda }
  const mudaCabo = (queda.status === 'redimensionado' || queda.status === 'excede') && queda.secao_mm2 !== _num(modelo.cabos.ac.secao)
  return {
    modelo: {
      ...modelo,
      cabos: mudaCabo ? { ...modelo.cabos, ac: { ...modelo.cabos.ac, secao: _secaoTexto(queda.secao_mm2) } } : modelo.cabos,
      queda_ca: queda,
    },
    queda,
  }
}

/**
 * Aplica ao modelo de MICRO: o trecho longo é o circuito GERAL (junção →
 * quadro). Os ramais ficam junto ao arranjo e não usam esta distância.
 */
export function aplicarQuedaCAMicro(modelo, distancia) {
  const secao = modelo?.cabos?.ca?.secao ?? modelo?.circuito_geral?.cabo_mm2 ?? null
  const queda = avaliarQuedaCA({
    corrente: modelo?.sistema?.iac, secao, distancia,
    fases: modelo?.sistema?.fasesAC, tensao: modelo?.sistema?.tensaoAC,
  })
  if (queda.distancia_m === null || !modelo) return { modelo, queda }
  const mudaCabo = (queda.status === 'redimensionado' || queda.status === 'excede') && queda.secao_mm2 !== _num(secao)
  return {
    modelo: {
      ...modelo,
      cabos: mudaCabo && modelo.cabos?.ca ? { ...modelo.cabos, ca: { ...modelo.cabos.ca, secao: _secaoTexto(queda.secao_mm2) } } : modelo.cabos,
      circuito_geral: mudaCabo && modelo.circuito_geral ? { ...modelo.circuito_geral, cabo_mm2: queda.secao_mm2 } : modelo.circuito_geral,
      queda_ca: queda,
    },
    queda,
  }
}

// ─── Lado CC — string (2026-12-15) ──────────────────────────────────────────
/**
 * Queda de tensão CC de cada string, pela regra de obra do RT: 2 m de cabo por
 * módulo POR COR (L = 2 × n). Circuito de ida e volta:
 *
 *   ΔU% = 2 · ρ · L · Impp / (S · Vstring) × 100
 *
 * ρ = 0,0225 Ω·mm²/m (cobre a 90 °C — cabo ao sol, conservador); Impp = Pmpp ÷
 * Vmpp (STC); Vstring = Vmpp mínimo da string no calor (o pior caso). Limite de
 * projeto 3 %. Não troca o cabo (vem no kit): acima do limite, declara.
 */
export const RHO_CU_90C = 0.0225
export const LIMITE_QUEDA_CC_PCT = 3
export const METROS_CC_POR_MODULO_POR_COR = 2

export function avaliarQuedaCCString(modelo) {
  const s = _num(modelo?.cabos?.dc?.secao)
  const pmpp = _num(modelo?.modulos?.pmpp)
  const vmpp = _num(modelo?.modulos?.vmpp)
  const base = { limite_pct: LIMITE_QUEDA_CC_PCT, metros_por_modulo_por_cor: METROS_CC_POR_MODULO_POR_COR, rho: RHO_CU_90C }
  if (s === null || s <= 0 || pmpp === null || pmpp <= 0 || vmpp === null || vmpp <= 0) {
    return { ...base, status: 'nao_avaliada', motivo: 'cabo CC ou ficha do módulo (Pmpp/Vmpp) ausentes', queda_pct: null, por_mppt: [] }
  }
  const impp = pmpp / vmpp
  const porMppt = (modelo.mppts ?? []).map((mp) => {
    const n = _num(mp.modPorString)
    const v = _num(mp.vmppMin)
    if (n === null || n <= 0 || v === null || v <= 0) return { mppt: mp.mppt, queda_pct: null }
    const l = METROS_CC_POR_MODULO_POR_COR * n
    return { mppt: mp.mppt, modulos: n, metros_por_cor: l, impp_a: +impp.toFixed(2), vstring_v: v,
      queda_pct: +((2 * RHO_CU_90C * l * impp) / (s * v) * 100).toFixed(2) }
  })
  const vals = porMppt.map((x) => x.queda_pct).filter((x) => x !== null)
  if (!vals.length) return { ...base, status: 'nao_avaliada', motivo: 'strings sem Vmpp calculado', queda_pct: null, por_mppt: porMppt }
  const pior = Math.max(...vals)
  return { ...base, status: pior <= LIMITE_QUEDA_CC_PCT ? 'ok' : 'excede', queda_pct: pior, secao_mm2: s, impp_a: +impp.toFixed(2), por_mppt: porMppt }
}
