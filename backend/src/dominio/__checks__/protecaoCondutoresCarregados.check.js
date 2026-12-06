/**
 * protecaoCondutoresCarregados.check.js — auditoria 2026-12-06
 *
 * Ib × 1,05 ≤ In ≤ Iz, com Iz da coluna certa da NBR 5410 (Tab. 36, B1):
 * 2 condutores carregados no fase-neutro/fase-fase, 3 no trifásico e no
 * circuito com duas ou três fases + neutro (Tab. 46). O trifásico usava a
 * coluna de 2 condutores: 15 kW tri saía com 32 A em 4 mm² (Iz 28 A).
 *
 *   node backend/src/dominio/__checks__/protecaoCondutoresCarregados.check.js
 */
import { montarModeloEletrico } from '@fortesolar/fv-shared/engenharia/normativa'
import { protecaoCoordenada, circuitoDaJuncao } from '@fortesolar/fv-shared/engenharia/corrente-micro'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

// NBR 5410 Tab. 36, cobre/PVC, método B1, 30 °C.
const IZ = {
  2: { 1.5: 17.5, 2.5: 24, 4: 32, 6: 41, 10: 57, 16: 76, 25: 101, 35: 125, 50: 151, 70: 192, 95: 232, 120: 269 },
  3: { 1.5: 15.5, 2.5: 21, 4: 28, 6: 36, 10: 50, 16: 68, 25: 89, 35: 110, 50: 134, 70: 171, 95: 207, 120: 239 },
}

const painel = { voc: 50, vmpp: 42, isc: 14, potenciaW: 600, coef_temp_voc: -0.0027 }
for (const [kw, tipo] of [[3, 'monofasico'], [5, 'monofasico'], [8, 'monofasico'], [10, 'monofasico'],
  [5, 'trifasico'], [12, 'trifasico'], [15, 'trifasico'], [20, 'trifasico'], [30, 'trifasico'],
  [50, 'trifasico'], [75, 'trifasico']]) {
  const m = montarModeloEletrico({ inversor: { potenciaKW: kw, nMppts: 2 },
    arranjoMPPTs: [{ numStrings: 1, modulosPorString: 10 }],
    dadosConsumo: { tipoLigacao: tipo, tensao: 220 }, uf: 'RN', painel })
  const n = m.sistema.fasesAC === 3 ? 3 : 2
  const In = Number(m.cabos.ac.disj)
  const Iz = IZ[n][Number(m.cabos.ac.secao)]
  ok(In >= m.iac * 1.05 && In <= Iz,
    `${kw} kW ${tipo}: Ib ${m.iac} A → ${In} A em ${m.cabos.ac.secao} mm² (Iz ${Iz} A, ${n} condutores)`)
}

ok(protecaoCoordenada(30, { condutores: 3 }).cabo_mm2 === 6, '32 A trifásico pede 6 mm² (4 mm² = 28 A)')
ok(protecaoCoordenada(30).cabo_mm2 === 4, '32 A fase-neutro segue em 4 mm²')
const tri = circuitoDaJuncao([{ fase: 'L1', corrente_a: 30 }, { fase: 'L2', corrente_a: 30 }, { fase: 'L3', corrente_a: 30 }])
ok(tri.disjuntor_a === 32 && tri.cabo_mm2 === 6, 'junção de micros em 3 fases usa 3 condutores carregados')
const mono = circuitoDaJuncao([{ fase: 'L1', corrente_a: 15 }, { fase: 'L1', corrente_a: 15 }])
ok(mono.disjuntor_a === 32 && mono.cabo_mm2 === 4, 'junção numa fase só usa 2 condutores carregados')

console.log(falhas === 0 ? '\nOK — proteção e cabo coordenados pela coluna certa.' : `\n${falhas} falha(s).`)
process.exit(falhas === 0 ? 0 : 1)
