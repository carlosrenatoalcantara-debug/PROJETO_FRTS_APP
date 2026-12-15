/**
 * valoresNormativosRT.check.js — 2026-12-15
 *
 * Decisões do responsável técnico aplicadas ao código:
 *   1. RN: Tmín de projeto 18 °C (as duas tabelas do fv-shared concordam);
 *   2. Voc a frio de `montarStrings` pelo coeficiente REAL e a Tmín da UF; sem
 *      coeficiente, fator 1,15 conservador com aviso;
 *   3. EV: Tab. 36 método B1 (eletroduto embutido em alvenaria), 3 condutores —
 *      35 mm² = 110 A e 70 mm² = 171 A;
 *   4. aterramento e queda de tensão sem valor NÃO contam como conformes.
 *
 *   node backend/src/dominio/__checks__/valoresNormativosRT.check.js
 */
import { calcularTemperaturas } from '@fortesolar/fv-shared/engenharia/normativa'
import { CLIMA_PADRAO_UF } from '@fortesolar/fv-shared/engenharia/catalogo-eletrico'
import { montarStrings, extrairSpecsModulo, extrairSpecsInversor } from '../../services/compatibilidadeFV.js'
import { executarCalculosProjetoEV, gerarChecklistConformidadeNormas } from '../../utils/calculosCarregadorEV.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

// 1 · RN 18 °C
ok(calcularTemperaturas('RN').tmin === 18, `RN Tmín = ${calcularTemperaturas('RN').tmin} °C`)
ok(CLIMA_PADRAO_UF.RN.tmin === calcularTemperaturas('RN').tmin, 'as duas tabelas de clima concordam no RN')

// 2 · Voc a frio real
const INV = extrairSpecsInversor({ fabricante: 'S', modelo: 'X', especificacoes: {
  potencia_kw: 15, fases: 3, tensao_max_entrada: 1000, tensao_mppt_min: 200, tensao_mppt_max: 850, corrente_isc_max: 25, n_mppts: 3 } })
const base = { potencia_w: 650, voc_v: 45.5, isc_a: 18.35, vmpp_v: 38.1, impp_a: 17.06 }
const comCoef = extrairSpecsModulo({ especificacoes: { ...base, coef_temp_voc: -0.26 } })
const semCoef = extrairSpecsModulo({ especificacoes: base })
const rReal = montarStrings({ modulo: comCoef, inversor: INV, qtd_modulos_total: 24, uf: 'RN' })
const rSem = montarStrings({ modulo: semCoef, inversor: INV, qtd_modulos_total: 24, uf: 'RN' })
ok(rReal.ok && !rReal.alertas.some((a) => a.codigo === 'VOC_SEM_COEFICIENTE'), 'com coeficiente: calcula sem aviso')
ok(rSem.ok && rSem.alertas.some((a) => a.codigo === 'VOC_SEM_COEFICIENTE'), 'sem coeficiente: calcula com aviso (fator 1,15)')
// Voc real RN: 45,5 × [1 − 0,0026 × (18 − 25)] = 46,33 V → 1000/46,33 = 21; com 1,15: 52,33 V → 19.
ok(comCoef.coef_temp_voc !== null && semCoef.coef_temp_voc === null, 'coeficiente lido da ficha / ausente declarado')
const vocReal = 45.5 * (1 + (-0.0026) * (18 - 25))
ok(Math.floor(1000 / vocReal) > Math.floor(1000 / (45.5 * 1.15)), `limite de série real (${Math.floor(1000 / vocReal)}) > conservador (${Math.floor(1000 / (45.5 * 1.15))})`)

// 3 · EV Tab. 36 B1, 3 condutores
const ev = (I) => executarCalculosProjetoEV({ carregadores: [{ potencia_kw: 1, corrente_entrada_a: I, numero_fases: 3, tensao_entrada_v: 380, quantidade: 1 }], comprimento_cabo_m: 5, tensao_sistema: 380 })
// Corrente corrigida = Ib × 1,25 ÷ 0,87. Casos na borda dos valores corrigidos:
const c35 = ev(76.5)   // 109,9 A → 35 mm² (110 A); com o 109 antigo ia a 50 mm²
ok(c35.calculos_nbr?.bitola_cabo_mm2 === 35, `76,5 A (corrigida 109,9 A) → 35 mm² Iz 110 A (${c35.calculos_nbr?.bitola_cabo_mm2})`)
const c70 = ev(118.9)  // 170,8 A → 70 mm² (171 A); com o 170 antigo ia a 95 mm²
ok(c70.calculos_nbr?.bitola_cabo_mm2 === 70, `118,9 A (corrigida 170,8 A) → 70 mm² Iz 171 A (${c70.calculos_nbr?.bitola_cabo_mm2})`)
ok(c70.calculos_nbr?.disjuntor_a <= 171, `disjuntor ${c70.calculos_nbr?.disjuntor_a} A ≤ Iz 171 A`)

// 4 · ausência não é conformidade
const ck = gerarChecklistConformidadeNormas({ calculos_nbr: {} })
const chaveAt = Object.keys(ck.checklist.protecoes).find((k) => /Aterramento/.test(k))
ok(ck.checklist.protecoes[chaveAt] === false, 'aterramento sem medição: NÃO conforme')
ok(ck.checklist.calculos_dimensionamento['Queda de tensão verificada (máx 3%)'] === false, 'queda sem cálculo: NÃO verificada')
const ck2 = gerarChecklistConformidadeNormas({ calculos_nbr: { queda_tensao_pct: 1.2 }, resistencia_aterramento_ohms: 8 })
ok(ck2.checklist.protecoes[chaveAt] === true && ck2.checklist.calculos_dimensionamento['Queda de tensão verificada (máx 3%)'] === true, '8 Ω e 1,2 %: conformes')

console.log(falhas ? `\n${falhas} falha(s)` : '\nTodos os checks passaram')
process.exit(falhas ? 1 : 0)
