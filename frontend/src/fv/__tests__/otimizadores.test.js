import { describe, expect, it } from 'vitest'
import { avaliarOtimizador, comQuantidadeAtual, quantidadeDeOtimizadores } from '../otimizadores'
import { daArranjos, paraArranjos } from '../composicao'
import { composicaoParaCotacao } from '../orcamentoOpcao'

const ot = (e) => ({ especificacoes: { potencia_w: 1100, tensao_max_entrada: 125, corrente_isc_max: 14, modulos_max: 2, ...e } })
const placa = { potencia_w: 550, voc: 49.9, isc: 14, coef_temp_voc: -0.27 }
const av = (p) => avaliarOtimizador({ otimizador: ot(), modulo: placa, ligacao: 2, tminC: 10, ...p })

describe('otimizadores', () => {
  it('quantidade: ímpar em 2/1 arredonda para cima; sem placas não inventa', () => {
    expect(quantidadeDeOtimizadores(25, 2)).toBe(13)
    expect(quantidadeDeOtimizadores(25, 1)).toBe(25)
    expect(quantidadeDeOtimizadores(0, 1)).toBe(null)
    expect(quantidadeDeOtimizadores(10, null)).toBe(null)
  })
  it('no limite cabe; acima do limite não', () => {
    expect(av().status).toBe('ok')
    expect(av({ modulo: { ...placa, potencia_w: 555 } }).erros[0]).toMatch(/1110 W/)
    expect(av({ modulo: { ...placa, isc: 14.1 } }).status).toBe('incompativel')
    expect(av({ otimizador: ot({ modulos_max: 1 }) }).erros[0]).toMatch(/aceita só 1/)
  })
  it('Voc no frio soma as duas placas em série', () => {
    const m = { ...placa, voc: 61 }
    expect(av({ modulo: m }).erros[0]).toMatch(/no frio/)            // 122 V em 25 °C, 126,9 V a 10 °C
    expect(av({ modulo: m, ligacao: 1 }).status).toBe('ok')
  })
  it('dado ausente nunca aprova', () => {
    expect(av({ modulo: null }).status).toBe('nao_avaliado')
    expect(av({ tminC: null }).lacunas).toEqual(['Voc no frio'])
    expect(av({ modulo: { ...placa, isc: null } }).status).toBe('nao_avaliado')
    expect(avaliarOtimizador().status).toBe('nao_avaliado')
  })
  it('exigência de inversor mínimo', () => {
    const o = ot({ inversor_min_kw: 25 })
    expect(av({ otimizador: o, inversorKw: 20.1 }).erros[0]).toMatch(/25 kW/)
    expect(av({ otimizador: o, inversorKw: 26.4 }).status).toBe('ok')
    expect(av({ otimizador: o }).status).toBe('nao_avaliado')
  })
  it('ida e volta em arranjos[] e na cotação; mudar as placas refaz a conta', () => {
    const c = comQuantidadeAtual({ paineis: [{ quantidade: 9 }], inversores: [], otimizadores: [{ modelo: 'P1100', equipamento_id: 'o', modulos_por_otimizador: 2, quantidade: 99 }] })
    expect(c.otimizadores[0].quantidade).toBe(5)
    const a = { ...paraArranjos(c)[0], topologia: 'otimizador' }
    expect(daArranjos([a]).otimizadores).toEqual(c.otimizadores)
    expect(daArranjos([{ ...a, topologia: 'string' }]).otimizadores).toBeUndefined()
    expect(composicaoParaCotacao(c)).toEqual([{ equipamento_ref: 'o', quantidade: 5, papel: 'otimizador' }])
    expect(paraArranjos({ paineis: [], inversores: [] }, a)[0].otimizadores).toEqual(c.otimizadores)
  })
})
