/**
 * otimizador.check.js — topologia Otimizador, parte 1 (2026-12-21).
 * Vale para orçamento; a Engenharia recusa com motivo claro em vez de desenhar
 * como string comum.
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
ok(codigo(projeto(se, 'otimizador')) === 'OTIMIZADOR_NAO_SUPORTADO', 'declarado otimizador: recusa')
ok(codigo(projeto(se, 'string')) === 'OTIMIZADOR_NAO_SUPORTADO', 'SolarEdge gravado como string: recusa, não desenha')
ok(codigo({ ...projeto(se, null), arranjos: [] }) === 'OTIMIZADOR_NAO_SUPORTADO', 'projeto antigo sem arranjos: recusa')
ok(codigo(projeto(st, 'string')) !== 'OTIMIZADOR_NAO_SUPORTADO', 'string comum segue o caminho de sempre')
ok(gerarUnifilarDoProjeto(projeto(se, 'otimizador')).svg === null, 'sem desenho')
const dois = projeto(st, 'string'); dois.arranjos.push({ ...projeto(se, 'otimizador').arranjos[0], id: 'b', tipo: 'ampliacao' })
ok(codigo(dois) === 'OTIMIZADOR_NAO_SUPORTADO', 'um arranjo com otimizador já impede o documento')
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
