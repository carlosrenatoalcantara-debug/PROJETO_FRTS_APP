import { describe, it, expect } from 'vitest'
import { calcularParametrosNBR5410 } from '../../services/calculosNBR5410EV'
import { executarCalculosProjetoEV } from '../../../../backend/src/utils/calculosCarregadorEV.js'

// Trava as regras de segurança do cálculo EV (NBR 5410, NBR 17019, Bombeiros RN)
// nos DOIS motores (frontend e backend), que precisam dar o mesmo resultado.

const IZ = { 1.5: 15.5, 2.5: 21, 4: 28, 6: 36, 10: 50, 16: 68, 25: 89, 35: 109, 50: 134, 70: 170, 95: 207, 120: 239 }

const front = (c) => calcularParametrosNBR5410({
  potencia_kw: 7, tensao_entrada_v: c.v, numero_fases: c.fases,
  comprimento_cabo_m: c.L, tipo_carregador: c.fases === 3 ? 'AC_Tri' : 'AC_Mono', corrente_nominal_a: c.corr,
})
const backCompleto = (c) => executarCalculosProjetoEV({
  carregadores: [{ potencia_kw: 7, corrente_entrada_a: c.corr, numero_fases: c.fases, tensao_entrada_v: c.v }],
  comprimento_cabo_m: c.L,
})
const back = (c) => backCompleto(c).calculos_nbr

describe('Cálculo EV — regras de segurança', () => {
  it('k1 = 0,87 (40 °C, PVC): 25 A pede 6 mm² e 40 A pede 16 mm²', () => {
    // 25 × 1,25 / 0,87 = 35,9 A → 6 mm² (36 A) · 40 × 1,25 / 0,87 = 57,5 A → 16 mm² (68 A)
    for (const m of [front, back]) {
      expect(m({ v: 220, fases: 1, L: 10, corr: 25 }).bitola_cabo_mm2).toBe(6)
      expect(m({ v: 220, fases: 1, L: 10, corr: 40 }).bitola_cabo_mm2).toBe(16)
    }
  })

  it('cabo nunca abaixo do disjuntor e disjuntor com margem de 5% (I_B · 1,05 ≤ I_N ≤ I_Z)', () => {
    for (const corr of [10, 16, 20, 25, 30.4, 30.5, 32, 40, 50, 63]) {
      for (const fases of [1, 3]) {
        const c = { v: fases === 3 ? 380 : 220, fases, L: 25, corr }
        for (const r of [front(c), back(c)]) {
          expect(r.disjuntor_a).toBeGreaterThanOrEqual(corr * 1.05 - 1e-9)
          expect(IZ[r.bitola_cabo_mm2]).toBeGreaterThanOrEqual(r.disjuntor_a)
        }
      }
    }
  })

  it('queda de tensão com fator do circuito (2 mono, √3 tri) e ρ = 0,0206, limite de projeto 3%', () => {
    const mono = front({ v: 220, fases: 1, L: 70, corr: 32 })
    expect(mono.bitola_cabo_mm2).toBe(16)
    expect(mono.queda_tensao_pct).toBeCloseTo((2 * 0.0206 * 70 * 32) / 16 / 220 * 100, 2)
    const tri = front({ v: 380, fases: 3, L: 80, corr: 16 })
    expect(tri.queda_tensao_pct).toBeLessThanOrEqual(3)
    expect(tri.queda_tensao_pct).toBeCloseTo((Math.sqrt(3) * 0.0206 * 80 * 16) / tri.bitola_cabo_mm2 / 380 * 100, 2)
  })

  it('tempo de seccionamento pela U0 (Tab. 25) e DPS com Uc ≥ 1,1 · U0', () => {
    for (const m of [front, back]) {
      expect(m({ v: 127, fases: 1, L: 10, corr: 16 }).tempo_seccionamento_s).toBe(0.8)
      expect(m({ v: 220, fases: 1, L: 10, corr: 16 }).tempo_seccionamento_s).toBe(0.4)
      expect(m({ v: 380, fases: 3, L: 10, corr: 16 }).tempo_seccionamento_s).toBe(0.4)
      expect(m({ v: 380, fases: 3, L: 10, corr: 16 }).dps_kv).toBe(275)
      expect(m({ v: 220, fases: 1, L: 10, corr: 16 }).dps_kv).toBe(275)
    }
  })

  it('DR recomendado é Tipo A (Modo 3 e 4, Bombeiros RN) — Tipo AC não é oferecido', () => {
    const dr = backCompleto({ v: 220, fases: 1, L: 10, corr: 32 }).detalhes.dr
    expect(dr.tipo_recomendado).toBe('Tipo A')
    expect(dr.tipos_disponiveis).not.toContain('Tipo AC')
    expect(dr.corrente_fuga_max_ma).toBe(30)
  })

  it('frontend e backend iguais em cabo, disjuntor, queda, DPS e seccionamento', () => {
    for (const c of [
      { v: 220, fases: 1, L: 30, corr: 25 }, { v: 220, fases: 1, L: 70, corr: 32 },
      { v: 380, fases: 3, L: 80, corr: 16 }, { v: 380, fases: 3, L: 30, corr: 63 },
    ]) {
      const f = front(c); const b = back(c)
      for (const k of ['bitola_cabo_mm2', 'disjuntor_a', 'queda_tensao_pct', 'dps_kv', 'tempo_seccionamento_s']) {
        expect(b[k]).toBe(f[k])
      }
    }
  })
})

describe('Cálculo EV — vários pontos, alimentador e dados presumidos', () => {
  const W = { marca: 'WEG', modelo: 'W7', potencia_kw: 7.4, tensao_entrada_v: 220, numero_fases: 1, corrente_entrada_a: 32 }
  const T = { marca: 'X', modelo: 'T22', potencia_kw: 22, tensao_entrada_v: 380, numero_fases: 3, corrente_entrada_a: 32 }

  it('resultado principal (1º carregador) não muda quando há mais carregadores', () => {
    const so = executarCalculosProjetoEV({ carregadores: [W], comprimento_cabo_m: 25 })
    const varios = executarCalculosProjetoEV({ carregadores: [W, T], comprimento_cabo_m: 25 })
    expect(varios.calculos_nbr).toEqual(so.calculos_nbr)
    expect(varios.conformidade_norms).toEqual(so.conformidade_norms)
  })

  it('um circuito por ponto (quantidade expandida) e alimentador somando por fase', () => {
    const r = executarCalculosProjetoEV({ carregadores: [{ ...W, quantidade: 2 }, T], comprimento_cabo_m: 25 })
    expect(r.circuitos).toHaveLength(3)
    expect(r.circuitos.map(c => c.disjuntor_a)).toEqual([40, 40, 40])
    // monofásicos somados na mesma fase (conservador) + trifásico em todas
    expect(r.alimentador.corrente_por_fase_a).toEqual({ L1: 96, L2: 32, L3: 32 })
    expect(r.alimentador.disjuntor_a).toBeGreaterThanOrEqual(96 * 1.05)
    expect(IZ[r.alimentador.bitola_cabo_mm2]).toBeGreaterThanOrEqual(r.alimentador.disjuntor_a)
    expect(r.alimentador.queda_tensao).toBe('nao_avaliada')
    expect(r.avisos.join(' ')).toMatch(/3 pontos de recarga/)
  })

  it('um ponto só: sem alimentador e sem aviso de pontos', () => {
    const r = executarCalculosProjetoEV({ carregadores: [W], comprimento_cabo_m: 25 })
    expect(r.circuitos).toHaveLength(1)
    expect(r.alimentador).toBeNull()
    expect(r.dados_presumidos).toEqual([])
    expect(r.avisos).toEqual([])
  })

  it('dados que faltam viram "dado presumido" (o cálculo continua, como antes)', () => {
    const r = executarCalculosProjetoEV({ carregadores: [{ tipo: 'AC_Mono' }] })
    expect(r.calculos_nbr.disjuntor_a).toBeGreaterThan(0)
    const txt = r.dados_presumidos.join(' | ')
    expect(txt).toMatch(/7 kW/)
    expect(txt).toMatch(/220 V/)
    expect(txt).toMatch(/fases/)
    expect(txt).toMatch(/30 m/)
  })
})
