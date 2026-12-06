import { describe, it, expect } from 'vitest'
import { correnteMicroProjeto, correnteDoRamal, protecaoCoordenada } from '@fortesolar/fv-shared/engenharia/corrente-micro'

/**
 * 2026-12-05 — corrente do micro na rede de 220 V. Caso real (projeto Rhanna):
 * 3 × Deye SUN-M225G4 (2,25 kW, catálogo 10 A — valor da ficha em 230 V) saíam
 * com 30 A → disjuntor 32 A e cabo 4 mm². Em 220 V são 10,23 A cada: 30,69 A
 * + 5 % = 32,22 A → 40 A → 6 mm².
 */
describe('correnteMicroProjeto', () => {
  it('usa a maior entre catálogo e potência ÷ 220 V', () => {
    expect(correnteMicroProjeto({ correnteAcSaida: 10, potenciaKw: 2.25 })).toBe(10.23)
    expect(correnteMicroProjeto({ correnteAcSaida: 12, potenciaKw: 2.25 })).toBe(12)
    expect(correnteMicroProjeto({ correnteAcSaida: null, potenciaKw: 2.25 })).toBe(10.23)
    expect(correnteMicroProjeto({ correnteAcSaida: 10, potenciaKw: null })).toBe(10)
    expect(correnteMicroProjeto({})).toBeNull()
  })

  it('caso Rhanna: 3 micros de 2,25 kW pedem 40 A e 6 mm²', () => {
    const r = correnteDoRamal({ correnteAcSaida: 10, potenciaKw: 2.25, micros: 3 })
    expect(r.corrente_a).toBe(30.69)
    expect(protecaoCoordenada(r.corrente_a)).toEqual({ cabo_mm2: 6, disjuntor_a: 40 })
  })
})
