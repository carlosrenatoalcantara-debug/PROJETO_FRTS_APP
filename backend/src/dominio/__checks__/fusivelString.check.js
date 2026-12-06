/**
 * fusivelString.check.js — auditoria 2026-12-06
 *
 * Sobrecorrente CC por string (NBR 16690): até 2 strings em paralelo, sem
 * fusível; 3 ou mais, fusível gPV com 1,5·Isc ≤ In ≤ 2,4·Isc e ≤ fusível série
 * máximo do módulo — dispensado se a reversa (n−1)·1,25·Isc cabe nele. O
 * "disjuntor CC" antigo vinha da coluna CA da tabela de cabos e sai do modelo.
 *
 *   node backend/src/dominio/__checks__/fusivelString.check.js
 */
import { fusivelDeString, montarModeloEletrico } from '@fortesolar/fv-shared/engenharia/normativa'
import { gerarUnifilarSVG } from '@fortesolar/fv-shared/engenharia/unifilar-svg'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

ok(fusivelDeString({ isc: 14, stringsParalelo: 1 }).exigido === false, '1 string: sem fusível')
ok(fusivelDeString({ isc: 14, stringsParalelo: 2 }).exigido === false, '2 strings: sem fusível')
const f3 = fusivelDeString({ isc: 14, stringsParalelo: 3 })
ok(f3.exigido === true && f3.corrente_a === 25 && f3.faixa_a.min === 21 && f3.faixa_a.max === 33.6,
  `3 strings Isc 14 A: gPV ${f3.corrente_a} A (21–33,6 A)`)
const f3m = fusivelDeString({ isc: 14, stringsParalelo: 3, fusivelSerieMax: 25 })
ok(f3m.exigido === true && f3m.corrente_a === 25, 'fusível série máx. 25 A limita o teto (reversa 35 A > 25 A)')
const disp = fusivelDeString({ isc: 10, stringsParalelo: 3, fusivelSerieMax: 30 })
ok(disp.exigido === false && disp.corrente_reversa_a === 25, 'reversa 25 A ≤ 30 A do módulo: dispensa')
const sem = fusivelDeString({ isc: 18, stringsParalelo: 4, fusivelSerieMax: 25 })
ok(sem.exigido === true && sem.corrente_a === null, 'Isc 18 A com série máx. 25 A: nenhum padrão entre 27 e 25 A → rever')
ok(fusivelDeString({ isc: null, stringsParalelo: 3 }).exigido === null, 'sem Isc: não avalia (null)')

const base = { inversor: { potenciaKW: 10, nMppts: 2 }, dadosConsumo: { tipoLigacao: 'trifasico' }, uf: 'RN',
  painel: { voc: 50, vmpp: 42, isc: 16.5, potenciaW: 600, coef_temp_voc: -0.0027 } }
const m1 = montarModeloEletrico({ ...base, arranjoMPPTs: [{ numStrings: 1, modulosPorString: 10 }] })
ok(!('djDCamp' in m1.protecoes) && m1.cabos.dc.disj === undefined, 'sem disjuntor CC da coluna CA no modelo')
ok(m1.protecoes.fusivelString === null, 'Isc 16,5 A, 1 string: nenhum fusível exigido')
const m3 = montarModeloEletrico({ ...base, arranjoMPPTs: [{ numStrings: 3, modulosPorString: 10 }, { numStrings: 1, modulosPorString: 10 }] })
ok(m3.protecoes.fusivelString?.strings === 3 && m3.protecoes.fusivelString.corrente_a === 25,
  `3 strings no MPPT 1: fusível ${m3.protecoes.fusivelString?.corrente_a} A`)

const entrada = { nome: 'P', painel: { marca: 'M', modelo: 'X', potenciaW: 600, voc: 50, vmpp: 42, isc: 14, coef_temp_voc: -0.0027 },
  inversor: { marca: 'I', modelo: 'Y', potenciaKW: 10, tipo: 'string', nMppts: 1 },
  arranjoMPPTs: [{ numStrings: 3, modulosPorString: 10 }], tipo_ligacao: 'trifasico', tensao: '380', uf: 'RN' }
const svgBox = gerarUnifilarSVG({ ...entrada, protecaoCC: 'string_box' }, [])
ok(svgBox.includes('Fus. gPV 25A/str') && svgBox.includes('Fusível gPV 25A por string'), 'string box desenha o fusível')
const svgInt = gerarUnifilarSVG({ ...entrada, protecaoCC: 'integrada' }, [])
ok(svgInt.includes('3 strings/MPPT: proteção de string do inversor (confira ficha)') && !svgInt.includes('STR. BOX'),
  'integrada (padrão) com 3 strings: sem string box, só a nota de conferir a proteção interna')
const svgLeg = gerarUnifilarSVG(entrada, [])
ok(!svgLeg.includes('Fus') && !svgLeg.includes('fusível'), 'desenho legado (sem opção) inalterado')

console.log(falhas === 0 ? '\nOK — fusível de string pela NBR 16690.' : `\n${falhas} falha(s).`)
process.exit(falhas === 0 ? 0 : 1)
