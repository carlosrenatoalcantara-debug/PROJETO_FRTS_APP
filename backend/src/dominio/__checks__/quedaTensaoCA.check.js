/**
 * quedaTensaoCA.check.js — 2026-12-15
 *
 * Distância CA informada no unifilar → queda de tensão CA:
 *   1. fórmula ΔU% = k·ρ·L·Ib/(S·V), k = 2 (mono) ou √3 (tri), ρ = 0,0206;
 *   2. sem distância: modelo IDÊNTICO (projeto antigo não muda), "não avaliada";
 *   3. acima de 3 %: cabo CA sobe até atender; disjuntor não muda;
 *   4. memorial de cálculo, lista de material e memorial Cosern leem o mesmo.
 *
 *   node backend/src/dominio/__checks__/quedaTensaoCA.check.js
 */
import { gerarUnifilarDoProjeto } from '../unifilar/index.js'
import { calcularQuedaCA, avaliarQuedaCA, aplicarQuedaCAMicro, normalizarDistanciaCA, avaliarQuedaCCString } from '../unifilar/quedaTensaoCA.js'
import { montarListaMaterialFV } from '../materiais/listaMaterialFV.js'
import { montarMemorialCalculo } from '../memorial/memorialCalculo.js'
import { montarMemorialCosern } from '../homologacao/memorialDescritivoCosern.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const perto = (a, b, tol = 0.01) => Math.abs(a - b) <= tol

// ── 1 · Fórmula ─────────────────────────────────────────────────────────────
ok(calcularQuedaCA({ corrente: 45.5, secao: 10, distancia: 20, fases: 1, tensao: 220 }) === 1.7, 'mono 45,5 A · 10 mm² · 20 m · 220 V = 1,70 %')
ok(perto(calcularQuedaCA({ corrente: 30, secao: 6, distancia: 50, fases: 3, tensao: 380 }), Math.sqrt(3) * 0.0206 * 50 * 30 / 6 / 380 * 100), 'tri usa √3 e tensão de linha')
ok(calcularQuedaCA({ corrente: 0, secao: 6, distancia: 10, fases: 1, tensao: 220 }) === null, 'corrente 0 → null (sem divisão absurda)')
ok(calcularQuedaCA({ corrente: 10, secao: 0, distancia: 10, fases: 1, tensao: 220 }) === null, 'seção 0 → null (sem divisão por zero)')
ok(normalizarDistanciaCA('12,5') === 12.5 && normalizarDistanciaCA(-3) === null && normalizarDistanciaCA(5000) === null && normalizarDistanciaCA('') === null, 'distância: aceita "12,5"; recusa negativo, > 1000 e vazio')
const r40 = avaliarQuedaCA({ corrente: 45.5, secao: '10', distancia: 40, fases: 1, tensao: 220 })
ok(r40.status === 'redimensionado' && r40.secao_mm2 === 16 && r40.queda_pct <= 3 && r40.queda_criterio_corrente_pct > 3, `40 m: 10 mm² dá ${r40.queda_criterio_corrente_pct} % → 16 mm² (${r40.queda_pct} %)`)
const rLonge = avaliarQuedaCA({ corrente: 45.5, secao: 10, distancia: 1000, fases: 1, tensao: 220 })
ok(rLonge.status === 'excede' && rLonge.secao_mm2 === 10 && rLonge.queda_pct > 3, `1000 m: excede, cabo não trocado (${rLonge.secao_mm2} mm², ${rLonge.queda_pct} %)`)
const mExc = { topologia: 'micro', sistema: { iac: 45.5, fasesAC: 1, tensaoAC: 220 }, cabos: { ca: { secao: '10', disj: 50 } }, circuito_geral: { corrente_a: 45.5, cabo_mm2: 10, disjuntor_a: 50 } }
ok(aplicarQuedaCAMicro(mExc, 1000).modelo.cabos.ca.secao === '10', 'excede: modelo mantém o cabo, só declara')

// ── 2 · Unifilar string ─────────────────────────────────────────────────────
const FICHA = { voc: 45.3, vmpp: 37.9, isc: 18.26, coef_temp_voc: -0.25 }
const base = {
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
const gerar = (p) => gerarUnifilarDoProjeto(p, { inversoresCatalogo: { i1: INV } })

const u0 = gerar(base)
ok(!u0.impedimento && u0.especificacoes.queda_ca?.status === 'nao_avaliada', 'sem distância: queda "não avaliada"')
ok(u0.modelo.queda_ca === undefined, 'sem distância: modelo sem campo novo (projeto antigo idêntico)')
const caboBase = u0.especificacoes.cabo_ac_mm2
const disjBase = u0.especificacoes.disjuntor_ac_a

const u20 = gerar({ ...base, unifilar_opcoes: { distancia_ca_m: 20 } })
ok(u20.especificacoes.queda_ca.status === 'ok' && u20.especificacoes.cabo_ac_mm2 === caboBase, `20 m: queda ${u20.especificacoes.queda_ca.queda_pct} %, cabo mantido ${caboBase} mm²`)

const u40 = gerar({ ...base, unifilar_opcoes: { distancia_ca_m: 40 } })
const q40 = u40.especificacoes.queda_ca
ok(q40.status === 'redimensionado' && Number(u40.especificacoes.cabo_ac_mm2) > Number(caboBase), `40 m: cabo CA ${caboBase} → ${u40.especificacoes.cabo_ac_mm2} mm² (${q40.queda_pct} %)`)
ok(u40.especificacoes.disjuntor_ac_a === disjBase, `40 m: disjuntor inalterado (${disjBase} A)`)
ok(u40.svg.includes(`Cabo AC ${u40.especificacoes.cabo_ac_mm2}mm²`), 'SVG desenha o cabo redimensionado')
ok(u0.especificacoes.cabo_ac_mm2 === caboBase, 'modelo da composição não foi alterado (sem efeito colateral)')

// ── 3 · Memorial de cálculo ─────────────────────────────────────────────────
const mem = montarMemorialCalculo({ projeto: base, unifilar: u40 })
const linhasMem = (mem.secoes ?? []).flatMap((s) => s.linhas ?? [])
const lq = linhasMem.find((l) => l.rotulo === 'Queda de tensão CA')
ok(lq && lq.conforme === true && lq.valor === String(q40.queda_pct).replace('.', ','), `memorial: linha de queda CA ${lq?.valor} % conforme`)
const lcabo = linhasMem.find((l) => l.rotulo === 'Cabo CA')
ok(lcabo && lcabo.valor === String(u40.especificacoes.cabo_ac_mm2).replace('.', ','), `memorial: cabo CA = do unifilar (${lcabo?.valor})`)
const mem0 = montarMemorialCalculo({ projeto: base, unifilar: u0 })
const lq0 = (mem0.secoes ?? []).flatMap((s) => s.linhas ?? []).find((l) => l.rotulo === 'Queda de tensão CA')
ok(lq0 && lq0.conforme === null && lq0.valor === 'não avaliada', 'memorial sem distância: "não avaliada", não bloqueia')
ok(mem0.situacao !== 'nao_conforme' || mem0.resumo?.nao_conformes?.every((r) => r !== 'Queda de tensão CA'), 'sem distância: queda não vira não conformidade')

// ── 4 · Lista de material ───────────────────────────────────────────────────
const l0 = montarListaMaterialFV({ projeto: base, unifilar: u0 })
const l40 = montarListaMaterialFV({ projeto: base, unifilar: u40 })
const caboCA = (l) => l.itens.find((i) => i.grupo === 'CA' && i.categoria === 'cabos')
const terra = (l) => l.itens.find((i) => i.grupo === 'Aterramento' && i.categoria === 'cabos')
ok(caboCA(l0).quantidade === 2 * 25, 'lista sem distância: CA 2 × 25 m (padrão)')
ok(caboCA(l40).quantidade === 2 * 40 && terra(l40).quantidade === 40, `lista com 40 m: CA 2 × 40 = ${caboCA(l40).quantidade} m; terra ${terra(l40).quantidade} m`)
const solarCC = (l) => l.itens.find((i) => i.grupo === 'CC' && i.categoria === 'cabos')
ok(solarCC(l0).quantidade === 80 && solarCC(l40).quantidade === 80, 'cabo solar CC: 2 m × 20 módulos × 2 cores = 80 m (não depende da distância CA)')
const eletrodutos = (l) => l.itens.filter((i) => /^Eletroduto/.test(i.descricao)).reduce((s, i) => s + i.quantidade, 0)
ok(eletrodutos(l0) === 4 + 9 && eletrodutos(l40) === 4 + 14, `eletroduto: CC ceil(10/3) = 4 + CA ceil(40/3) = 14 → ${eletrodutos(l40)}`)

// ── 5 · Micro (circuito geral) ──────────────────────────────────────────────
const mMicro = { topologia: 'micro', sistema: { iac: 30, fasesAC: 1, tensaoAC: 220 },
  cabos: { ca: { secao: '6', disj: 40, imax: null } }, circuito_geral: { corrente_a: 30, cabo_mm2: 6, disjuntor_a: 40 } }
const sem = aplicarQuedaCAMicro(mMicro, null)
ok(sem.modelo === mMicro && sem.queda.status === 'nao_avaliada', 'micro sem distância: mesmo objeto')
const com = aplicarQuedaCAMicro(mMicro, 40)
ok(com.queda.status === 'redimensionado' && com.modelo.cabos.ca.secao === String(com.queda.secao_mm2) && com.modelo.circuito_geral.cabo_mm2 === com.queda.secao_mm2,
  `micro 40 m: geral 6 → ${com.queda.secao_mm2} mm² (${com.queda.queda_pct} %), cabos.ca e circuito_geral iguais`)
ok(com.modelo.circuito_geral.disjuntor_a === 40 && mMicro.cabos.ca.secao === '6', 'micro: disjuntor inalterado; original não mutado')

// ── 5b · Queda CC (2 m por módulo por cor) ──────────────────────────────────
const qcc = u0.especificacoes.queda_cc
ok(qcc && qcc.status === 'ok' && qcc.queda_pct > 0 && qcc.queda_pct <= 3, `queda CC string avaliada sem distância: ${qcc?.queda_pct} %`)
ok(qcc.por_mppt.every((x) => x.metros_por_cor === 2 * x.modulos), 'L = 2 m × módulos da string, por cor')
const lcc = linhasMem.find((l) => l.rotulo === 'Queda de tensão CC (string)')
ok(lcc && lcc.conforme === true && /%/.test(lcc.criterio), `memorial: linha de queda CC (${lcc?.valor} %)`)
const qExc = avaliarQuedaCCString({ cabos: { dc: { secao: '4' } }, modulos: { pmpp: 650, vmpp: 10 }, mppts: [{ mppt: 1, modPorString: 10, vmppMin: 60 }] })
ok(qExc.status === 'excede' && qExc.queda_pct > 3, `queda CC acima de 3 % é declarada (${qExc.queda_pct} %)`)
ok(avaliarQuedaCCString({ cabos: { dc: { secao: '4' } }, modulos: { pmpp: 650, vmpp: 0 }, mppts: [] }).status === 'nao_avaliada', 'Vmpp 0 → não avaliada (sem divisão por zero)')

// ── 6 · Memorial Cosern ─────────────────────────────────────────────────────
const folha = { blocos: [] }
const mc0 = montarMemorialCosern({ folha })
ok(mc0.geracao.circuito_ca === null, 'Cosern sem distância: sem bloco (igual ao antigo)')
const mc = montarMemorialCosern({ folha, circuitoCA: { cabo_mm2: u40.especificacoes.cabo_ac_mm2, queda: q40 } })
ok(mc.geracao.circuito_ca?.distancia_m === '40 m' && /mm²/.test(mc.geracao.circuito_ca.cabo_mm2) && /%/.test(mc.geracao.circuito_ca.queda_pct),
  `Cosern: ${mc.geracao.circuito_ca?.distancia_m} · ${mc.geracao.circuito_ca?.cabo_mm2} · ${mc.geracao.circuito_ca?.queda_pct}`)
ok(mc.lacunas.length === mc0.lacunas.length, 'Cosern: bloco CA não cria lacuna nova')

console.log(falhas ? `\n${falhas} falha(s)` : '\nTodos os checks passaram')
process.exit(falhas ? 1 : 0)
