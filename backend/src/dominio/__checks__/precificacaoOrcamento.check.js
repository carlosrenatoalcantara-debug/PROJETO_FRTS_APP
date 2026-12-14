/**
 * precificacaoOrcamento.check.js — FV-COM-001: memória do preço no Orçamento.
 *
 *   node backend/src/dominio/__checks__/precificacaoOrcamento.check.js
 */
import { validarPrecificacao } from '../orcamento/precificacao.js'
import { montarConteudoBaseline } from '../baseline/congelarOrcamento.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

const VALIDA = {
  valor_kit_r: 20000,
  fornecedor: 'Distribuidora X',
  desconto: { tipo: 'pct', valor: 10 },
  comissao_ativa: true,
  ajuste_pacote_pct: null,
  resultado: { faixa: 'laranja', lucro_r: 1500, lucro_pct: 13.16, lucro_minimo_pct: 20, custo_base_r: 11400, piso_r: 13680, impostos_r: 200, comissao_r: 390, desconto_r: 1000 },
  calculado_em: '2026-11-29T15:00:00.000Z',
}

ok(validarPrecificacao(VALIDA).length === 0, 'memória completa é aceita')
ok(validarPrecificacao(null).length === 0, 'ausente é aceito (orçamentos antigos)')
ok(validarPrecificacao({ valor_kit_r: 0 }).length === 0, 'só o kit é aceito')
ok(validarPrecificacao([]).length > 0, 'lista é recusada')
ok(validarPrecificacao({ valor_kit_r: -1 }).length > 0, 'kit negativo é recusado')
ok(validarPrecificacao({ valor_kit_r: '20000' }).length > 0, 'kit em texto é recusado')
ok(validarPrecificacao({ valor_kit_r: 1, desconto: { tipo: 'x', valor: 1 } }).length > 0, 'tipo de desconto desconhecido é recusado')
ok(validarPrecificacao({ valor_kit_r: 1, desconto: { tipo: 'pct', valor: 150 } }).length > 0, 'desconto acima de 100% é recusado')
ok(validarPrecificacao({ valor_kit_r: 1, comissao_ativa: 'sim' }).length > 0, 'comissão não booleana é recusada')
ok(validarPrecificacao({ valor_kit_r: 1, resultado: { faixa: 'azul' } }).length > 0, 'faixa fora do vocabulário é recusada')
ok(validarPrecificacao({ valor_kit_r: 1, resultado: { lucro_r: NaN } }).length > 0, 'NaN no resultado é recusado')
ok(validarPrecificacao({ valor_kit_r: 1, senha: 'x' }).length > 0, 'campo desconhecido é recusado')

const EXTRA = { descricao: 'Hospedagem', base: 'fixo', valor: 800 }
ok(validarPrecificacao({ valor_kit_r: 1, custos_extras: [EXTRA, { descricao: 'Madeira', base: 'por_modulo', valor: 12.5 }] }).length === 0, 'custos_extras válidos são aceitos')
ok(validarPrecificacao({ valor_kit_r: 1, custos_extras: null }).length === 0, 'custos_extras null é aceito')
ok(validarPrecificacao({ valor_kit_r: 1, custos_extras: {} }).length > 0, 'custos_extras fora de lista é recusado')
ok(validarPrecificacao({ valor_kit_r: 1, custos_extras: [{ ...EXTRA, descricao: ' ' }] }).length > 0, 'custo extra sem descrição é recusado')
ok(validarPrecificacao({ valor_kit_r: 1, custos_extras: [{ ...EXTRA, base: 'x' }] }).length > 0, 'base desconhecida é recusada')
ok(validarPrecificacao({ valor_kit_r: 1, custos_extras: [{ ...EXTRA, valor: -1 }] }).length > 0, 'custo extra negativo é recusado')
ok(validarPrecificacao({ valor_kit_r: 1, custos_extras: [{ ...EXTRA, valor: '800' }] }).length > 0, 'custo extra em texto é recusado')
ok(validarPrecificacao({ valor_kit_r: 1, custos_extras: [{ ...EXTRA, base: 'pct', valor: 100 }] }).length > 0, 'custo extra de 100% é recusado')
ok(validarPrecificacao({ valor_kit_r: 1, custos_extras: Array(31).fill(EXTRA) }).length > 0, 'mais de 30 custos extras é recusado')

const base = montarConteudoBaseline({
  orcamento: { _id: 'o1', itens: [{ descricao: 'Kit', quantidade: 1, valor_unitario_r: 20000 }], precificacao: VALIDA },
  cotacao: { _id: 'c1', premissas: {} },
  em: new Date('2026-11-29T15:00:00Z'),
})
ok(base.conteudo.orcamento.precificacao?.resultado?.faixa === 'laranja', 'aprovar congela a memória do preço no Baseline')
const antigo = montarConteudoBaseline({ orcamento: { _id: 'o2', itens: [] }, cotacao: { _id: 'c1' } })
ok(antigo.conteudo.orcamento.precificacao === null, 'orçamento antigo congela precificacao: null')

console.log(falhas ? `\n${falhas} falha(s)` : '\nTodas as verificações passaram.')
process.exit(falhas ? 1 : 0)
