/**
 * listaMaterialFV.check.js — 2026-12-07
 *
 * A lista de material elétrico sai do MESMO modelo do unifilar:
 *   1. string: cabo solar, fusíveis (2 × strings), disjuntor CA e cabo CA
 *      iguais aos do unifilar; metragem sempre "informar" (null);
 *   2. ampliação de micros: o arranjo existente não entra; entram os ramais
 *      novos e o geral do sistema integrado;
 *   3. unifilar impedido → lista vazia com o mesmo impedimento;
 *   4. matcher: identidade independe da unidade digitada e de "6" × "6,0".
 *
 *   node backend/src/dominio/__checks__/listaMaterialFV.check.js
 */
import { gerarUnifilarDoProjeto } from '../unifilar/index.js'
import { montarListaMaterialFV, ISOLAMENTO, PADRAO_OBRA } from '../materiais/listaMaterialFV.js'
import { assinaturaIdentidade } from '../../services/materialMatcherService.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const spec = (it, k) => it.especificacoes.find((e) => e.chave === k)?.valor

// ── 1 · String ──────────────────────────────────────────────────────────────
const FICHA = { voc: 45.3, vmpp: 37.9, isc: 18.26, coef_temp_voc: -0.25 }
const projString = {
  nome: 'P',
  equipamentos: { paineis: [{ equipamento_id: 'm1', marca: 'Z', modelo: 'M', potencia_w: 650, quantidade: 20, ...FICHA }],
    inversor: { equipamento_id: 'i1', marca: 'S', modelo: 'X', potencia_kw: 10, tipo: 'string', quantidade: 1, corrente_ac_saida: 45.5 } },
  arranjos: [{ tipo: 'principal' }],
  engenharia_eletrica: { arranjo: { mppts: [
    { mppt: 1, strings_paralelo: 2, modulos_por_string: 5, total_modulos: 10 },
    { mppt: 2, strings_paralelo: 2, modulos_por_string: 5, total_modulos: 10 },
  ] } },
  dimensionamento: { num_paineis: 20 },
  fatura_extracao: { tipo_ligacao: 'Monofásico', tensao_v: 220 },
  localizacao: { estado: 'RN', uf: 'RN' },
}
const INV = { _id: 'i1', tipo: 'inversor', especificacoes: { corrente_isc_max: 40, tensao_max_entrada: 600, tensao_mppt_min: 120, tensao_mppt_max: 550, corrente_ac_saida: 45.5 } }
const uS = gerarUnifilarDoProjeto(projString, { inversoresCatalogo: { i1: INV } })
ok(!uS.impedimento, `fixture string desenha (${uS.impedimento?.codigo ?? 'ok'})`)
const lS = montarListaMaterialFV({ projeto: projString, unifilar: uS })
ok(lS.impedimento === null && lS.itens.length > 0, `lista string montada (${lS.itens.length} itens)`)
const solar = lS.itens.find((i) => i.categoria === 'cabos' && spec(i, 'tensao_isolamento_v') === ISOLAMENTO.SOLAR)
ok(solar && Number(spec(solar, 'bitola_mm2')) === Number(uS.especificacoes.cabo_dc_mm2), `cabo solar = do unifilar (${spec(solar ?? { especificacoes: [] }, 'bitola_mm2')} mm²)`)
if (process.env.MOSTRAR_LISTA) for (const i of lS.itens) console.log('   S', i.grupo, '|', i.descricao, '|', i.quantidade, i.unidade, '|', i.nota ?? '')
// ── Padrão de obra (2026-12-08) ──
const q = (l, re) => l.itens.find((i) => re.test(i.descricao))?.quantidade
const nStr = (uS.modelo?.mppts ?? []).reduce((s, m) => s + m.numStrings, 0)
ok(solar.kit === true && /Vem no kit/.test(solar.nota) && lS.itens.filter((i) => i.kit).length === 1, 'cabo CC marcado "vem no kit"; o resto se compra')
ok(solar.quantidade === 2 * 20 * PADRAO_OBRA.metros_cc_por_modulo && PADRAO_OBRA.metros_cc_por_modulo === 2, `cabo solar: 2 m × 20 módulos × 2 cores (${nStr} strings) = ${solar.quantidade} m`)
ok(q(lS, /^Cabo .*450\/750$/) === 2 * 25 && q(lS, /verde\/amarelo/) === 25, 'mono: CA 2 × 25 m (fase + neutro), terra 25 m')
ok(lS.itens.filter((i) => /^Eletroduto/.test(i.descricao)).reduce((s, i) => s + i.quantidade, 0) === 4 + 9 && q(lS, /^Curva/) === 5, 'eletroduto: CC 5 módulos × 2 m = 10 m → 4 barras; CA 25 m → 9; curva 1 a cada 3')
ok(q(lS, /^Abraçadeira/) === 39 && q(lS, /^Parafuso/) === 39 && q(lS, /^Bucha/) === 39, 'fixação: 3 de cada por eletroduto')
ok(lS.itens.some((i) => /^Eletroduto PVC rígido 3\/4"/.test(i.descricao)) && lS.itens.some((i) => /^Eletroduto PVC rígido 1"/.test(i.descricao)), 'diâmetro por percurso: CC 4 mm² → 3/4"; CA 10 mm² → 1"')
ok(q(lS, /^DPS CA/) === 1 && lS.itens.some((i) => i.descricao === 'Quadro de sobrepor 4 posições'), 'mono: 1 DPS CA; quadro de 4 posições (1 disjuntor + 1 DPS)')
ok(q(lS, /^Barra de aterramento/) === 1, 'barra de aterramento com conectores')
const djCA = lS.itens.find((i) => /^Disjuntor/.test(i.descricao))
ok(djCA && djCA.descricao.includes(`${uS.especificacoes.disjuntor_ac_a} A`) && djCA.quantidade === 1, `disjuntor CA = do unifilar (${djCA?.descricao})`)
const fus = lS.itens.filter((i) => /^Fusível gPV/.test(i.descricao))
const mpptsComFus = (uS.modelo?.mppts ?? []).filter((m) => m.fusivel?.exigido)
const esperado = mpptsComFus.reduce((s, m) => s + 2 * m.numStrings, 0)
ok(fus.reduce((s, f) => s + (f.quantidade ?? 0), 0) === esperado, `fusíveis = 2 × strings dos MPPTs que exigem (${esperado})`)
ok(!lS.itens.some((i) => i.descricao === 'String box'), 'proteção CC integrada: sem string box')
const proj3 = { ...projString, equipamentos: { ...projString.equipamentos, paineis: [{ ...projString.equipamentos.paineis[0], quantidade: 25 }] },
  engenharia_eletrica: { arranjo: { mppts: [{ mppt: 1, strings_paralelo: 3, modulos_por_string: 5, total_modulos: 15 },
    { mppt: 2, strings_paralelo: 2, modulos_por_string: 5, total_modulos: 10 }] } }, dimensionamento: { num_paineis: 25 } }
// Auditoria 2026-12-20: 3 × 18,26 A = 54,8 A passa do Isc máx. 40 A → o unifilar recusa.
ok(gerarUnifilarDoProjeto(proj3, { inversoresCatalogo: { i1: INV } }).impedimento?.codigo === 'ISC_ACIMA_DO_LIMITE',
  '3 strings de 18,26 A num MPPT de 40 A: unifilar recusa (Isc máx.)')
const INV60 = { ...INV, especificacoes: { ...INV.especificacoes, corrente_isc_max: 60 } }
const u3 = gerarUnifilarDoProjeto(proj3, { inversoresCatalogo: { i1: INV60 } })
const f3 = montarListaMaterialFV({ projeto: proj3, unifilar: u3 }).itens.filter((i) => /^Fusível gPV/.test(i.descricao))
const esp3 = (u3.modelo?.mppts ?? []).filter((m) => m.fusivel?.exigido).reduce((s, m) => s + 2 * m.numStrings, 0)
ok(esp3 > 0 && f3.reduce((s, f) => s + (f.quantidade ?? 0), 0) === esp3, `3 strings no MPPT: fusíveis = ${esp3} (${f3.map((f) => f.descricao).join(', ')})`)

// ── 2 · Ampliação de micros ─────────────────────────────────────────────────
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
ok(uA.modelo_integrado, 'ampliação desenha com integrado')
const lA = montarListaMaterialFV({ projeto: projAmpl, unifilar: uA })
if (process.env.MOSTRAR_LISTA) for (const i of lA.itens) console.log('   A', i.grupo, '|', i.descricao, '|', i.quantidade, i.unidade, '|', i.nota ?? '')
const origens = lA.itens.flatMap((i) => i.origens)
ok(!origens.some((o) => /existente/i.test(o)), 'arranjo existente não entra na lista')
ok(origens.some((o) => /ramal L3/.test(o)), 'ramal novo (L3) entra')
const geral = lA.itens.find((i) => i.origens.some((o) => /Sistema completo · geral/.test(o)) && /^Disjuntor 3P/.test(i.descricao))
const gInt = uA.modelo_integrado.circuito_geral
ok(geral && geral.descricao === `Disjuntor 3P ${gInt.disjuntor_a} A`, `geral do integrado (${geral?.descricao})`)
ok(!lA.itens.some((i) => i.origens.some((o) => /Ampliação · geral/.test(o))), 'sem geral duplicado do arranjo novo')
ok(q(lA, /^DPS CA/) === 3 && lA.itens.some((i) => /^Quadro de sobrepor (6|8) posições/.test(i.descricao)), 'tri: 3 DPS CA; quadro com ≥ 6 posições')
ok(/confira se o quadro existente/.test(lA.itens.find((i) => /^Quadro/.test(i.descricao))?.nota ?? ''), 'ampliação: avisa conferir o quadro existente')
const cabo4 = lA.itens.find((i) => /^Cabo 4mm² 450\/750$/.test(i.descricao))
ok(cabo4?.quantidade === (2 + 4) * 25 && /ramal/.test(cabo4.nota) && /padrão de entrada/.test(cabo4.nota), `mesmo cabo no ramal e no geral: soma e as duas notas (${cabo4?.quantidade} m)`)

// ── 3 · Impedido ────────────────────────────────────────────────────────────
const lI = montarListaMaterialFV({ unifilar: { impedimento: { codigo: 'X', motivo: 'm' } } })
ok(lI.itens.length === 0 && lI.impedimento?.codigo === 'X', 'unifilar impedido → lista vazia com o mesmo impedimento')

// ── 4 · Matcher: identidade ─────────────────────────────────────────────────
const TEMPLATE = { atributos: [
  { chave: 'bitola_mm2', identidade: true }, { chave: 'n_condutores', identidade: true },
  { chave: 'tensao_isolamento_v', identidade: true }, { chave: 'material_condutor', identidade: true }, { chave: 'cor', identidade: false },
] }
const doUnifilar = { categoria: 'cabos', especificacoes: [
  { chave: 'bitola_mm2', valor: '6', unidade: 'mm²' }, { chave: 'n_condutores', valor: '1' },
  { chave: 'tensao_isolamento_v', valor: '1,8kV CC' }, { chave: 'material_condutor', valor: 'cobre' }] }
const cadastradoAMao = { categoria: 'cabos', especificacoes: [
  { chave: 'bitola_mm2', valor: '6,0', unidade: null }, { chave: 'n_condutores', valor: 1 },
  { chave: 'tensao_isolamento_v', valor: '1,8KV CC' }, { chave: 'material_condutor', valor: 'Cobre' }, { chave: 'cor', valor: 'preto' }] }
ok(assinaturaIdentidade(doUnifilar, TEMPLATE) === assinaturaIdentidade(cadastradoAMao, TEMPLATE), 'mesma identidade com unidade/forma diferentes')
const outro = { ...doUnifilar, especificacoes: doUnifilar.especificacoes.map((e) => (e.chave === 'bitola_mm2' ? { ...e, valor: '10' } : e)) }
ok(assinaturaIdentidade(outro, TEMPLATE) !== assinaturaIdentidade(doUnifilar, TEMPLATE), 'bitola diferente → identidade diferente')
ok(assinaturaIdentidade({ categoria: 'cabos', especificacoes: [] }, TEMPLATE) === null, 'sem atributos de identidade → não casa por identidade')
ok(assinaturaIdentidade(doUnifilar, null) === null, 'sem template → não casa por identidade')

console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo')
process.exit(falhas ? 1 : 0)
