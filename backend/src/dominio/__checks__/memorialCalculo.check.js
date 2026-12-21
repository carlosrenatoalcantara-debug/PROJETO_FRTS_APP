/**
 * memorialCalculo.check.js — 2026-12-07
 *
 * O memorial de cálculo descreve o MESMO modelo que o unifilar desenha:
 *   1. string: Voc máx., disjuntor e cabo do memorial = os do unifilar;
 *   2. ampliação de micros: seção do sistema integrado, carga por fase
 *      separada em existente e novo, disjuntor geral = o do unifilar;
 *   3. impedimento do unifilar vira memorial "impedido", sem números;
 *   4. RT técnico (CFT) → documento TRT.
 *
 *   node backend/src/dominio/__checks__/memorialCalculo.check.js
 */
import { gerarUnifilarDoProjeto } from '../unifilar/index.js'
import { montarMemorialCalculo } from '../memorial/memorialCalculo.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const linhas = (mem) => mem.secoes.flatMap((s) => s.linhas)
const RT = { nome: 'Técnico Fictício', tipoRegistro: 'CFT', registro: '000', uf: 'RN' }

// ── 1 · String ──────────────────────────────────────────────────────────────
const FICHA = { voc: 45.3, vmpp: 37.9, isc: 18.26, coef_temp_voc: -0.25 }
const projString = {
  nome: 'P',
  equipamentos: { paineis: [{ equipamento_id: 'm1', marca: 'Z', modelo: 'M', potencia_w: 650, quantidade: 10, ...FICHA }],
    inversor: { equipamento_id: 'i1', marca: 'S', modelo: 'X', potencia_kw: 5, tipo: 'string', quantidade: 1, corrente_ac_saida: 22.8 } },
  arranjos: [{ tipo: 'principal' }],
  engenharia_eletrica: { arranjo: { mppts: [{ mppt: 1, strings_paralelo: 1, modulos_por_string: 10, total_modulos: 10 }] } },
  dimensionamento: { num_paineis: 10 },
  fatura_extracao: { tipo_ligacao: 'Monofásico', tensao_v: 220 },
  localizacao: { estado: 'RN', uf: 'RN' },
}
const INV = { _id: 'i1', tipo: 'inversor', especificacoes: { corrente_isc_max: 40, tensao_max_entrada: 600, tensao_mppt_min: 120, tensao_mppt_max: 550, corrente_ac_saida: 22.8 } }
const uS = gerarUnifilarDoProjeto(projString, { inversoresCatalogo: { i1: INV } })
ok(typeof uS.svg === 'string', 'fixture string desenha')
const mS = montarMemorialCalculo({ projeto: projString, unifilar: uS, rt: RT })
ok(mS.situacao !== 'impedido', `memorial string montado (${mS.situacao})`)
const voc = linhas(mS).find((l) => /Voc máximo/.test(l.rotulo))
ok(voc && voc.valor === uS.especificacoes.voc_max_v.toLocaleString('pt-BR', { maximumFractionDigits: 1 }),
  `Voc máx. do memorial = do unifilar (${voc?.valor} V)`)
const dj = linhas(mS).find((l) => l.rotulo === 'Disjuntor CA')
ok(dj && Number(dj.valor) === Number(uS.especificacoes.disjuntor_ac_a), `disjuntor CA = do unifilar (${dj?.valor} A)`)
ok(dj?.conforme === true, 'disjuntor ≥ corrente × 1,05')
const cabo = linhas(mS).find((l) => l.rotulo === 'Cabo CA')
ok(cabo && cabo.valor === String(uS.especificacoes.cabo_ac_mm2).replace('.', ','), `cabo CA = do unifilar (${cabo?.valor} mm²)`)
ok(mS.identificacao.responsavel_tecnico?.documento === 'TRT', 'RT técnico → TRT')
const vmpp = linhas(mS).find((l) => /Vmpp mínimo/.test(l.rotulo))
ok(vmpp?.conforme === true && /120–550/.test(vmpp.criterio), `Vmpp no calor ≥ mínimo da janela MPPT (${vmpp?.valor} V; ${vmpp?.criterio})`)
ok(linhas(mS).find((l) => /Voc máximo/.test(l.rotulo))?.conforme === true, 'Voc frio ≤ máx. de entrada (600 V)')
const uJ = gerarUnifilarDoProjeto(projString, { inversoresCatalogo: { i1: { ...INV, especificacoes: { ...INV.especificacoes, tensao_mppt_min: 400 } } } })
const mJ = montarMemorialCalculo({ projeto: projString, unifilar: uJ })
ok(mJ.situacao === 'nao_conforme' && mJ.conclusao.nao_conformes.some((r) => /Vmpp mínimo/.test(r)), 'Vmpp abaixo da janela → NÃO CONFORME')
const mSemJ = montarMemorialCalculo({ projeto: projString, unifilar: uS && gerarUnifilarDoProjeto(projString) })
ok(linhas(mSemJ).find((l) => /Vmpp mínimo/.test(l.rotulo))?.conforme === null, 'sem ficha da janela: não conferido, sem inventar')
ok(mS.premissas.some((p) => /mínima/.test(p.rotulo) && p.valor !== '—'), 'premissa de temperatura mínima preenchida')

// ── 1b · MPPT sem Isc na ficha: usa o do MPPT conhecido e avisa (2026-12-20) ──
const INV_H = { ...INV, especificacoes: { ...INV.especificacoes, n_mppts: 2, grupos_mppt: [
  { mppts: 1, strings_por_mppt: 2, corrente_max_mppt: 32, isc_max_mppt: 40 },
  { mppts: 1, strings_por_mppt: 1, corrente_max_mppt: 16, isc_max_mppt: null },
] } }
const projH = { ...projString, engenharia_eletrica: { arranjo: { mppts: [
  { mppt: 1, strings_paralelo: 1, modulos_por_string: 5, total_modulos: 5 },
  { mppt: 2, strings_paralelo: 1, modulos_por_string: 5, total_modulos: 5 }] } } }
const uH = gerarUnifilarDoProjeto(projH, { inversoresCatalogo: { i1: INV_H } })
ok(typeof uH.svg === 'string', 'MPPT 2 sem Isc máx.: unifilar emitido')
const avH = (uH.especificacoes?.avisos ?? []).filter((x) => x.codigo === 'LIMITE_MPPT_HERDADO')
ok(avH.length === 1 && /MPPT 2/.test(avH[0].mensagem) && /editar=i1/.test(avH[0].link_edicao), `com aviso e link: ${avH[0]?.mensagem}`)
const curtoH = linhas(montarMemorialCalculo({ projeto: projH, unifilar: uH })).filter((l) => /corrente de curto-circuito/.test(l.rotulo))
ok(curtoH.length === 2 && !curtoH[0].nota && /outro MPPT/.test(curtoH[1].nota ?? ''), 'memorial marca só o MPPT 2')
ok(!(uS.especificacoes.avisos ?? []).some((x) => x.codigo === 'LIMITE_MPPT_HERDADO'), 'ficha completa: sem aviso')

// ── 2 · Ampliação de micros (existente + novo, mesmo módulo) ─────────────────
const MOD = { _id: 'm1', tipo: 'modulo', especificacoes: { voc: 45.3, vmpp: 37.9, isc: 18.26, coef_temp_voc: -0.25, potencia_w: 620 } }
const MICRO = { _id: 'u1', tipo: 'inversor', especificacoes: { corrente_ac_saida: 10.23, fases: 1, tensao_max_entrada: 60, tensao_mppt_min: 16, tensao_mppt_max: 60, corrente_max_por_mppt: 20 } }
const arranjoMicro = (id, tipo, qtd, ramais) => ({
  id, tipo, rotulo: tipo === 'existente' ? 'Sistema existente' : 'Ampliação',
  ...(tipo === 'existente' ? { somente_leitura: true } : {}),
  paineis: [{ equipamento_id: 'm1', marca: 'Z', modelo: 'RM-620', potencia_w: 620, quantidade: qtd * 4 }],
  inversores: [{ equipamento_id: 'u1', marca: 'NEP', modelo: 'BDM-2250', potencia_kw: 2.25, quantidade: qtd, tipo: 'micro' }],
  configuracao_eletrica: { micros: [{ equipamento_id: 'u1', marca: 'NEP', modelo: 'BDM-2250', quantidade: qtd,
    entradas_por_micro: 4, modulos_por_entrada: 1, distribuicao: Array(qtd).fill(4), arranjos: ramais }] },
})
const projAmpl = {
  nome: 'A', tipo_projeto: 'ampliacao',
  equipamentos: { paineis: [{ equipamento_id: 'm1', marca: 'Z', modelo: 'RM-620', potencia_w: 620, quantidade: 8 }],
    inversor: { equipamento_id: 'u1', marca: 'NEP', modelo: 'BDM-2250', potencia_kw: 2.25, quantidade: 2, tipo: 'micro' } },
  arranjos: [
    arranjoMicro('ex', 'existente', 4, [{ micros: [0, 1], fase: 'L1' }, { micros: [2, 3], fase: 'L2' }]),
    arranjoMicro('nv', 'ampliacao', 2, [{ micros: [0, 1], fase: 'L3' }]),
  ],
  fatura_extracao: { tipo_ligacao: 'Trifásico', tensao_v: 380 },
  localizacao: { estado: 'RN', uf: 'RN' },
}
const uA = gerarUnifilarDoProjeto(projAmpl, { moduloCatalogo: MOD, modulosCatalogo: { m1: MOD }, inversoresCatalogo: { u1: MICRO } })
ok(typeof uA.svg === 'string' && uA.modelo_integrado, `ampliação desenha com integrado (${uA.impedimento?.codigo ?? 'ok'})`)
const mA = montarMemorialCalculo({ projeto: projAmpl, unifilar: uA, rt: null })
ok(mA.secoes.some((s) => s.id === 'integrado-ca'), 'seção CA do sistema integrado')
ok(!mA.secoes.some((s) => s.id === 'ex-ca' || s.id === 'nv-ca'), 'sem CA por arranjo quando há integrado')
const geral = mA.secoes.find((s) => s.id === 'integrado-ca')?.linhas.find((l) => /Circuito geral/.test(l.rotulo))
ok(geral && geral.valor.includes(`disjuntor ${uA.especificacoes.disjuntor_ac_a} A`), `disjuntor geral = do unifilar (${geral?.valor})`)
const fases = mA.ampliacao?.por_fase ?? []
ok(fases.length === 3, `carga por fase em 3 fases (${fases.map((f) => f.fase).join(',')})`)
ok(fases.find((f) => f.fase === 'L3')?.novo_a > 0 && fases.find((f) => f.fase === 'L3')?.existente_a === 0, 'L3 só com o novo')
ok(fases.find((f) => f.fase === 'L1')?.existente_a > 0 && fases.find((f) => f.fase === 'L1')?.novo_a === 0, 'L1 só com o existente')
const vEnt = linhas(mA).find((l) => /Voc da entrada/.test(l.rotulo))
ok(vEnt?.conforme === true, `Voc da entrada ≤ máx. do micro (${vEnt?.valor} V)`)
ok(linhas(mA).find((l) => /Vmpp da entrada/.test(l.rotulo))?.conforme === true, 'micro: Vmpp da entrada ≥ mínimo MPPT do micro')
ok(mA.identificacao.responsavel_tecnico === null, 'sem RT: não inventa responsável')
ok(mA.secoes.find((s) => s.id === 'ex-cc')?.subtitulo?.startsWith('Existente'), 'arranjo existente rotulado')

// ── 3 · Impedimento ─────────────────────────────────────────────────────────
const projSemFicha = { ...projString, equipamentos: { ...projString.equipamentos, inversor: { ...projString.equipamentos.inversor, corrente_ac_saida: undefined } } }
const uI = gerarUnifilarDoProjeto(projSemFicha)
const mI = montarMemorialCalculo({ projeto: projSemFicha, unifilar: uI })
ok(mI.situacao === 'impedido' && mI.secoes.length === 0 && mI.impedimento?.codigo === uI.impedimento?.codigo,
  `unifilar recusado → memorial impedido (${mI.impedimento?.codigo})`)

console.log(falhas === 0 ? '\nOK — memorial descreve o mesmo modelo do unifilar.' : `\n${falhas} falha(s).`)
process.exit(falhas === 0 ? 0 : 1)
