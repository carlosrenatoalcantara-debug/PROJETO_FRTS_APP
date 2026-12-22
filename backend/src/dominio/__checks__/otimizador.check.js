/**
 * otimizador.check.js — topologia Otimizador, parte 1 (2026-12-21) e parte 2
 * (2026-12-22): a Engenharia desenha pela regra de string da ficha; recusa com
 * motivo claro o que o motor não recebe (sem otimizador, sem `arranjos[]`,
 * ficha incompleta).
 */
import { gerarUnifilarDoProjeto } from '../unifilar/index.js'
import { ehMicroPorEquipamento, ehOtimizadorPorEquipamento } from '../unifilar/adaptarProjeto.js'
import { normalizarTipo, TIPOS_CANONICOS } from '../../utils/catalogo/tipoEquipamento.js'
import { _internals } from '../../services/catalogoQualidade.js'
import { ProjetoFV } from '../../models/ProjetoFV.js'
import { composicaoDoProjeto } from '../../services/arranjosService.js'
import { arranjoDaOpcao } from '../proposta/arranjoDaOpcao.js'
import { montarDocumentoProposta } from '../proposta/documentoProposta.js'
import { avaliarUtilizavel } from '@fortesolar/fv-shared/utilizavel-projeto'
import { Equipamento } from '../../models/Equipamento.js'
import { montarMemorialCalculo } from '../memorial/memorialCalculo.js'
import { montarListaMaterialFV } from '../materiais/listaMaterialFV.js'

let falhas = 0
const ok = (c, m) => { if (c) console.log('  ok', m); else { falhas++; console.error('  FALHOU', m) } }

const painel = { marca: 'X', modelo: 'M600', potencia_w: 600, quantidade: 40 }
const projeto = (inversor, topologia) => ({
  fatura_extracao: { tipo_ligacao: 'Trifásico' },
  equipamentos: { paineis: [painel], inversor },
  arranjos: [{ id: 'principal', tipo: 'principal', topologia, paineis: [painel], inversores: [{ ...inversor, quantidade: 1 }] }],
})
const codigo = (p) => gerarUnifilarDoProjeto(p).impedimento?.codigo

const se = { marca: 'SolarEdge', modelo: 'SE27.6K', potencia_kw: 26.4 }
const st = { marca: 'Growatt', modelo: 'MID 25KTL3-X', potencia_kw: 25, tipo: 'string' }
ok(codigo(projeto(se, 'otimizador')) === 'OTIMIZADOR_NAO_SUPORTADO', 'declarado otimizador sem otimizador escolhido: recusa')
ok(codigo(projeto(se, 'string')) === 'OTIMIZADOR_NAO_SUPORTADO', 'SolarEdge gravado como string: recusa, não desenha como string')
ok(codigo({ ...projeto(se, null), arranjos: [] }) === 'OTIMIZADOR_NAO_SUPORTADO', 'projeto antigo sem arranjos: recusa')
ok(codigo(projeto(st, 'string')) !== 'OTIMIZADOR_NAO_SUPORTADO', 'string comum segue o caminho de sempre')
ok(gerarUnifilarDoProjeto(projeto(se, 'otimizador')).svg === null, 'sem desenho')
const dois = projeto(st, 'string'); dois.arranjos.push({ ...projeto(se, 'otimizador').arranjos[0], id: 'b', tipo: 'ampliacao' })
ok(codigo(dois) === 'TOPOLOGIA_MISTA_NAO_SUPORTADA', 'string + otimizador no mesmo projeto: topologia mista, recusa')

// ── Parte 2: com fichas, desenha (fichas fictícias; números de inversor e
// otimizador das fichas SolarEdge BR) ──
const MOD = { _id: 'm1', tipo: 'modulo', especificacoes: { potencia_w: 550, voc: 49.9, vmpp: 41.9, isc: 14, imp: 13.1, coef_temp_voc: -0.26, temp_noct: 43 } }
const INV = { _id: 'i1', tipo: 'inversor', especificacoes: { potencia_kw: 20.1, tensao_max_entrada: 900, corrente_ac_saida: 30.45, potencia_max_entrada_cc: 35.175 } }
const OT = { _id: 'o1', tipo: 'otimizador', fabricante: 'SolarEdge', modelo: 'P1100', especificacoes: { potencia_w: 1100, tensao_max_entrada: 125, corrente_isc_max: 14.1, corrente_max_saida: 18, modulos_max: 2, inversor_min_kw: 20.1 } }
const cat = { modulosCatalogo: { m1: MOD }, inversoresCatalogo: { i1: INV }, otimizadoresCatalogo: { o1: OT } }
const comFichas = (n, ot = {}) => {
  const p = { marca: 'X', modelo: 'M550', potencia_w: 550, quantidade: n, equipamento_id: 'm1' }
  const inv = { marca: 'SolarEdge', modelo: 'SE20.1K', potencia_kw: 20.1, equipamento_id: 'i1' }
  return {
    fatura_extracao: { tipo_ligacao: 'Trifásico' }, cidade: 'Natal', estado: 'RN',
    equipamentos: { paineis: [p], inversor: inv },
    arranjos: [{ id: 'principal', tipo: 'principal', topologia: 'otimizador', paineis: [p], inversores: [{ ...inv, quantidade: 1 }],
      otimizadores: [{ equipamento_id: 'o1', marca: 'SolarEdge', modelo: 'P1100', modulos_por_otimizador: 2, quantidade: Math.ceil(n / 2), ...ot }] }],
  }
}
const u54 = gerarUnifilarDoProjeto(comFichas(54), cat)
ok(u54.svg && u54.especificacoes?.topologia === 'otimizador', `54 módulos: desenha (${u54.impedimento?.motivo ?? 'ok'})`)
ok(u54.especificacoes?.num_strings === 2 && u54.especificacoes?.num_otimizadores === 28, '2 strings de 27, 28 otimizadores')
ok(u54.especificacoes?.avisos?.some((a) => a.campo === 'quantidade'), 'orçamento com 27 otimizadores: aviso de quantidade')
ok(u54.especificacoes?.tensao_string_v === 750 && u54.especificacoes?.corrente_string_a === 22.5, 'tensão fixa 750 V, Ib 22,5 A')
ok(gerarUnifilarDoProjeto(comFichas(40), cat).impedimento?.codigo === 'OTIMIZADOR_FORA_DA_REGRA', '40 módulos: fora da regra de string')
const semP = gerarUnifilarDoProjeto(comFichas(54), { ...cat, inversoresCatalogo: { i1: { ...INV, especificacoes: { ...INV.especificacoes, potencia_max_entrada_cc: null } } } })
ok(semP.impedimento?.detalhe?.faltando?.some((f) => f.campos?.includes('potencia_max_entrada_cc')), 'ficha do inversor sem potência CC máxima: dados faltando')
const semOt = gerarUnifilarDoProjeto(comFichas(54), { ...cat, otimizadoresCatalogo: {} })
ok(semOt.impedimento?.detalhe?.faltando?.some((f) => f.equipamento === 'otimizador'), 'otimizador fora do catálogo: dados faltando')
ok(gerarUnifilarDoProjeto(comFichas(54, { modelo: 'S1200' }), { ...cat, otimizadoresCatalogo: { o1: { ...OT, modelo: 'S1200' } } }).impedimento?.codigo === 'OTIMIZADOR_SEM_REGRA', 'S1200: sem regra BR')

// Memorial e lista de material leem o MESMO modelo do desenho.
const mem = montarMemorialCalculo({ projeto: comFichas(54), unifilar: u54 })
ok(mem.situacao !== 'impedido' && mem.identificacao.topologia === 'Inversor com otimizadores', `memorial: ${mem.situacao}`)
ok(mem.secoes.some((x) => x.titulo.includes('otimizadores') && x.linhas.some((l) => l.rotulo === 'Potência na entrada do otimizador')), 'memorial: conferências do otimizador')
ok(mem.secoes.some((x) => x.linhas.some((l) => l.rotulo === 'Fonte da regra de string' && /DS-000012/.test(l.valor))), 'memorial: fonte da regra')
ok(mem.secoes.some((x) => x.linhas.some((l) => l.rotulo === 'Disjuntor CA' && l.valor === '32')), 'memorial: disjuntor CA 32 A')
const lista = montarListaMaterialFV({ projeto: comFichas(54), unifilar: u54 })
ok(!lista.impedimento && lista.itens.some((i) => i.grupo === 'CC' && /solar/i.test(i.descricao ?? '') && i.quantidade === 216), "lista: cabo solar 2 m × 54 módulos × 2 cores = 216 m")
ok(lista.itens.some((i) => i.grupo === 'CA' && /disjuntor/i.test(i.descricao ?? '') && i.quantidade === 1), 'lista: 1 disjuntor CA')
ok(!lista.itens.some((i) => /fus[ií]vel/i.test(i.descricao ?? '')), 'lista: 2 strings, sem fusível')
ok(!ehOtimizadorPorEquipamento({}) && !ehMicroPorEquipamento({}), 'inversor vazio não é nenhum dos dois')

ok(normalizarTipo('Optimizer') === 'otimizador' && TIPOS_CANONICOS.includes('otimizador'), 'tipo reconhecido')
const eq = { tipo: 'otimizador', fabricante: 'Marca', modelo: 'OT-1', especificacoes: { potencia_w: '950', tensao_max_entrada: 125, corrente_isc_max: 14, corrente_max_saida: 18, modulos_max: 2 } }
ok(!new Equipamento(eq).validateSync(), 'catálogo aceita o tipo')
const { specs_canonicas, plano } = _internals.normalizar(eq)
ok(specs_canonicas.potencia_w === 950 && plano.tipo === 'otimizador', 'ficha vira número')
ok(_internals.calcularCompletude(eq, specs_canonicas).score === 100, 'ficha completa')
ok(_internals.calcularCompletude({ ...eq, especificacoes: {} }, _internals.normalizar({ ...eq, especificacoes: {} }).specs_canonicas).campos_faltantes.includes('corrente_isc_max'), 'ficha vazia acusa a falta')

// ── Parte 1b · `arranjos[].otimizadores[]` até a proposta ────────────────────
const comOt = projeto(se, 'otimizador')
comOt.arranjos[0].otimizadores = [{ marca: 'SolarEdge', modelo: 'P1100', quantidade: 20, modulos_por_otimizador: 2, potencia_w: 1100 }]
comOt.engenharia_eletrica = { arranjo: { mppts: [{ mppt: 1, strings_paralelo: 2, modulos_por_string: 20 }] }, compatibilidade: { compativel: true } }
const comp = composicaoDoProjeto(comOt)
ok(comp.otimizadores.length === 1 && comp.otimizadores[0].quantidade === 20, 'composição traz o otimizador')
ok(composicaoDoProjeto({ ...comOt, arranjos: [{ ...comOt.arranjos[0], topologia: 'string' }] }).otimizadores.length === 0, 'fora da topologia otimizador não entra')
ok(composicaoDoProjeto(projeto(st, 'string')).otimizadores.length === 0, 'projeto antigo: lista vazia')
const a = arranjoDaOpcao(comOt)
ok(a.blocos === null && a.validacao.status === 'nao_avaliada', 'strings antigas não viram diagrama nem "ok"')
const kit = montarDocumentoProposta({ opcoes: [{ projeto: comOt, orcamento: null }] }).opcoes[0].kit
ok(kit.otimizadores === '20 × SolarEdge P1100 · 1 para cada 2 módulos', `proposta: ${kit.otimizadores}`)
const doc = new ProjetoFV({ nome: 'X', arranjos: comOt.arranjos })
ok(doc.toObject().arranjos[0].otimizadores[0].quantidade === 20, 'o schema guarda o campo')
ok(new ProjetoFV({ nome: 'X', arranjos: projeto(st, 'string').arranjos }).toObject().arranjos[0].otimizadores === undefined, 'projeto sem otimizador não ganha campo')

// ── Seletor: inversor com otimizador não precisa de janela MPPT ──────────────
const seCat = { potencia_kw: 26.4, tensao_max_entrada: 900, corrente_max_entrada: 40, n_mppts: 1 }
const ctx = { fabricante: 'SolarEdge', modelo: 'SE27.6K' }
ok(avaliarUtilizavel('inversor', seCat, ctx).utilizavel, 'SolarEdge sem janela MPPT aparece no seletor')
ok(avaliarUtilizavel('inversor', { ...seCat, tensao_max_entrada: null }, ctx).faltando.includes('tensao_max_entrada'), 'sem tensão máxima continua bloqueado')
ok(avaliarUtilizavel('inversor', { potencia_kw: 25 }, ctx).faltando.includes('corrente_max_entrada'), 'sem corrente continua bloqueado')
ok(!avaliarUtilizavel('inversor', seCat, { fabricante: 'Growatt', modelo: 'MID 25KTL3-X' }).utilizavel, 'string comum segue exigindo a janela MPPT')

if (falhas) { console.error(`${falhas} falha(s)`); process.exit(1) }
console.log('otimizador: ok')
process.exit(0)
