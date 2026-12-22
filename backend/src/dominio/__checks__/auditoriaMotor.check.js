/**
 * auditoriaMotor.check.js — auditoria 2026-12-20
 *
 * 1. Rede CA: inversor × 60 Hz e tensão da ligação (COSERN 220/380 V).
 * 2. Portão Isc por MPPT no unifilar (limite excedido; limite ausente = recusa).
 * 3. Cabo solar CC: micro sem fator duplo (4 mm²); Inp + 1,5·Isc·(n−1), Inp = 0 (Tabela 5)
 *    sem fusível de string (IEC 62548 Tab. 4).
 * 4. Normalizador da IA: "50/60 Hz" vira 60.
 *
 *   node backend/src/dominio/__checks__/auditoriaMotor.check.js
 */
import { avaliarRedeCA, avaliarFrequencia, foraDoSistemaDaRede, STATUS_REDE } from '@fortesolar/fv-shared/engenharia/rede-ca'
import { montarModeloEletrico } from '@fortesolar/fv-shared/engenharia/normativa'
import { montarModeloMicro } from '@fortesolar/fv-shared/engenharia/microinversores'
import { lacunasDoEquipamento } from '@fortesolar/fv-shared/equipamentos/comparacao-ficha'
import {
  avaliarIscContraInversor, avaliarRedeDoInversor, avisosLimiteHerdado, limiteCurtoDoMppt, MOTIVOS_UNIFILAR,
} from '../unifilar/integridade.js'
import { frequenciaParaRede, separarFaixasDaRede, mapearEspecificacoes } from '../../ai/normalizarMulti.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const secao = (t) => console.log(`\n── ${t}`)
const { OK, ATENCAO, INCOMPATIVEL, NAO_AVALIADO } = STATUS_REDE

// ─── 1. Rede CA ─────────────────────────────────────────────────────────────
secao('1 · Rede CA')
ok(avaliarFrequencia({ frequencia_hz: 60 }).status === OK, '60 Hz → ok')
ok(avaliarFrequencia({ frequencia_hz: '50/60' }).status === OK, '50/60 → ok')
ok(avaliarFrequencia({ frequencia_hz: 50, faixa_frequencia_hz: '45~55 / 55~65' }).status === OK, '50 com faixa que cobre 60 → ok')
ok(avaliarFrequencia({ frequencia_hz: 50, faixa_frequencia_hz: '45-55' }).status === INCOMPATIVEL, 'faixa 45–55 exclui 60 → incompatível')
ok(avaliarFrequencia({ frequencia_hz: 50 }).status === ATENCAO, 'só 50, sem faixa → atenção')
ok(avaliarFrequencia({}).status === NAO_AVALIADO, 'nada declarado → não avaliado')
ok(avaliarRedeCA({ frequencia_hz: 60, tensao_ac: '380', fases: 3 }, { tensaoRede: 380 }).status === OK, 'trifásico 380 em rede 380 → ok')
ok(avaliarRedeCA({ frequencia_hz: 60, tensao_ac: '220', fases: 3 }, { tensaoRede: 380 }).status === INCOMPATIVEL, 'trifásico 220 em rede 380 → incompatível')
ok(avaliarRedeCA({ frequencia_hz: 60, tensao_ac: '220', fases: 1 }, { tensaoRede: 380 }).status === OK, 'monofásico 220 (F-N) em rede 380 → ok')
ok(avaliarRedeCA({ frequencia_hz: 60, tensao_ac: '230', fases: 1 }, { tensaoRede: 220 }).status === OK, '230 V ±6 % de 220 → ok')
ok(avaliarRedeCA({ frequencia_hz: 60, tensao_ac: '127', fases: 1 }, { tensaoRede: 380 }).status === INCOMPATIVEL, 'monofásico 127 em rede 220/380 → incompatível')
ok(foraDoSistemaDaRede({ tensao_ac: '220', fases: 3 }, '220/380') !== null, 'região 220/380: some o tri 220')
ok(foraDoSistemaDaRede({ tensao_ac: '127', fases: 1 }, '220/380') !== null, 'região 220/380: some o mono 127')
ok(foraDoSistemaDaRede({ tensao_ac: '220/380', fases: 3 }, '220/380') === null, 'tri 220/380: fica')
ok(foraDoSistemaDaRede({ tensao_ac: '230', fases: 3, faixa_tensao_rede: '310-480' }, '220/380') === null, 'tri com faixa que cobre 380: fica')
ok(foraDoSistemaDaRede({ tensao_ac: '400', fases: 3 }, '220/380') === null, 'tri 400 (±6 %): fica')
ok(foraDoSistemaDaRede({ tensao_ac: '220', fases: 1 }, '220/380') === null, 'mono 220: fica')
ok(foraDoSistemaDaRede({ fases: 3 }, '220/380') === null && foraDoSistemaDaRede({ tensao_ac: '220', fases: 3 }, null) === null, 'sem tensão ou sem região: não esconde')
ok(foraDoSistemaDaRede({ tensao_ac: '380', fases: 3 }, '127/220') !== null, 'região 127/220: some o tri 380')

const rInc = avaliarRedeDoInversor({ especificacoes: { frequencia_hz: 50, faixa_frequencia_hz: '45-55', tensao_ac: '380', fases: 3 }, tensaoRede: 380, inversor: 'X' })
ok(rInc.impedimento?.codigo === MOTIVOS_UNIFILAR.REDE_CA_INCOMPATIVEL, 'portão: ficha só 50 Hz (faixa) bloqueia o unifilar')
const rAt = avaliarRedeDoInversor({ especificacoes: { frequencia_hz: 50, tensao_ac: '380', fases: 3 }, tensaoRede: 380 })
ok(rAt.impedimento === null && rAt.avaliacao.status === ATENCAO, 'portão: só "50" sem faixa → atenção, não bloqueia')
ok(avaliarRedeDoInversor({ especificacoes: null, tensaoRede: 380 }).avaliacao === null, 'sem ficha → nada')

// ─── 2. Portão Isc ──────────────────────────────────────────────────────────
secao('2 · Isc por MPPT')
const lim = { equipamento_id: 'abc', isc_max: 20, isc_lista: [20], por_mppt: [] }
ok(avaliarIscContraInversor({ mppts: [{ numStrings: 1 }, { numStrings: 1 }], isc: 18.5, limites: lim }) === null, '18,5 A × 1 ≤ 20 A → passa')
const exc = avaliarIscContraInversor({ mppts: [{ numStrings: 2 }], isc: 18.5, limites: lim, inversor: 'K' })
ok(exc?.codigo === MOTIVOS_UNIFILAR.ISC_ACIMA_DO_LIMITE && exc.detalhe.isc_arranjo_a === 37, '18,5 × 2 = 37 A > 20 A → recusa')
ok(exc?.detalhe.link_edicao === '/equipamentos/inversores?editar=abc', 'recusa traz link de edição')
const semLim = avaliarIscContraInversor({ mppts: [{ numStrings: 1 }], isc: 14, limites: { isc_max: null } })
ok(semLim?.codigo === MOTIVOS_UNIFILAR.ISC_MAX_NAO_DECLARADO, 'sem corrente_isc_max → recusa pedindo o dado (decisão RT)')
const grupos = { isc_max: 20, isc_lista: [32, 20], por_mppt: [{ isc_max: 40 }, {}] }
ok(limiteCurtoDoMppt(grupos, 0) === 40 && limiteCurtoDoMppt(grupos, 1) === 20, 'grupo > lista > inversor')
ok(avaliarIscContraInversor({ mppts: [{ numStrings: 2 }, { numStrings: 1 }], isc: 18, limites: grupos }) === null, 'MPPT de 40 A aceita 2 × 18 A')
// MPPT em aberto: vale o do MPPT conhecido, com aviso (decisão do responsável, 2026-12-20)
const herd = { equipamento_id: 'abc', isc_max: 32, isc_lista: [32], por_mppt: [{ isc_max: 32 }, { isc_max: 32, isc_herdada: true }] }
const mp11 = [{ numStrings: 1 }, { numStrings: 1 }]
ok(avaliarIscContraInversor({ mppts: mp11, isc: 14, limites: herd }) === null, 'MPPT 2 em aberto: usa os 32 A do MPPT 1 e emite')
const avH = avisosLimiteHerdado({ mppts: mp11, limites: herd, inversor: 'X' })
ok(avH.length === 1 && avH[0].mppts.join() === '2' && /32 A/.test(avH[0].mensagem), 'e avisa o MPPT 2')
ok(avisosLimiteHerdado({ mppts: [{ numStrings: 1 }], limites: herd }).length === 0, 'MPPT em aberto sem string: sem aviso')
ok(/outro MPPT/.test(avaliarIscContraInversor({ mppts: [{ numStrings: 1 }, { numStrings: 3 }], isc: 14, limites: herd })?.motivo ?? ''), 'acima do valor usado: recusa dizendo de onde veio')
ok(avaliarIscContraInversor({ mppts: [{ numStrings: 1 }], isc: 0, limites: lim }) === null, 'Isc 0 → não avalia (sem divisão/NaN)')
ok(avaliarIscContraInversor({ mppts: [], isc: 14, limites: lim }) === null, 'sem MPPT → não avalia')
ok(avaliarIscContraInversor({ mppts: [{ numStrings: 1 }], isc: 14, limites: null }) === null, 'inversor fora do catálogo → não avaliado (como Voc)')
ok(lacunasDoEquipamento('inversor', { potencia_kw: 8, corrente_ac_saida: 12 }).complementares.includes('corrente_isc_max'),
  'Safira passa a buscar corrente_isc_max do inversor string')

// ─── 3. Cabos CC ────────────────────────────────────────────────────────────
secao('3 · Cabo solar CC')
const base = { inversor: { potenciaKW: 10, nMppts: 1 }, dadosConsumo: { tipoLigacao: 'trifasico' }, uf: 'RN',
  painel: { voc: 50, vmpp: 42, isc: 14, potenciaW: 600, coef_temp_voc: -0.0027 } }
const m1 = montarModeloEletrico({ ...base, arranjoMPPTs: [{ numStrings: 1, modulosPorString: 10 }] })
ok(m1.mppts[0].ibCabo === 21, `1 string: 1,5 × 14 = ${m1.mppts[0].ibCabo} A (NBR 16690, Tabela 5)`)
ok(Number(m1.cabos.dc.secao) === 4, `1 string Isc 14 A: cabo ${m1.cabos.dc.secao} mm²`)
// 3 strings, fusível dispensado pelo série máx. alto → reversa (n−1)·1,25·Isc
const m3 = montarModeloEletrico({ ...base, painel: { ...base.painel, fusivel_serie_max: 40 },
  arranjoMPPTs: [{ numStrings: 3, modulosPorString: 10 }] })
const f3 = m3.mppts[0].fusivel
ok(f3?.exigido === false, `3 strings Isc 14, série máx. 40 A: fusível dispensado (reversa ${f3?.corrente_reversa_a} A)`)
ok(m3.mppts[0].ibCabo === 42, `sem fusível: 1,5 × 14 × 2 = ${m3.mppts[0].ibCabo} A`)
ok(m3.cabos.dc.iz_corrigida >= 42, `cabo ${m3.cabos.dc.secao} mm²: Iz corrigida ${m3.cabos.dc.iz_corrigida} A ≥ 42 A`)
const m4 = montarModeloEletrico({ ...base, painel: { ...base.painel, isc: 18.5, fusivel_serie_max: 60 }, arranjoMPPTs: [{ numStrings: 3, modulosPorString: 10 }] })
ok(Math.abs(m4.mppts[0].ibCabo - 55.5) < 0.02 && m4.cabos.dc.iz_corrigida >= 55.5, `Isc 18,5 × 3 sem fusível: 55,5 A → ${m4.cabos.dc.secao} mm² (Iz ${m4.cabos.dc.iz_corrigida} A)`)
ok(Number.isFinite(Number(m3.cabos.dc.secao)), 'seção numérica')

const micro = montarModeloMicro({
  painel: { potenciaW: 550, voc: 45.5, vmpp: 38.1, isc: 18.35, coef_temp_voc: -0.0025, temp_noct: 44 },
  micros: [{ marca: 'H', modelo: 'M', quantidade: 2, entradas_por_micro: 4, modulos_por_entrada: 1, distribuicao: [4, 4], potencia_kw: 2 }],
  dadosConsumo: { tipoLigacao: 'monofasico', tensao: '220' }, uf: 'RN',
})
ok(Number(micro.cabos.dc.secao) === 4, `micro Isc 18,35 A: cabo módulo→micro ${micro.cabos.dc.secao} mm² (antes 6, fator duplo)`)
ok(micro.cabos.dc.iz_corrigida >= micro.cabos.dc.ib_a, `Iz ${micro.cabos.dc.iz_corrigida} ≥ Ib ${micro.cabos.dc.ib_a}`)

// ─── 4. Normalizador ────────────────────────────────────────────────────────
secao('4 · Frequência da ficha')
ok(frequenciaParaRede('50/60') === 60, '"50/60" → 60')
ok(frequenciaParaRede(50, '45~55 / 55~65') === 60, '50 com faixa 55–65 → 60')
ok(frequenciaParaRede(50) === 50, 'só 50 → mantém 50 (alerta no projeto)')
ok(frequenciaParaRede(60) === 60, '60 → 60')
ok(frequenciaParaRede(null) === null, 'null → null')
const kx = mapearEspecificacoes({ frequencia_hz: 50, faixa_tensao_rede: '45~55Hz/55~65Hz' })
ok(kx.faixa_tensao_rede === undefined && kx.faixa_frequencia_hz === '45~55Hz/55~65Hz' && kx.frequencia_hz === 60, 'Kehua: faixa em Hz no campo de tensão vai para frequência, e 60 Hz')
const sx = mapearEspecificacoes({ frequencia_hz: 50, faixa_tensao_rede: '50 ± 5 Hz / 60 ± 5 Hz' })
ok(sx.faixa_tensao_rede === undefined && sx.faixa_frequencia_hz === '50 ± 5 Hz / 60 ± 5 Hz', 'SolaX: "50 ± 5 Hz / 60 ± 5 Hz" sai da tensão')
ok(separarFaixasDaRede('176-242', null).faixaTensao === '176-242', 'faixa de tensão real fica')
ok(separarFaixasDaRede('55~65', '45~55/55~65 Hz').faixaFrequencia === '45~55/55~65 Hz', 'faixa de frequência já lida não é trocada')
ok(separarFaixasDaRede(null, null).faixaTensao === null, 'vazio fica vazio')

console.log(falhas === 0 ? '\nOK — auditoria do motor.' : `\n${falhas} falha(s).`)
process.exit(falhas === 0 ? 0 : 1)
