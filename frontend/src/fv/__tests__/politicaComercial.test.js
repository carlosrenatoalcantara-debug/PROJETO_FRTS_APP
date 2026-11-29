import { describe, it, expect } from 'vitest'
import {
  formularioInicial, paraPolitica, numero, simularCartao, financeiroDaPolitica, ACRESCIMO_CARTAO_SUGERIDO,
} from '../politicaComercial'

/** FV-COM-001 F2 — política comercial no banco. Valores fictícios. */
describe('politicaComercial', () => {
  it('número: vazio é null, vírgula vale, negativo é inválido', () => {
    expect(numero('')).toBeNull()
    expect(numero('5,5')).toBe(5.5)
    expect(numero('0')).toBe(0)
    expect(Number.isNaN(numero('-1'))).toBe(true)
    expect(Number.isNaN(numero('abc'))).toBe(true)
  })

  it('sem política gravada: sugere tudo do antigo CFG-04 do navegador; imposto em campo próprio', () => {
    const f = formularioInicial({}, { precoMaoDeObra: 50, precoCabosProtecao: 1500, impostosPct: 6, inflacaoEnergiaPct: 2, markupPadraoPct: 30, lucroDesejadoPct: 20, finParcelasPadrao: 60 })
    expect(f.sugestao).toBe(true)
    expect(f.inflacao).toBe('2')
    expect(f.custos.map((c) => [c.base, c.valor])).toEqual([['por_modulo', '50'], ['fixo', '1500']])
    expect([f.impostos, f.pacotePct, f.lucroMin, f.finParcelas, f.comissao]).toEqual(['6', '30', '20', '60', '3'])
    expect(f.cartaoPadrao).toBe('3')
  })

  it('com política gravada: ela manda, sem sugestão', () => {
    const f = formularioInicial({ pacote_pct: 60, extra_estrutura_r_por_modulo: { Solo: 125 }, custos_adicionais: [] })
    expect(f.sugestao).toBe(false)
    expect(f.pacotePct).toBe('60')
    expect(f.extra).toEqual({ Solo: '125' })
  })

  it('formulário → política na forma do motor; vazio vira null', () => {
    const { politica, erros } = paraPolitica({
      inflacao: '5,5', pacotePct: '', extra: { Solo: '125', Laje: '' }, pagador: 'forte_solar',
      custos: [
        { descricao: 'Mão de obra', base: 'por_modulo', valor: '80' },
        { descricao: '', base: 'fixo', valor: '' },
      ],
    })
    expect(erros).toEqual([])
    expect(politica).toEqual({
      inflacao_energia_aa_pct: 5.5,
      pacote_pct: null,
      extra_estrutura_r_por_modulo: { Solo: 125 },
      pagador_extra_estrutura: 'forte_solar',
      custos_adicionais: [{ descricao: 'Mão de obra', base: 'por_modulo', valor: 80 }],
      impostos_pct: null, comissao_pct: null, lucro_minimo_pct: null, validade_proposta_dias: null,
      reajuste_tarifa_aa_pct: null, tarifa_kwh_padrao: null, degradacao_aa_pct: null, boleto_taxa_am_pct: null,
      financiamento: { taxa_am_pct: null, parcelas: null, carencia_meses: null },
      cartao: { parcelas_max: null, parcelas_padrao: null, acrescimo_pct: [] },
    })
  })

  it('linha pela metade e número inválido são erros, nada inventado', () => {
    const { erros } = paraPolitica({
      inflacao: 'x', pacotePct: '60', extra: {}, pagador: '',
      custos: [{ descricao: 'Viagem', base: 'fixo', valor: '' }, { descricao: '', base: 'fixo', valor: '10' }],
    })
    expect(erros).toEqual([
      'Inflação energética: informe um número ≥ 0.',
      'Viagem: falta o valor.',
      'Custo 2: falta a descrição.',
    ])
  })

  it('política antiga com "Impostos" em custos: vai para o campo próprio (sugestão)', () => {
    const f = formularioInicial({ pacote_pct: 40, custos_adicionais: [
      { descricao: 'Mão de obra', base: 'por_modulo', valor: 80 },
      { descricao: 'Impostos', base: 'pct', valor: 6 },
    ] })
    expect(f.impostoMigrado).toBe(true)
    expect(f.impostos).toBe('6')
    expect(f.custos.map((c) => c.descricao)).toEqual(['Mão de obra'])
    expect(f.pendentesCfg04).toBe(true)
  })

  it('imposto em dobro (campo + custo) é erro; parcelas padrão > máximo é erro', () => {
    const base = formularioInicial({}, {})
    const { erros } = paraPolitica({ ...base, impostos: '6', cartaoMax: '12', cartaoPadrao: '13',
      custos: [{ descricao: 'Impostos', base: 'pct', valor: '6' }] })
    expect(erros).toEqual([
      'Parcelas exibidas por padrão não podem passar do máximo.',
      'Impostos aparecem duas vezes: remova a linha "Impostos" dos custos adicionais.',
    ])
  })

  it('cartão: a tabela sugerida reproduz a simulação da maquininha (R$ 10.000)', () => {
    const s = simularCartao(10000, { parcelas_max: 12, acrescimo_pct: [...ACRESCIMO_CARTAO_SUGERIDO] })
    expect(s.map((x) => x.parcela_r)).toEqual([
      10325.25, 5284.85, 3550.63, 2683.84, 2163.8, 1817.13, 1569.69, 1384.12, 1239.8, 1124.35, 1030.01, 951.29,
    ])
  })

  it('telas legadas leem o banco com os nomes antigos; o que falta não é inventado', () => {
    expect(financeiroDaPolitica({
      pacote_pct: 40, impostos_pct: 6, lucro_minimo_pct: 20, financiamento: { parcelas: 60, taxa_am_pct: null },
      custos_adicionais: [{ descricao: 'Mão de obra (instalação)', base: 'por_modulo', valor: 80 }],
    })).toEqual({
      precoMaoDeObra: 80, markupPct: 40, markupPadraoPct: 40, impostosPct: 6, lucroDesejadoPct: 20, finParcelasPadrao: 60,
    })
    expect(financeiroDaPolitica(null)).toEqual({})
  })
})
