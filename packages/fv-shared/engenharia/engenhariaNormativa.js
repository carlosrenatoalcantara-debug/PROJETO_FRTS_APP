/**
 * engenhariaNormativa.js — engenharia elétrica normativa FV — FV-DOM-007B
 *
 * Movida de `frontend/src/utils/` para o pacote compartilhado. Era o achado mais
 * grave da FV-UX-016: dimensionamento sob norma ABNT vivendo só no navegador,
 * sem equivalente no backend. Fórmulas, tabelas e constantes vieram INTACTAS.
 *
 * Biblioteca de cálculos de engenharia elétrica para sistemas FV.
 * Normas de referência:
 *   NBR 16690:2019  — Instalações elétricas de microgeração FV
 *   NBR 5410:2004   — Instalações elétricas de baixa tensão
 *   NBR 5419:2015   — Proteção contra descargas atmosféricas (SPDA)
 *   NBR 16800:2020  — Limitadores de sobretensão (DPS)
 *   ABNT IEC 60364-7-712 — Sistemas de alimentação FV
 *
 * ATENÇÃO: coef_temp_voc em DADOS_ELETRICOS_PAINEIS é fração absoluta por Kelvin
 *   (ex: -0.0028 significa -0.28 %/°C). Fórmulas aqui usam essa convenção.
 */

import { DADOS_ELETRICOS_PAINEIS } from './catalogoEletrico.js'
// Ciclo seguro: os dois módulos só se usam DENTRO de funções (nada no topo).
import { protecaoCoordenada } from './correnteMicro.js'

// ─── TEMPERATURAS DE PROJETO POR UF ──────────────────────────────────────────
// Tmin: temperatura ambiente mínima de projeto (°C)
//        Usado para calcular Voc_max — quanto menor, maior a tensão do módulo
// Tmax: temperatura ambiente máxima (°C)
//        Usado para Tcélula máxima → Vmpp mínimo
//
// Fonte: INMET normais climatológicas 1981-2010 + margem de engenharia
// Valores conservadores: Tmin = média dos mínimos extremos; Tmax = média das máximas

export const TEMPERATURAS_UF = {
  // Norte
  AC: { tmin: 15, tmax: 36 },
  AM: { tmin: 14, tmax: 37 },
  AP: { tmin: 16, tmax: 34 },
  PA: { tmin: 14, tmax: 36 },
  RO: { tmin: 12, tmax: 36 },
  RR: { tmin: 14, tmax: 36 },
  TO: { tmin:  8, tmax: 40 },

  // Nordeste
  AL: { tmin: 16, tmax: 35 },
  BA: { tmin:  5, tmax: 38 }, // interior semiárido pode esfriar
  CE: { tmin: 14, tmax: 38 },
  MA: { tmin: 14, tmax: 38 },
  PB: { tmin: 12, tmax: 38 },
  PE: { tmin: 12, tmax: 38 },
  PI: { tmin: 12, tmax: 42 }, // Piauí: clima mais quente do país
  RN: { tmin: 14, tmax: 38 },
  SE: { tmin: 14, tmax: 36 },

  // Centro-Oeste
  DF: { tmin:  5, tmax: 34 },
  GO: { tmin:  3, tmax: 38 },
  MS: { tmin: -2, tmax: 40 },
  MT: { tmin:  5, tmax: 40 },

  // Sudeste
  ES: { tmin:  8, tmax: 36 },
  MG: { tmin:  0, tmax: 38 }, // Diamantina/serras podem chegar a 0°C
  RJ: { tmin: 10, tmax: 36 },
  SP: { tmin:  2, tmax: 37 },

  // Sul (geadas frequentes)
  PR: { tmin: -5, tmax: 35 },
  RS: { tmin: -8, tmax: 35 }, // RS: geadas severas no planalto
  SC: { tmin: -5, tmax: 35 },
}

const TEMP_PADRAO = { tmin: 5, tmax: 38 }

/**
 * Retorna temperaturas de projeto para um estado.
 * @param {string|null} uf - sigla da UF (ex: 'RN', 'SP')
 */
export function calcularTemperaturas(uf) {
  if (!uf) return TEMP_PADRAO
  return TEMPERATURAS_UF[(uf || '').toUpperCase()] || TEMP_PADRAO
}

// ─── PRIMITIVAS CANÔNICAS (FV-DOM-025) ───────────────────────────────────────
//
// Este bloco é a FONTE ÚNICA das regras elétricas decididas na FV-DOM-023/024.
// Antes dele havia três implementações vivas das mesmas fórmulas — este arquivo,
// `compatibilidadeEletricaService` no backend e `validarArranjo` dentro do
// `ConfiguradorArranjoFV` — que discordavam sobre o fator da Isc, o coeficiente
// de Vmpp, o critério de mínimo e a UNIDADE do coeficiente térmico.
//
// As funções normativas abaixo passaram a COMPOR estas primitivas. Nenhum
// resultado mudou: a equivalência é provada valor a valor contra o git em
// `unifilarEquivalencia.check.js` §7.

/** Temperatura STC — °C. Referência de todas as correções térmicas. */
export const TEMP_STC_C = 25

/**
 * NOCT padrão quando o módulo não declara — Q5 (FV-DOM-024).
 * O backend usava 45 e este arquivo 44; 44 é o canônico.
 */
export const NOCT_PADRAO_C = 44

/** Fator de segurança da corrente — Q1, NBR 16690 §5.2. */
export const FATOR_ISC_NBR16690 = 1.25

/** Irradiâncias de referência do modelo NOCT (IEC 61215 §11.6). */
const G_STC = 1000
const G_NOCT_REF = 800

/**
 * Coeficiente térmico → fração por Kelvin — Q4 (FV-DOM-024).
 *
 * ÚNICO ponto de conversão do sistema. O catálogo `Equipamento` guarda em
 * `%/°C` (campo `coef_temp_voc_pct_c`, faixa [-0,5; -0,15] validada pela regra
 * `COEF_TEMP_VOC_FORA_FAIXA`). O catálogo elétrico estático deste pacote guarda
 * em fração (−0,0028). A heurística aceita os dois e é o motivo de a conversão
 * poder viver num lugar só.
 *
 * Sem ela, `%/°C` tratado como fração infla a correção em ~100× — o defeito que
 * a FV-DOM-023 mediu no wizard (Voc frio de 565 V virava 2179 V).
 *
 * @param {number} coef  em %/°C (canônico) ou em fração/K (legado)
 * @returns {number} fração por Kelvin
 */
export function coefParaFracao(coef) {
  const n = Number(coef)
  if (!Number.isFinite(n)) return 0
  return Math.abs(n) > 0.1 ? n / 100 : n
}

/**
 * Fator de correção térmica linear (IEC 61215): `1 + α × (T − 25)`.
 * `> 1` no frio (α < 0, ΔT < 0), `< 1` no calor.
 *
 * @param {number} coefFracao  coeficiente já em fração/K
 * @param {number} tempC       temperatura da grandeza (°C)
 */
export function fatorTermico(coefFracao, tempC) {
  return 1 + coefFracao * (tempC - TEMP_STC_C)
}

/**
 * Temperatura de célula pelo modelo NOCT (IEC 61215 §11.6), a G = 1000 W/m²:
 *   `T_cel = T_amb + (NOCT − 20) × (1000 / 800)`
 *
 * @param {number} tAmbC
 * @param {number} [noctC]  padrão canônico 44 °C (Q5)
 */
export function temperaturaCelula(tAmbC, noctC = NOCT_PADRAO_C) {
  return tAmbC + (noctC - 20) * (G_STC / G_NOCT_REF)
}

/**
 * Corrente de projeto — Q1, NBR 16690 §5.2: `Isc × strings × 1,25`.
 *
 * Módulos em série não somam corrente; strings em paralelo somam. O fator 1,25
 * é normativo e vale por MPPT.
 *
 * @param {number} isc       Isc do módulo em STC (A)
 * @param {number} [strings] strings em paralelo no MPPT
 */
export function correnteProjeto(isc, strings = 1) {
  const i = Number(isc), n = Number(strings)
  if (!Number.isFinite(i) || !Number.isFinite(n)) return 0
  return i * n * FATOR_ISC_NBR16690
}

// ─── CÁLCULOS DE TENSÃO E CORRENTE (NBR 16690) ───────────────────────────────

/**
 * Voc máximo da string na temperatura mínima (NBR 16690 §5.1)
 *
 * Voc_max = n × Voc_stc × [1 + coef_abs × (Tmin − 25)]
 * coef_abs é a fração absoluta por Kelvin (ex: −0.0028 = −0.28 %/°C)
 *
 * Deve ser ≤ tensão máxima de entrada do inversor (Vmax_CC).
 *
 * @param {number} voc        - Voc do módulo em STC (V)
 * @param {number} nModulos   - quantidade de módulos em série na string
 * @param {number} coefAbs    - coef. temp. Voc em fração/K (ex: -0.0028)
 * @param {number} tmin       - temperatura mínima de projeto (°C)
 * @returns {number} Voc_max da string (V)
 */
export function calcularVocMaxString(voc, nModulos, coefAbs, tmin) {
  // Compõe a primitiva canônica. O piso de 0,8 é trava de segurança desta
  // apresentação (só dispararia com Tmin acima de ~99 °C) e permanece aqui —
  // levá-lo à primitiva mudaria o backend, que nunca o teve.
  const fator = fatorTermico(coefAbs, tmin)   // >1 quando Tmin < 25°C
  return +(voc * nModulos * Math.max(fator, 0.8)).toFixed(1)
}

/**
 * Vmpp mínimo da string na temperatura máxima de célula (NBR 16690 §5.1)
 *
 * Temperatura de célula na condição STC (G = 1000 W/m²):
 *   Tcell = Tamb + (NOCT − 20) / 0.8 × 1.0 = Tamb + 1.25 × (NOCT − 20)
 *
 * Vmpp_min = n × Vmpp_stc × [1 + coef_abs × (Tcell − 25)]
 *
 * Deve ser ≥ Vmpp_mín do inversor.
 *
 * @param {number} vmpp     - Vmpp do módulo em STC (V)
 * @param {number} nModulos - quantidade de módulos em série
 * @param {number} coefAbs  - coef. temp. Voc em fração/K (ex: -0.0028)
 * @param {number} tmax     - temperatura máxima ambiente (°C)
 * @param {number} noct     - temperatura NOCT do módulo (°C), padrão 44°C
 * @returns {number} Vmpp_min da string (V)
 */
export function calcularVmppMinString(vmpp, nModulos, coefAbs, tmax, noct = NOCT_PADRAO_C) {
  // `1.25 × (noct − 20)` era o mesmo `(noct − 20) × (1000/800)` do backend,
  // escrito de outra forma. Agora é uma conta só.
  const tCelula = temperaturaCelula(tmax, noct)
  const fator   = fatorTermico(coefAbs, tCelula)   // <1 quando Tcell > 25°C
  return +(vmpp * nModulos * Math.max(fator, 0.5)).toFixed(1)
}

/**
 * Corrente de curto-circuito máxima da string (NBR 16690 §5.2)
 * Isc_max = Isc_stc × 1.25 (fator de segurança normativo)
 *
 * @param {number} isc - Isc do módulo em STC (A)
 * @returns {number}
 */
export function calcularIscMax(isc) {
  return +correnteProjeto(isc, 1).toFixed(2)
}

// ─── CORRENTE DE SAÍDA AC (NBR 5410) ─────────────────────────────────────────

/**
 * Corrente nominal de saída AC do inversor.
 *
 * Monofásico (1Ø): I = P / (V × fp)
 * Bifásico   (2Ø): I = P / (V × fp)     — V é a tensão fase-fase (220V)
 * Trifásico  (3Ø): I = P / (√3 × V × fp) — V é tensão de linha (380V)
 *
 * NOTA: bifásico usa a mesma fórmula que monofásico porque V_LL = 220V
 *       (a corrente circula pelo condutor ativo ao longo de 220V de diferença).
 *
 * @param {number} potenciaKW - potência nominal AC (kW)
 * @param {number} fasesAC    - 1, 2 ou 3
 * @param {number} tensaoV    - tensão nominal (V). Trifásico: usar 380V.
 * @param {number} fp         - fator de potência, padrão 0.95
 * @returns {number} corrente em A
 */
export function calcularCorrenteAC(potenciaKW, fasesAC, tensaoV, fp = 0.95) {
  const potW = potenciaKW * 1000
  if (fasesAC === 3) return +(potW / (tensaoV * Math.sqrt(3) * fp)).toFixed(1)
  return +(potW / (tensaoV * fp)).toFixed(1)
}

// ─── TABELA DE CABOS NBR 5410 ─────────────────────────────────────────────────
// Tabela 36: cobre, PVC 70 °C, 2 condutores carregados, MÉTODO A1 (eletroduto
// embutido em parede isolante) — o mais conservador. O rótulo antigo dizia B2,
// mas os valores (4 mm² = 26 A, 6 mm² = 34 A) são os da coluna A1.
// Para cabo DC FV (ao sol, 65°C): aplicar fator 0.87 (Tab. 40, 65°C/40°C base)

const TABELA_CABO_NBR5410 = [
  { imax: 14.5, secao: '1.5', disj: '10' },
  { imax: 19.5, secao: '2.5', disj: '16' },
  { imax: 26,   secao: '4',   disj: '20' },
  { imax: 34,   secao: '6',   disj: '25' },
  { imax: 46,   secao: '10',  disj: '32' },
  { imax: 61,   secao: '16',  disj: '50' },
  { imax: 80,   secao: '25',  disj: '63' },
  { imax: 99,   secao: '35',  disj: '80' },
  { imax: 119,  secao: '50',  disj: '100'},
  { imax: 151,  secao: '70',  disj: '125'},
  { imax: 182,  secao: '95',  disj: '160'},
  { imax: 210,  secao: '120', disj: '200'},
]

/**
 * Mesma Tabela 36, MÉTODO B1 (eletroduto aparente sobre parede), 2 condutores
 * carregados, PVC 70 °C, 30 °C. É o do ramal CA de micro (fase-neutro): o
 * responsável técnico usa 4 mm² até 32 A (2026-11-30).
 */
const TABELA_CABO_B1 = [
  { imax: 17.5, secao: '1.5' }, { imax: 24, secao: '2.5' }, { imax: 32, secao: '4' },
  { imax: 41, secao: '6' }, { imax: 57, secao: '10' }, { imax: 76, secao: '16' },
  { imax: 101, secao: '25' }, { imax: 125, secao: '35' }, { imax: 151, secao: '50' },
  { imax: 192, secao: '70' }, { imax: 232, secao: '95' }, { imax: 269, secao: '120' },
]

/**
 * Mesma Tabela 36, método B1, TRÊS condutores carregados (circuito trifásico, ou
 * duas fases + neutro — NBR 5410 Tab. 46). Auditoria 2026-12-06: o trifásico
 * usava a coluna de 2 condutores e punha 32 A em 4 mm² (Iz 28 A).
 */
const TABELA_CABO_B1_3C = [
  { imax: 15.5, secao: '1.5' }, { imax: 21, secao: '2.5' }, { imax: 28, secao: '4' },
  { imax: 36, secao: '6' }, { imax: 50, secao: '10' }, { imax: 68, secao: '16' },
  { imax: 89, secao: '25' }, { imax: 110, secao: '35' }, { imax: 134, secao: '50' },
  { imax: 171, secao: '70' }, { imax: 207, secao: '95' }, { imax: 239, secao: '120' },
]

/**
 * Menor seção do método B1 com ampacidade ≥ `corrente`; `null` acima da tabela.
 * `condutores`: condutores carregados — 2 (fase-neutro, fase-fase) ou 3 (trifásico).
 */
export function caboB1(corrente, { condutores = 2 } = {}) {
  const i = Number(corrente)
  if (!Number.isFinite(i) || i <= 0) return null
  const tabela = condutores === 3 ? TABELA_CABO_B1_3C : TABELA_CABO_B1
  return tabela.find((r) => r.imax >= i) ?? null
}

/** Condutores carregados do circuito CA: 3 no trifásico, 2 nos demais. */
export function condutoresCarregados(fases) {
  return Number(fases) === 3 ? 3 : 2
}

/**
 * Seleciona a seção mínima de cabo pelo critério de aquecimento (NBR 5410 Tab. 36).
 *
 * Para circuito DC fotovoltaico (tipo 'cc'):
 *   - Fator de projeto normativo: 1.25 (NBR 16690 §6.1)
 *   - Seção mínima: 4 mm² (NBR 16690 §6.1.1)
 *
 * @param {number} corrente - corrente de projeto (A)
 * @param {{ tipo?: 'cc'|'ca' }} opts
 * @returns {{ secao: string, imax: number, disj: string }}
 */
export function selecionarCabo(corrente, { tipo = 'ca' } = {}) {
  const fatorProj  = tipo === 'cc' ? 1.25 : 1.0
  const correnteProjeto = corrente * fatorProj

  for (const row of TABELA_CABO_NBR5410) {
    if (row.imax >= correnteProjeto) {
      // Mínimo 4 mm² para cabo DC FV (NBR 16690 §6.1.1)
      if (tipo === 'cc' && parseFloat(row.secao) < 4) {
        return TABELA_CABO_NBR5410.find(r => parseFloat(r.secao) >= 4) || row
      }
      return row
    }
  }
  return TABELA_CABO_NBR5410[TABELA_CABO_NBR5410.length - 1]
}

// ─── FUSÍVEL DE STRING (NBR 16690 §5.3) ──────────────────────────────────────

/** Correntes nominais de fusível gPV comerciais (A). */
export const FUSIVEIS_GPV_A = Object.freeze([10, 12, 15, 16, 20, 25, 30, 32, 35, 40])

/**
 * Proteção de sobrecorrente por string — auditoria 2026-12-06.
 *
 * Com até 2 strings em paralelo a corrente reversa numa string em falta é a de
 * UMA string: o módulo suporta, sem fusível. Com 3 ou mais, a reversa é
 * (n − 1) × 1,25 × Isc; se o módulo declara o fusível série máximo e a reversa
 * cabe nele, também dispensa. Senão: fusível gPV por string (nos dois polos),
 * 1,5 × Isc ≤ In ≤ 2,4 × Isc e In ≤ fusível série máximo do módulo, com tensão
 * nominal ≥ Voc máximo da string.
 *
 * Substitui o "disjuntor CC" que vinha da coluna `disj` da tabela A1 de cabos —
 * coluna de circuito CA que não olha a corrente (Isc 16,5 A saía com 20 A,
 * abaixo de 1,25 × Isc).
 *
 * @returns {{ exigido: boolean|null, corrente_a: number|null, faixa_a: {min:number,max:number}|null,
 *             corrente_reversa_a: number|null, fusivel_serie_max: number|null, motivo: string }}
 */
export function fusivelDeString({ isc, stringsParalelo, fusivelSerieMax = null } = {}) {
  const i = Number(isc)
  const n = Number(stringsParalelo)
  const fmax = fusivelSerieMax === null || fusivelSerieMax === undefined || fusivelSerieMax === ''
    || !(Number(fusivelSerieMax) > 0) ? null : Number(fusivelSerieMax)
  const base = { corrente_a: null, faixa_a: null, corrente_reversa_a: null, fusivel_serie_max: fmax }
  if (!(i > 0) || !Number.isInteger(n) || n < 1) {
    return { ...base, exigido: null, motivo: 'Sem Isc do módulo ou sem o nº de strings não há como avaliar.' }
  }
  if (n <= 2) {
    return { ...base, exigido: false, motivo: `${n} string(s) em paralelo: a corrente reversa não passa da de uma string.` }
  }
  const reversa = +((n - 1) * correnteProjeto(i)).toFixed(2)
  if (fmax !== null && reversa <= fmax) {
    return { ...base, corrente_reversa_a: reversa, exigido: false,
      motivo: `Corrente reversa ${reversa} A ≤ fusível série máximo do módulo (${fmax} A).` }
  }
  const min = +(1.5 * i).toFixed(2)
  const max = +Math.min(2.4 * i, fmax ?? Infinity).toFixed(2)
  const In = FUSIVEIS_GPV_A.find((f) => f >= min && f <= max) ?? null
  return {
    ...base, corrente_reversa_a: reversa, faixa_a: { min, max }, exigido: true, corrente_a: In,
    motivo: In === null
      ? `Nenhum fusível gPV padrão entre ${min} e ${max} A — reveja o arranjo.`
      : `${n} strings em paralelo: fusível gPV ${In} A por string (${min}–${max} A)` +
        (fmax === null ? '; confira o fusível série máximo na ficha do módulo.' : '.'),
  }
}

// ─── DPS FOTOVOLTAICO (NBR 5419 + NBR 16800) ─────────────────────────────────

/**
 * Seleciona DPS DC conforme NBR 5419:2015 §5.5 e NBR 16800:2020.
 * Tensão de operação contínua mínima: Uc ≥ 1.2 × Voc_max (NBR 5419)
 *
 * @param {number} vocMax - Voc máximo da string já com correção térmica (V)
 * @returns {{ modelo: string, nivel: string, ucMin: number }}
 */
export function selecionarDPS(vocMax) {
  const ucMin = Math.ceil(vocMax * 1.2)
  if (ucMin <= 600)  return { modelo: 'DPS DC 600V / In=20kA',  nivel: 'Tipo II',   ucMin }
  if (ucMin <= 1000) return { modelo: 'DPS DC 1000V / In=20kA', nivel: 'Tipo II',   ucMin }
  return                    { modelo: 'DPS DC 1200V / In=40kA', nivel: 'Tipo I+II', ucMin }
}

// ─── MODELO ELÉTRICO CENTRALIZADO ─────────────────────────────────────────────

/**
 * Monta o modelo elétrico completo para um projeto FV.
 * Serve como fonte de verdade para o diagrama unifilar e o memorial técnico.
 *
 * @param {object} params
 * @param {object}   params.painel         - objeto painel (inclui painel.id)
 * @param {object}   params.inversor       - objeto inversor
 * @param {Array}    params.arranjoMPPTs   - [{numStrings, modulosPorString}] ou null
 * @param {object}   params.dimensionamento - slice do contexto FV
 * @param {object}   params.dadosConsumo   - slice do contexto FV
 * @param {string}   params.uf             - sigla da UF (ex: 'RN')
 * @returns {object} electricalModel
 */
export function montarModeloEletrico({
  painel         = null,
  inversor       = null,
  arranjoMPPTs   = null,
  dimensionamento = {},
  dadosConsumo    = {},
  uf              = null,
}) {
  // ── Temperatura de projeto ──────────────────────────────────────────────────
  const { tmin, tmax } = calcularTemperaturas(uf)

  // ── Parâmetros do módulo ────────────────────────────────────────────────────
  // coef_temp_voc e temp_noct só existem em DADOS_ELETRICOS_PAINEIS (catálogo elétrico)
  // SeletorPaineis não os inclui no objeto selecionado → busca pelo ID
  const catEletrico = painel?.id ? (DADOS_ELETRICOS_PAINEIS[painel.id] ?? null) : null

  const voc      = catEletrico?.voc      || painel?.voc      || 49.5
  const vmpp     = catEletrico?.vmpp     || painel?.vmpp     || 41.2
  const isc      = catEletrico?.isc      || painel?.isc      || 13.9
  const pmpp     = catEletrico?.potencia_w || painel?.potenciaW || painel?.pmpp || 550
  const coefAbs  = catEletrico?.coef_temp_voc || painel?.coef_temp_voc || -0.0029
  const noct     = catEletrico?.temp_noct || painel?.temp_noct || 44
  // Sem valor declarado é ausência (null), nunca um número suposto.
  const fusivelSerieMax = painel?.fusivel_serie_max ?? catEletrico?.fusivel_serie_max ?? null

  // ── Parâmetros do inversor ──────────────────────────────────────────────────
  const invPotKW = inversor?.potenciaKW  || dimensionamento?.potenciaArredondada || 5
  const invNMPPT = inversor?.nMppts      || 1
  const invTipo  = (inversor?.tipo || 'string').toLowerCase()

  // ── Fase e tensão AC ────────────────────────────────────────────────────────
  const tipoLig = (dadosConsumo?.tipoLigacao || 'monofasico')
    .toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  const fasesAC  = tipoLig.includes('trifas') ? 3 : tipoLig.includes('bifas') ? 2 : 1
  const tensaoBase = parseInt(dadosConsumo?.tensao) || 220
  const tensaoAC   = fasesAC === 3 ? 380 : tensaoBase

  // ── Arranjo por MPPT ────────────────────────────────────────────────────────
  let mppts = arranjoMPPTs && arranjoMPPTs.length > 0 ? arranjoMPPTs : null
  if (!mppts) {
    // Fallback para modelo legado (numStrings total, sem estrutura multi-MPPT)
    const numStrings = dimensionamento?.numStrings ?? 1
    const numPaineis = dimensionamento?.numPaineis ?? 6
    const modPorStr  = Math.ceil(numPaineis / Math.max(numStrings, 1))
    const nMppts     = Math.max(invNMPPT, 1)
    const strPorMppt = Math.ceil(numStrings / nMppts)
    mppts = Array.from({ length: nMppts }, () => ({
      numStrings:      strPorMppt,
      modulosPorString: modPorStr,
    }))
  }

  // ── Cálculo elétrico por MPPT ────────────────────────────────────────────────
  const mpptCalc = mppts.map((m, idx) => {
    const nSer    = m.modulosPorString
    const vocMax  = calcularVocMaxString(voc,  nSer, coefAbs, tmin)
    const vmppMin = calcularVmppMinString(vmpp, nSer, coefAbs, tmax, noct)
    const iscMaxS = calcularIscMax(isc)
    const iscTotM = +(iscMaxS * m.numStrings).toFixed(1)
    return {
      mppt:         idx + 1,
      numStrings:   m.numStrings,
      modPorString: nSer,
      vocMax,
      vmppMin,
      iscMaxStr:    iscMaxS,
      iscTotalMPPT: iscTotM,
      dps:          selecionarDPS(vocMax),
      fusivel:      fusivelDeString({ isc, stringsParalelo: m.numStrings, fusivelSerieMax }),
    }
  })

  // ── Totais ─────────────────────────────────────────────────────────────────
  const numPaineisTotal = mppts.reduce((s, m) => s + m.numStrings * m.modulosPorString, 0)
  const numStringsTotal = mppts.reduce((s, m) => s + m.numStrings, 0)
  const vocMaxGlobal    = Math.max(...mpptCalc.map(m => m.vocMax))
  const iscTotalDC      = +mpptCalc.reduce((s, m) => s + m.iscTotalMPPT, 0).toFixed(1)

  // ── Cabos e proteções ───────────────────────────────────────────────────────
  const iscStrMax = calcularIscMax(isc)
  // A coluna `disj` da tabela de cabos é de circuito CA: no CC ela não vale
  // (auditoria 2026-12-06). A proteção de sobrecorrente CC é o fusível de string.
  const { disj: _disjCA, ...caboDC } = selecionarCabo(iscStrMax, { tipo: 'cc' })
  const iac       = calcularCorrenteAC(invPotKW, fasesAC, tensaoAC)
  // 2026-12-05: disjuntor CA pela regra do responsável técnico, a mesma dos
  // micros — corrente de saída + 5 % → disjuntor padrão → cabo que o suporta
  // (NBR 5410 B1). A coluna `disj` da tabela não olha a corrente: 12 kW tri
  // (18,2 A) saía com disjuntor de 16 A, abaixo da corrente.
  const protAC    = protecaoCoordenada(iac, { condutores: condutoresCarregados(fasesAC) })
  const caboAC    = protAC.disjuntor_a === null
    ? selecionarCabo(iac, { tipo: 'ca' })
    : { secao: String(protAC.cabo_mm2), disj: String(protAC.disjuntor_a), imax: null }
  const dpsGlobal = selecionarDPS(vocMaxGlobal)

  // ── Labels de fase ──────────────────────────────────────────────────────────
  const fasesLabel = fasesAC === 1 ? `1Ø ${tensaoAC}V`
                   : fasesAC === 2 ? `2Ø ${tensaoAC}V`
                   :                 `3Ø 380V`
  const disjLabel  = fasesAC === 1 ? '1P' : fasesAC === 2 ? '2P' : '3P'

  return {
    temperatura: { tmin, tmax, uf: uf ?? '—' },
    sistema: {
      potenciaCC:  +(numPaineisTotal * pmpp / 1000).toFixed(2),
      potenciaCA:  invPotKW,
      fasesAC,
      tensaoAC,
      tipoLigacao: tipoLig,
    },
    modulos:  { voc, vmpp, isc, pmpp, coefAbs, noct, quantidade: numPaineisTotal },
    inversor: { potencia: invPotKW, nMppts: invNMPPT, tipo: invTipo, fasesAC },
    mppts:    mpptCalc,
    resumo:   { numPaineis: numPaineisTotal, numStrings: numStringsTotal, vocMaxGlobal, iscTotalDC },
    cabos:    { dc: caboDC, ac: caboAC, aterramento: '6' },
    protecoes:{
      djACamp: caboAC.disj, dps: dpsGlobal,
      // Fusível por string do MPPT que mais exige (o maior nº de strings em paralelo).
      fusivelString: mpptCalc.reduce((a, m) => (m.fusivel.exigido && (!a || m.numStrings > a.strings)
        ? { ...m.fusivel, strings: m.numStrings } : a), null),
    },
    fasesLabel,
    disjLabel,
    iac,
  }
}
