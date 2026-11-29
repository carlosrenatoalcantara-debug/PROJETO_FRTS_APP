import { describe, it, expect } from 'vitest'
import { formularioInicial, paraPolitica, numero } from '../politicaComercial'

/** FV-COM-001 F2 — política comercial no banco. Valores fictícios. */
describe('politicaComercial', () => {
  it('número: vazio é null, vírgula vale, negativo é inválido', () => {
    expect(numero('')).toBeNull()
    expect(numero('5,5')).toBe(5.5)
    expect(numero('0')).toBe(0)
    expect(Number.isNaN(numero('-1'))).toBe(true)
    expect(Number.isNaN(numero('abc'))).toBe(true)
  })

  it('sem política gravada: sugere mão de obra, material e impostos do navegador', () => {
    const f = formularioInicial({}, { precoMaoDeObra: 50, precoCabosProtecao: 1500, impostosPct: 6, inflacaoEnergiaPct: 2 })
    expect(f.sugestao).toBe(true)
    expect(f.inflacao).toBe('2')
    expect(f.custos.map((c) => [c.base, c.valor])).toEqual([['por_modulo', '50'], ['fixo', '1500'], ['pct', '6']])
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
})
