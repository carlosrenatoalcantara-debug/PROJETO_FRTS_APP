/**
 * otimizador.check.js — topologia Otimizador, parte 1 (2026-12-21).
 * Vale para orçamento; a Engenharia recusa com motivo claro em vez de desenhar
 * como string comum.
 */
import { gerarUnifilarDoProjeto } from '../unifilar/index.js'
import { ehMicroPorEquipamento, ehOtimizadorPorEquipamento } from '../unifilar/adaptarProjeto.js'
import { normalizarTipo, TIPOS_CANONICOS } from '../../utils/catalogo/tipoEquipamento.js'
import { _internals } from '../../services/catalogoQualidade.js'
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

if (falhas) { console.error(`${falhas} falha(s)`); process.exit(1) }
console.log('otimizador: ok')
process.exit(0)
