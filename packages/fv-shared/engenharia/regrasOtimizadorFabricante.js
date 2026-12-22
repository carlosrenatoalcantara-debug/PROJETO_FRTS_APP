/**
 * regrasOtimizadorFabricante.js — regras de STRING com otimizador de potência
 * (SolarEdge), rede trifásica 380/220 V — 2026-12-22, decisão D1 do usuário.
 *
 * ── Por que uma tabela em código ──────────────────────────────────────────────
 * Com otimizador, a string não segue a regra de Voc: o inversor fixa a tensão e
 * o fabricante limita comprimento e potência por string, numa tabela que muda
 * com o PAR otimizador × inversor. Esse dado não cabe num campo do equipamento
 * sem um campo novo; o usuário decidiu (D1) mantê-lo aqui, no mesmo padrão de
 * `regrasMicroFabricante.js`: regra autorada, SÓ com valor de ficha oficial, e
 * cada linha com a sua fonte. O que não estiver aqui não tem regra — e o motor
 * recusa dizendo o que falta, nunca supõe.
 *
 * ── Leitura das fichas ───────────────────────────────────────────────────────
 * • "Potência máxima por string" é o limite BASE. A "potência máxima permitida
 *   por string" (maior) vale só sob a condição que a ficha escreve (D5): nas
 *   séries P, diferença de potência entre strings ≤ 2.000 W @ 380/220.
 * • Coluna com asterisco ("SE25K*", "SE33.3K*"): a ficha diz que a mesma regra
 *   vale para a unidade Synergy de potência equivalente. O SE75K @ 380/220 tem
 *   3 unidades de 25 kW (DS-000019) — usa a coluna SE25K* por unidade (D2).
 * • O S1200 NÃO está aqui: não há ficha brasileira (só ROW/EU, rede 230/400 V
 *   e outros inversores). Decisão D3: a Engenharia recusa até haver ficha BR.
 *
 * Puro: sem I/O, sem React, sem dependência de node.
 */

/** Documentos oficiais de onde cada número saiu. */
export const FONTES_SOLAREDGE = Object.freeze({
  P_COMERCIAL_BR: Object.freeze({
    documento: 'DS-000012-2.3-PRT BRA',
    titulo: 'Otimizador de Potência P850 / P950 / P1100 — Brasil',
    data: 'impressa "0782021"',
    url: 'https://knowledge-center.solaredge.com/sites/kc/files/se-p-series-commercial-add-on-power-optimizer-datasheet-por.pdf',
  }),
  P_RESIDENCIAL_BR: Object.freeze({
    documento: 'DS-000047-PB',
    titulo: 'Otimizador de Potência P370 / P500 / P505 / P601 — Brasil',
    data: '2025-03-05',
    url: 'https://knowledge-center.solaredge.com/sites/kc/files/se-p-series-add-on-power-optimizer-datasheet-por.pdf',
  }),
  S1400_BR: Object.freeze({
    documento: 'DS-000205-PT-BR',
    titulo: 'Otimizador de potência S1400 — Brasil',
    data: '2024-01-15',
    url: 'https://knowledge-center.solaredge.com/sites/kc/files/se-s1400-commercial-power-optimizer-datasheet-pb.pdf',
  }),
  INVERSOR_SE20_33_BR: Object.freeze({
    documento: 'DS-000066-PT-BR',
    titulo: 'Inversor trifásico para o Brasil SE20.1K / SE27.6K / SE33.3K',
    data: '2024-10-22',
    url: 'https://energiasirius.com/wp-content/uploads/2025/01/Datasheet-Inversor-Comercial-SE20.1K-SE27.6K-e-SE33.3K-atual.pdf',
  }),
  INVERSOR_SYNERGY_BR: Object.freeze({
    documento: 'DS-000019-PRT BRA',
    titulo: 'Inversor Trifásico com Tecnologia Synergy SE75K / SE100K / SE120K — Brasil',
    data: '2024-08-01',
    url: 'https://knowledge-center.solaredge.com/sites/kc/files/se-three-phase-inverter-with-synergy-technology-manager-datasheet-prt-bra.pdf',
  }),
})

const F = FONTES_SOLAREDGE

/**
 * Inversores SolarEdge @ 380/220 V. `coluna` = coluna das tabelas de string dos
 * otimizadores que vale para CADA unidade. `tensao_string_v` = tensão nominal de
 * entrada, fixada pelo inversor; `null` quando a ficha BR não a declara.
 * `max_strings_por_unidade` = pares de entrada CC da ficha.
 */
export const INVERSORES_SOLAREDGE = Object.freeze({
  'SE20.1K': Object.freeze({ modelo: 'SE20.1K', rede_v: 380, unidades: 1, coluna: 'SE20.1K',
    tensao_string_v: 750, max_strings_por_unidade: 4, fonte: F.INVERSOR_SE20_33_BR }),
  'SE27.6K': Object.freeze({ modelo: 'SE27.6K', rede_v: 380, unidades: 1, coluna: 'SE27.6K',
    tensao_string_v: 750, max_strings_por_unidade: 4, fonte: F.INVERSOR_SE20_33_BR }),
  'SE33.3K': Object.freeze({ modelo: 'SE33.3K', rede_v: 380, unidades: 1, coluna: 'SE33.3K',
    tensao_string_v: 750, max_strings_por_unidade: 4, fonte: F.INVERSOR_SE20_33_BR }),
  // 3 unidades Synergy de 25 kW @ 380/220; "12 / 4 pares de MC4" (inversor/unidade).
  'SE75K': Object.freeze({ modelo: 'SE75K', rede_v: 380, unidades: 3, coluna: 'SE25K',
    tensao_string_v: null, max_strings_por_unidade: 4, fonte: F.INVERSOR_SYNERGY_BR }),
})

/** Coluna de uma tabela de string: limites por string e potência permitida. */
const col = (o) => Object.freeze({ ...o, permitida: Object.freeze((o.permitida ?? []).map((p) => Object.freeze(p))) })

// P850/P950/P1100 @ 380/220 — DS-000012-2.3-PRT BRA (comprimento em otimizadores/módulos).
const P_COMERCIAL = Object.freeze({
  'SE20.1K': col({ min_otimizadores: 14, min_modulos: 27, max_otimizadores: 30, max_modulos: 60, potencia_max_string_w: 13500,
    permitida: [{ strings_min: 1, strings_max: 1, w: 15750 }, { strings_min: 2, strings_max: null, w: 18500 }] }),
  'SE25K': col({ min_otimizadores: 14, min_modulos: 27, max_otimizadores: 30, max_modulos: 60, potencia_max_string_w: 13500,
    permitida: [{ strings_min: 1, strings_max: 1, w: 15750 }, { strings_min: 2, strings_max: null, w: 18500 }] }),
  'SE27.6K': col({ min_otimizadores: 14, min_modulos: 27, max_otimizadores: 30, max_modulos: 60, potencia_max_string_w: 13950,
    permitida: [{ strings_min: 1, strings_max: 1, w: 16200 }, { strings_min: 2, strings_max: null, w: 18950 }] }),
  'SE33.3K': col({ min_otimizadores: 14, min_modulos: 27, max_otimizadores: 30, max_modulos: 60, potencia_max_string_w: 13500,
    permitida: [{ strings_min: 1, strings_max: 2, w: 15750 }, { strings_min: 3, strings_max: null, w: 18500 }] }),
})

// S1400 @ 380/220 — DS-000205-PT-BR.
const S1400 = Object.freeze({
  'SE20.1K': col({ min_otimizadores: 14, min_modulos: 27, max_otimizadores: 30, max_modulos: 60, potencia_max_string_w: 18000,
    permitida: [{ strings_min: 1, strings_max: 1, w: 20250 }, { strings_min: 2, strings_max: null, w: 28000 }] }),
  'SE25K': col({ min_otimizadores: 14, min_modulos: 27, max_otimizadores: 30, max_modulos: 60, potencia_max_string_w: 18000,
    permitida: [{ strings_min: 1, strings_max: 1, w: 20250 }, { strings_min: 2, strings_max: null, w: 28000 }] }),
  'SE27.6K': col({ min_otimizadores: 14, min_modulos: 27, max_otimizadores: 30, max_modulos: 60, potencia_max_string_w: 18600,
    permitida: [{ strings_min: 1, strings_max: 1, w: 20850 }, { strings_min: 2, strings_max: null, w: 28600 }] }),
  'SE33.3K': col({ min_otimizadores: 14, min_modulos: 27, max_otimizadores: 30, max_modulos: 60, potencia_max_string_w: 18000,
    permitida: [{ strings_min: 1, strings_max: 1, w: 20250 }, { strings_min: 2, strings_max: null, w: 28000 }] }),
})

// P505/P601 @ "Trifásico para rede 380/220V" — DS-000047-PB. Uma coluna para
// todo inversor trifásico 380/220: a ficha não separa por modelo.
const P601_TRIFASICO = col({ min_otimizadores: 14, min_modulos: 14, max_otimizadores: 50, max_modulos: 50,
  potencia_max_string_w: 11250, permitida: [{ strings_min: 1, strings_max: null, w: 13500 }] })

/**
 * Regras por MODELO de otimizador. `colunas['*']` = vale para qualquer inversor
 * da tabela de inversores (a ficha não separa por modelo).
 *
 * `condicao_diferenca_w`: a potência permitida (maior) só vale se a diferença
 * de potência entre as strings do inversor for ≤ este valor (null = sem condição).
 * `diferenca_max_otimizadores`: entre a string mais curta e a mais longa da
 * MESMA unidade (null = a ficha não limita).
 * `potencia_min_stc_w`: potência STC mínima conectada ao inversor.
 */
export const REGRAS_OTIMIZADOR_SOLAREDGE = Object.freeze({
  P950: Object.freeze({ modelo: 'P950', ligacao_max: 2, mistura_com: Object.freeze(['P850', 'P950', 'P1100']),
    condicao_diferenca_w: 2000, diferenca_max_otimizadores: null, potencia_min_stc_w: 11000,
    colunas: P_COMERCIAL, fonte: F.P_COMERCIAL_BR }),
  P1100: Object.freeze({ modelo: 'P1100', ligacao_max: 2, mistura_com: Object.freeze(['P850', 'P950', 'P1100']),
    condicao_diferenca_w: 2000, diferenca_max_otimizadores: null, potencia_min_stc_w: 11000,
    colunas: P_COMERCIAL, fonte: F.P_COMERCIAL_BR }),
  P601: Object.freeze({ modelo: 'P601', ligacao_max: 1, mistura_com: Object.freeze(['P505', 'P601']),
    condicao_diferenca_w: 2000, diferenca_max_otimizadores: null, potencia_min_stc_w: null,
    colunas: Object.freeze({ '*': P601_TRIFASICO }), fonte: F.P_RESIDENCIAL_BR }),
  S1400: Object.freeze({ modelo: 'S1400', ligacao_max: 2, mistura_com: Object.freeze(['S1400']),
    condicao_diferenca_w: null, diferenca_max_otimizadores: 5, potencia_min_stc_w: 11000,
    colunas: S1400, fonte: F.S1400_BR }),
})

/** "SE 27.6K", "SE27.6K-BR..." → "SE27.6K"; o que não for SolarEdge SE…K → null. */
export function chaveModeloSolarEdge(modelo) {
  const m = String(modelo ?? '').toUpperCase().replace(/,/g, '.').match(/\bSE\s*-?\s*(\d+(?:\.\d+)?)\s*K\b/)
  return m ? `SE${m[1]}K` : null
}

/** "P1100", "SolarEdge P1100-4RMXMBY" → "P1100". */
export function chaveModeloOtimizador(modelo) {
  const m = String(modelo ?? '').toUpperCase().match(/\b([PS]\d{3,4})\b/)
  return m ? m[1] : null
}

const ehSolarEdge = (fabricante) => /solar\s*edge/i.test(String(fabricante ?? ''))

/**
 * Regra de string do par otimizador × inversor, ou o motivo de não haver.
 *
 * @returns {{ regra: object|null, inversor: object|null, otimizador: object|null, coluna: object|null, motivo: string|null }}
 */
export function regraDeString({ otimizador = {}, inversor = {}, redeV = null } = {}) {
  const vazio = { regra: null, inversor: null, otimizador: null, coluna: null }
  if (!ehSolarEdge(otimizador.marca ?? otimizador.fabricante) || !ehSolarEdge(inversor.marca ?? inversor.fabricante)) {
    return { ...vazio, motivo: 'Só há regras de string de otimizador SolarEdge com inversor SolarEdge.' }
  }
  const chaveInv = chaveModeloSolarEdge(inversor.modelo)
  const inv = chaveInv ? INVERSORES_SOLAREDGE[chaveInv] ?? null : null
  if (!inv) return { ...vazio, motivo: `Sem regra de string para o inversor ${inversor.modelo ?? '—'} (fichas BR cadastradas: ${Object.keys(INVERSORES_SOLAREDGE).join(', ')}).` }
  if (Number(redeV) !== inv.rede_v) {
    return { ...vazio, inversor: inv, motivo: `As regras cadastradas são da rede ${inv.rede_v === 380 ? '380/220' : inv.rede_v} V; o projeto está em ${redeV ?? '—'} V.` }
  }
  const chaveOt = chaveModeloOtimizador(otimizador.modelo)
  const ot = chaveOt ? REGRAS_OTIMIZADOR_SOLAREDGE[chaveOt] ?? null : null
  if (!ot) {
    return { ...vazio, inversor: inv,
      motivo: chaveOt === 'S1200'
        ? 'O S1200 não tem ficha brasileira (rede 380/220 V); a ficha internacional é de outra rede e outros inversores. Sem regra de string, a Engenharia não desenha.'
        : `Sem regra de string para o otimizador ${otimizador.modelo ?? '—'} (fichas BR cadastradas: ${Object.keys(REGRAS_OTIMIZADOR_SOLAREDGE).join(', ')}).` }
  }
  const coluna = ot.colunas['*'] ?? ot.colunas[inv.coluna] ?? null
  if (!coluna) return { ...vazio, inversor: inv, otimizador: ot, motivo: `A ficha do ${ot.modelo} não traz o inversor ${inv.modelo} na tabela de strings.` }
  return { regra: { ...ot, ...coluna, colunas: undefined }, inversor: inv, otimizador: ot, coluna, motivo: null }
}

/**
 * Potência STC máxima por string para `nStrings` strings na unidade: a permitida
 * quando a condição da ficha vale; senão a base (D5).
 */
export function limitePotenciaString(regra, nStrings, diferencaW) {
  const base = regra.potencia_max_string_w
  const faixa = (regra.permitida ?? []).find((p) => nStrings >= p.strings_min && (p.strings_max === null || nStrings <= p.strings_max))
  if (!faixa) return { w: base, origem: 'base' }
  const cond = regra.condicao_diferenca_w
  if (cond !== null && cond !== undefined && !(Number(diferencaW) <= cond)) return { w: base, origem: 'base' }
  return { w: faixa.w, origem: 'permitida' }
}
