import { describe, it, expect } from 'vitest'
import { resumoDoMppt, resumoDoInversor } from '../resumoValidacao'

/** Resposta real do validador para 6 × Renesola 575 W no ASW9100-S, Tmin 14 °C. */
const RESPOSTA = {
  compativel: true, status: 'ok_parcial', erros: [], warnings: [],
  avaliacao_corrente: {
    operacao: { status: 'ok', impp_total: 13.54, limite_a: 20 },
    curto_circuito: { status: 'ok', isc_operacao: 14.31, limite_a: 28 },
  },
  limites: { tensao_max_inversor: 600, faixa_mppt_min: 80, faixa_mppt_max: 560, corrente_max_mppt: 20 },
  calculos: { voc_string_max: 316.08, vmpp_string_frio: 261.83, vmpp_string_quente: 227.42 },
}

describe('resumoDoMppt — arranjo certo agora DIZ que está certo', () => {
  it('compatível, com tensão, faixa e corrente legíveis', () => {
    const r = resumoDoMppt(RESPOSTA)
    expect(r.compativel).toBe(true)
    expect(r.linhas.map((l) => l.ok)).toEqual([true, true, true, true])
    expect(r.linhas[0].texto).toBe('Voc da string 316 V — máximo do inversor 600 V')
    expect(r.linhas[1].texto).toMatch(/227 V \(calor\) a 262 V \(frio\) — faixa 80 V a 560 V/)
    expect(r.linhas[2].texto).toBe('13,5 A de 20,0 A')
    expect(r.linhas[3].texto).toBe('14,3 A de 28,0 A')
    expect(r.rotulo).toBe('✓ Compatível')
  })
  it('Voc acima do máximo vira ⛔', () => {
    const r = resumoDoMppt({ ...RESPOSTA, compativel: false, erros: [{ codigo: 'X' }], calculos: { ...RESPOSTA.calculos, voc_string_max: 632 } })
    expect(r.compativel).toBe(false)
    expect(r.linhas[0].ok).toBe(false)
  })
  it('sem resposta: nada', () => { expect(resumoDoMppt(null)).toBeNull() })
})

describe('resumoDoInversor — CC/CA do inversor inteiro (antes "pendente")', () => {
  it('16 × 575 W no 9,1 kW = 1,01×, dentro do teto, fabricante não cadastrado', () => {
    const r = resumoDoInversor({ modulosDistribuidos: 16, potenciaModuloW: 575, potenciaCaKw: 9.1 })
    expect(r.ok).toBe(true)
    expect(r.texto).toBe('9,20 kWp ÷ 9,10 kW = 1,01× — dentro do teto de 1,50× do sistema. Limite do fabricante não cadastrado.')
  })
  it('acima de 1,50× é ⛔', () => {
    expect(resumoDoInversor({ modulosDistribuidos: 24, potenciaModuloW: 600, potenciaCaKw: 9.1 }).ok).toBe(false)
  })
  it('sem potência: nada (não inventa)', () => {
    expect(resumoDoInversor({ modulosDistribuidos: 16, potenciaModuloW: null, potenciaCaKw: 9.1 })).toBeNull()
  })
})
