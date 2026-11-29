import { describe, it, expect } from 'vitest'
import {
  consumoDaConta, consumoAAtender, ultimaCotacao, premissasDaNecessidade,
  premissasMudaram, acrescimoSobreConta, tarifaDaConta,
} from '../necessidade'

/** FV-COM-001 — necessidade do cliente. Dados fictícios. */
describe('necessidade', () => {
  it('consumo da conta: mensal, ou média anual ÷ 12; nunca inventa', () => {
    expect(consumoDaConta({ fatura_extracao: { consumo_mensal_kwh: 400 } })).toBe(400)
    expect(consumoDaConta({ fatura_extracao: { media_anual_kwh: 4800 } })).toBe(400)
    expect(consumoDaConta({})).toBeNull()
  })
  it('tarifa: conta primeiro, legado depois', () => {
    expect(tarifaDaConta({ fatura_extracao: { valor_kwh: 1.05 }, valor_kwh: 0.9 })).toBe(1.05)
    expect(tarifaDaConta({ valor_kwh: 0.9 })).toBe(0.9)
    expect(tarifaDaConta({})).toBeNull()
  })
  it('a cotação mais recente é a necessidade vigente', () => {
    const l = [{ _id: 'a', createdAt: '2026-11-01' }, { _id: 'b', createdAt: '2026-11-20' }, { _id: 'c', createdAt: '2026-11-10' }]
    expect(ultimaCotacao(l)._id).toBe('b')
    expect(ultimaCotacao([])).toBeNull()
  })
  it('consumo a atender: decidido vence a conta', () => {
    const p = { fatura_extracao: { consumo_mensal_kwh: 400 } }
    expect(consumoAAtender(p, [])).toEqual({ valor: 400, origem: 'conta' })
    expect(consumoAAtender(p, [{ createdAt: '2026-11-20', premissas: { consumo_kwh_mes: 1000 } }]))
      .toEqual({ valor: 1000, origem: 'decidido' })
  })
  it('premissas: ausente fica null; só cria cotação nova quando muda', () => {
    const p = { fatura_extracao: { valor_kwh: 1.05 } }
    const pr = premissasDaNecessidade(p, { consumoAlvo: '1000', hsp: 5.4, inflacao: null })
    expect(pr).toEqual({ consumo_kwh_mes: 1000, tarifa_kwh: 1.05, hsp_kwh_m2_dia: 5.4, performance_ratio: null, inflacao_energia_aa_pct: null })
    expect(premissasMudaram(pr, null)).toBe(true)
    expect(premissasMudaram(pr, { premissas: { ...pr } })).toBe(false)
    expect(premissasMudaram(pr, { premissas: { ...pr, consumo_kwh_mes: 400 } })).toBe(true)
  })
  it('acréscimo sobre a conta em %', () => {
    expect(acrescimoSobreConta(1000, 400)).toBe(150)
    expect(acrescimoSobreConta(400, 400)).toBe(0)
    expect(acrescimoSobreConta(1000, null)).toBeNull()
  })
})
