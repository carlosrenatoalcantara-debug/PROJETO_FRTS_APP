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
import { correnteMinimaCondutorCC, temperaturaCaboJuntoModulo, CIRCUITO_CC } from './dimensionamentoCondutorCC.js'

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
  RN: { tmin: 18, tmax: 38 }, // RT 2026-12-15: Tmín de projeto 18 °C (igual a CLIMA_PADRAO_UF)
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

/**
 * Temperaturas de PROJETO — 2026-12-15 (decisão do RT).
 *
 * O histórico do LOCAL (fonte escolhida no projeto: INPE ou NASA) manda; a
 * tabela por UF é só o fallback quando o projeto não tem o histórico gravado.
 * Valores fora de faixa física (ou Tmín ≥ Tmáx) são ignorados — nunca um dado
 * corrompido decide o Voc a frio.
 *
 * @param {string|null} uf
 * @param {{tmin?:number, tmax?:number, fonte?:string}|null} [historico]
 * @returns {{tmin:number, tmax:number, origem:'local'|'uf', fonte:string|null}}
 */
export function temperaturasDeProjeto(uf, historico = null) {
  const n = (v) => (v === null || v === undefined || v === '' ? null : (Number.isFinite(Number(v)) ? Number(v) : null))
  const tmin = n(historico?.tmin)
  const tmax = n(historico?.tmax)
  const valido = tmin !== null && tmax !== null && tmin >= -40 && tmin <= 35 && tmax >= 15 && tmax <= 60 && tmin < tmax
  const t = calcularTemperaturas(uf)
  if (!valido) return { tmin: t.tmin, tmax: t.tmax, origem: 'uf', fonte: null, tmin_origem: 'uf', tmax_origem: 'uf' }
  // Decisão do RT (2026-12-15, "decisões mais seguras"): envoltória. O histórico
  // do local (NASA/INPE/manual) é MÉDIA climatológica — mais branda que o extremo
  // da tabela INMET por UF. Vale o mais severo: Tmín menor (Voc máx) e Tmáx
  // maior (Vmpp mín). O local só manda quando é mais severo que a tabela.
  const tminLocal = tmin <= t.tmin
  const tmaxLocal = tmax >= t.tmax
  return {
    tmin: tminLocal ? tmin : t.tmin,
    tmax: tmaxLocal ? tmax : t.tmax,
    origem: 'local', fonte: historico?.fonte ?? null,
    tmin_origem: tminLocal ? 'local' : 'uf',
    tmax_origem: tmaxLocal ? 'local' : 'uf',
    historico: { tmin, tmax },
  }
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

/**
 * Fator 1,25 do circuito do ARRANJO/SUBARRANJO sem proteção (NBR 16690, Tabela 5).
 * Não vale para a série (1,5 × Isc ou In) nem é limite de inversor: o critério
 * por trecho está em `dimensionamentoCondutorCC`.
 */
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
 * Corrente do circuito do arranjo sem proteção (NBR 16690, Tabela 5): `Isc × strings × 1,25`.
 *
 * Módulos em série não somam corrente; strings em paralelo somam. Cada
 * MPPT independente é um arranjo.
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
 * Voc máximo da string na temperatura mínima (NBR 16690, tensão máxima do arranjo)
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
 * Vmpp mínimo da string na temperatura máxima de célula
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
 * Isc × 1,25 de uma string (corrente do arranjo de 1 string, NBR 16690 Tabela 5).
 * Não é o critério do cabo da série nem limite do inversor.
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
 *   - Fator 1,25 (tabela legada de cabo PVC; o cabo solar usa `caboSolarCC`)
 *   - Seção mínima: 4 mm² (prática do RT)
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
      // Mínimo 4 mm² para cabo DC FV (prática do RT)
      if (tipo === 'cc' && parseFloat(row.secao) < 4) {
        return TABELA_CABO_NBR5410.find(r => parseFloat(r.secao) >= 4) || row
      }
      return row
    }
  }
  return TABELA_CABO_NBR5410[TABELA_CABO_NBR5410.length - 1]
}

// ─── CABO SOLAR CC (NBR 16612 / EN 50618, Anexo A) ──────────────────────────
//
// Auditoria 2026-12-06 (item 7): o cabo CC era escolhido na tabela de cabo PVC
// 70 °C (NBR 5410, A1) com o fator 1,25 aplicado DUAS vezes (1,56 × Isc) e sem
// correção de temperatura. O cabo da string é cabo solar (NBR 16612: 90 °C em
// regime, 120 °C de condutor), instalado atrás dos módulos.
//
// Capacidade (A) a 60 °C ambiente, condutor 120 °C — dois cabos carregados
// adjacentes sobre superfície, a condição mais desfavorável da tabela.
const TABELA_CABO_SOLAR = [
  { secao: '1.5', imax: 24 }, { secao: '2.5', imax: 33 }, { secao: '4', imax: 44 },
  { secao: '6', imax: 57 }, { secao: '10', imax: 79 }, { secao: '16', imax: 107 },
  { secao: '25', imax: 142 }, { secao: '35', imax: 176 },
]
// Fator de correção pela temperatura ambiente do cabo (base 60 °C).
const FATOR_TEMPERATURA_CABO_SOLAR = [
  { ate: 60, fator: 1.00 }, { ate: 70, fator: 0.91 }, { ate: 80, fator: 0.82 },
  { ate: 90, fator: 0.71 }, { ate: 100, fator: 0.58 }, { ate: 110, fator: 0.41 },
]
/** Seção mínima de cabo CC FV adotada pela empresa (NBR 16690, prática do RT). */
export const SECAO_MINIMA_CC_MM2 = 4

/**
 * Cabo solar CC pelo critério de aquecimento:
 *   Iz × fator(temperatura do cabo) ≥ corrente de projeto
 * A corrente mínima do circuito JÁ vem pronta (`correnteMinimaCondutorCC`) — aqui
 * não se multiplica de novo. Temperatura do cabo: `temperaturaCaboJuntoModulo`; a faixa da tabela é
 * arredondada para cima (conservador). Mínimo de 4 mm².
 *
 * @returns {{ secao:string, imax:number, iz_corrigida:number, fator:number, temperatura_c:number }|null}
 */
export function caboSolarCC(correnteProjetoA, temperaturaCaboC) {
  const i = Number(correnteProjetoA)
  const t = Number(temperaturaCaboC)
  if (!(i > 0) || !Number.isFinite(t)) return null
  const faixa = FATOR_TEMPERATURA_CABO_SOLAR.find((f) => t <= f.ate)
  if (!faixa) return null
  for (const linha of TABELA_CABO_SOLAR) {
    if (Number(linha.secao) < SECAO_MINIMA_CC_MM2) continue
    const iz = +(linha.imax * faixa.fator).toFixed(1)
    if (iz >= i) return { secao: linha.secao, imax: linha.imax, iz_corrigida: iz, fator: faixa.fator, temperatura_c: +t.toFixed(1) }
  }
  return null
}

// ─── FUSÍVEL DE STRING (NBR 16690, proteção contra sobrecorrente) ──────────────────────────────────────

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
  // 2026-12-15: histórico de temperatura do local { tmin, tmax, fonte }; sem ele, tabela da UF.
  temperaturas    = null,
  // 2026-12-06 (itens 8 e 9): `estrito` = nenhum valor inventado. Faltando dado
  // do módulo ou do inversor, devolve `{ incompleto: true, lacunas, faltando }`
  // em vez de desenhar com 49,5 V / 13,9 A / 550 W / 5 kW / P÷(V×0,95). O fluxo
  // atual (backend) usa estrito; as telas legadas ainda não.
  estrito         = false,
}) {
  // ── Temperatura de projeto ──────────────────────────────────────────────────
  const tProj = temperaturasDeProjeto(uf, temperaturas)
  const { tmin, tmax } = tProj

  // ── Parâmetros do módulo ────────────────────────────────────────────────────
  // coef_temp_voc e temp_noct só existem em DADOS_ELETRICOS_PAINEIS (catálogo elétrico)
  // SeletorPaineis não os inclui no objeto selecionado → busca pelo ID
  const catEletrico = painel?.id ? (DADOS_ELETRICOS_PAINEIS[painel.id] ?? null) : null

  const declarado = {
    voc:   catEletrico?.voc || painel?.voc || null,
    vmpp:  catEletrico?.vmpp || painel?.vmpp || null,
    isc:   catEletrico?.isc || painel?.isc || null,
    potencia_w: catEletrico?.potencia_w || painel?.potenciaW || painel?.pmpp || null,
    coef_temp_voc: catEletrico?.coef_temp_voc || painel?.coef_temp_voc || null,
    temp_noct: catEletrico?.temp_noct || painel?.temp_noct || null,
  }
  const faltaModulo = ['voc', 'vmpp', 'isc', 'potencia_w', 'coef_temp_voc'].filter((c) => !(Number(declarado[c]) !== 0 && Number.isFinite(Number(declarado[c]))))
  const correnteAcFicha = Number(inversor?.correnteAcMax) > 0 ? Number(inversor.correnteAcMax) : null
  const faltaInversor = [
    ...(Number(inversor?.potenciaKW) > 0 ? [] : ['potencia_kw']),
    ...(correnteAcFicha === null ? ['corrente_ac_saida'] : []),
  ]
  if (estrito && (faltaModulo.length > 0 || faltaInversor.length > 0)) {
    const faltando = [
      ...(faltaModulo.length ? [{ equipamento: 'modulo', equipamento_id: painel?.equipamento_id ?? null,
        rotulo: [painel?.marca, painel?.modelo].filter(Boolean).join(' ') || null, campos: faltaModulo }] : []),
      ...(faltaInversor.length ? [{ equipamento: 'inversor', equipamento_id: inversor?.equipamento_id ?? null,
        rotulo: [inversor?.marca, inversor?.modelo].filter(Boolean).join(' ') || null, campos: faltaInversor }] : []),
    ]
    return {
      incompleto: true,
      lacunas: [...faltaModulo.map((c) => `modulo.${c}`), ...faltaInversor.map((c) => `inversor.${c}`)],
      faltando,
    }
  }
  // Fora do modo estrito (telas legadas) os valores de referência continuam.
  const voc      = declarado.voc  || 49.5
  const vmpp     = declarado.vmpp || 41.2
  const isc      = declarado.isc  || 13.9
  const pmpp     = declarado.potencia_w || 550
  // %/°C (catálogo) ou fração/K (legado) — sempre fração aqui.
  const coefAbs  = declarado.coef_temp_voc ? coefParaFracao(declarado.coef_temp_voc) : -0.0029
  // NOCT não está cadastrado em nenhum módulo do catálogo (2026-12-06): usa o
  // valor de referência e AVISA (link para completar), sem bloquear o desenho.
  const noct     = declarado.temp_noct || NOCT_PADRAO_C
  const avisos   = declarado.temp_noct ? [] : [{ equipamento: 'modulo', equipamento_id: painel?.equipamento_id ?? null,
    campo: 'temp_noct', mensagem: `NOCT do módulo não cadastrado — usado ${NOCT_PADRAO_C} °C de referência.` }]
  // Sem valor declarado é ausência (null), nunca um número suposto.
  const fusivelSerieMax = painel?.fusivel_serie_max ?? catEletrico?.fusivel_serie_max ?? null

  // ── Parâmetros do inversor ──────────────────────────────────────────────────
  const invPotKW = Number(inversor?.potenciaKW) || dimensionamento?.potenciaArredondada || 5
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
    const fusivel = fusivelDeString({ isc, stringsParalelo: m.numStrings, fusivelSerieMax })
    // Corrente mínima do cabo da série: depende da proteção e das strings em
    // paralelo no MPPT (Tabela 5) — 1,25 × Isc não serve para este trecho.
    const condutor = correnteMinimaCondutorCC({
      circuito: CIRCUITO_CC.SERIE, isc, stringsParalelo: m.numStrings,
      iscInicial: painel?.isc_inicial ?? null, ganhoBifacialPct: painel?.ganho_bifacial_pct ?? null,
      protegido: fusivel.exigido, correnteProtecaoA: fusivel.corrente_a,
    })
    return {
      mppt:         idx + 1,
      numStrings:   m.numStrings,
      modPorString: nSer,
      vocMax,
      vmppMin,
      iscMaxStr:    iscMaxS,
      iscTotalMPPT: iscTotM,
      dps:          selecionarDPS(vocMax),
      fusivel,
      condutor,
      ibCabo:       condutor.corrente_a,
    }
  })

  // ── Totais ─────────────────────────────────────────────────────────────────
  const numPaineisTotal = mppts.reduce((s, m) => s + m.numStrings * m.modulosPorString, 0)
  const numStringsTotal = mppts.reduce((s, m) => s + m.numStrings, 0)
  const vocMaxGlobal    = Math.max(...mpptCalc.map(m => m.vocMax))
  const iscTotalDC      = +mpptCalc.reduce((s, m) => s + m.iscTotalMPPT, 0).toFixed(1)

  // ── Cabos e proteções ───────────────────────────────────────────────────────
  const iscStrMax = calcularIscMax(isc)
  // Cabo solar CC: a maior corrente mínima entre as séries (Tabela 5, conforme a
  // proteção), corrigida pela temperatura do cabo junto ao módulo: a da célula,
  // e nunca menos que Tamb máx + 40 °C.
  // Fusível exigido sem valor padrão possível: o cabo fica PENDENTE até rever o
  // arranjo; a seção desenhada é a provisória, pelo piso de qualquer proteção de
  // string (In ≥ 1,5 × Isc) — o que a correção do arranjo vai exigir.
  const pisoProtegido = correnteMinimaCondutorCC({ circuito: CIRCUITO_CC.SERIE, isc, stringsParalelo: 1, protegido: false }).corrente_a ?? 0
  const correnteCabo = Math.max(0, ...mpptCalc.map((m) => m.condutor.corrente_a ?? pisoProtegido))
  const caboPendente = mpptCalc.filter((m) => m.condutor.corrente_a === null).map((m) => ({ mppt: m.mppt, faltando: m.condutor.faltando }))
  const tempCabo  = temperaturaCaboJuntoModulo(tmax, temperaturaCelula(tmax, noct))
  const solar     = caboSolarCC(correnteCabo, tempCabo)
  const caboDC    = solar ?? (() => { const { disj: _d, ...c } = selecionarCabo(iscStrMax, { tipo: 'cc' }); return c })()
  // Item 8: corrente CA = a máxima de saída da FICHA do inversor. A fórmula
  // P ÷ (V × 0,95) só sobrevive fora do modo estrito (telas legadas).
  const iac       = correnteAcFicha ?? calcularCorrenteAC(invPotKW, fasesAC, tensaoAC)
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
    temperatura: { tmin, tmax, uf: uf ?? '—', origem: tProj.origem, fonte: tProj.fonte, tmin_origem: tProj.tmin_origem, tmax_origem: tProj.tmax_origem, historico: tProj.historico ?? null },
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
    cabos:    { dc: { ...caboDC, corrente_minima_a: correnteCabo || null, pendencias: caboPendente }, ac: caboAC, aterramento: '6' },
    protecoes:{
      djACamp: caboAC.disj, dps: dpsGlobal,
      // Fusível por string do MPPT que mais exige (o maior nº de strings em paralelo).
      fusivelString: mpptCalc.reduce((a, m) => (m.fusivel.exigido && (!a || m.numStrings > a.strings)
        ? { ...m.fusivel, strings: m.numStrings } : a), null),
    },
    fasesLabel,
    disjLabel,
    iac,
    corrente_ac_origem: correnteAcFicha !== null ? 'ficha' : 'estimada',
    avisos,
  }
}
