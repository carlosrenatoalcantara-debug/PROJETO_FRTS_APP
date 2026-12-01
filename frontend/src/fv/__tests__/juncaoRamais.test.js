import { describe, it, expect } from 'vitest'
import { opcoesDeArranjo, agruparMicrosIguais, politicasPara } from '@fortesolar/fv-shared/engenharia/arranjos-micro'
import { circuitoDaJuncao, protecaoCoordenada } from '@fortesolar/fv-shared/engenharia/corrente-micro'

/**
 * 2026-11-30 — ramais iguais e junção num circuito único. Caso real que motivou:
 * 4 micros (10 A de saída cada, limite 3 por ramal) em instalação monofásica
 * apareciam só como 3+1. Dados fictícios.
 */
const MICRO = { entradas: 4, modulos_por_entrada: 1, fabricante: 'Deye', max_por_cabo_tronco: 3 }
const op = (q, fases) => opcoesDeArranjo({ modelos: [{ modulos: q * 4, quantidade: q, micro: MICRO }], fases })

describe('ramais iguais', () => {
  it('mesmo nº de ramais do mínimo, repartido por igual', () => {
    expect(agruparMicrosIguais(4, 3)).toEqual([2, 2])
    expect(agruparMicrosIguais(7, 3)).toEqual([3, 2, 2])
    expect(agruparMicrosIguais(6, 3)).toEqual([3, 3])
    expect(agruparMicrosIguais(1, 3)).toEqual([1])
    expect(agruparMicrosIguais(null, 3)).toBeNull()
  })
  it('monofásico recomenda ramais iguais; tri/bi recomendam fases equilibradas', () => {
    expect(politicasPara('Monofásico 220V')[0].id).toBe('ramais_iguais')
    expect(politicasPara('Monofásico 220V').map((p) => p.id)).not.toContain('equilibrar_fases')
    expect(politicasPara('Trifásico 380V')[0].id).toBe('equilibrar_fases')
  })
})

describe('proteção coordenada (Ib ≤ In ≤ Iz)', () => {
  it('disjuntor ≥ corrente + 5 % e cabo que conduz o disjuntor', () => {
    expect(protecaoCoordenada(20)).toEqual({ cabo_mm2: 4, disjuntor_a: 25 })
    expect(protecaoCoordenada(30)).toEqual({ cabo_mm2: 4, disjuntor_a: 32 })
    // Fronteira do 32 A: 30,47 × 1,05 = 31,99; 30,49 × 1,05 = 32,01.
    expect(protecaoCoordenada(30.47)).toEqual({ cabo_mm2: 4, disjuntor_a: 32 })
    expect(protecaoCoordenada(30.49)).toEqual({ cabo_mm2: 6, disjuntor_a: 40 })
    // 3 Hoymiles = 30,69 A → 32,22 A → 40 A → 6 mm².
    expect(protecaoCoordenada(30.69)).toEqual({ cabo_mm2: 6, disjuntor_a: 40 })
    // BDM-2500 × 3 = 34,08 A: disjuntor 40 A, cabo 6 mm² (B1, 41 A).
    expect(protecaoCoordenada(34.08)).toEqual({ cabo_mm2: 6, disjuntor_a: 40 })
    expect(protecaoCoordenada(40)).toEqual({ cabo_mm2: 10, disjuntor_a: 50 })
    expect(protecaoCoordenada(0)).toEqual({ cabo_mm2: null, disjuntor_a: null })
    expect(protecaoCoordenada(500)).toEqual({ cabo_mm2: null, disjuntor_a: null })
  })
})

describe('junção dos ramais num circuito único', () => {
  it('monofásico: soma de todos os ramais', () => {
    expect(circuitoDaJuncao([{ fase: 'L1', corrente_a: 20 }, { fase: 'L1', corrente_a: 20 }]))
      .toEqual({ por_fase: { L1: 40 }, corrente_a: 40, cabo_mm2: 10, disjuntor_a: 50 })
  })
  it('trifásico: a fase mais carregada dimensiona', () => {
    const j = circuitoDaJuncao([{ fase: 'L1', corrente_a: 20 }, { fase: 'L2', corrente_a: 10 }, { fase: 'L3', corrente_a: 10 }])
    expect([j.corrente_a, j.cabo_mm2, j.disjuntor_a]).toEqual([20, 4, 25])
  })
  it('um ramal só, ou corrente desconhecida: sem junção', () => {
    expect(circuitoDaJuncao([{ fase: 'L1', corrente_a: 20 }])).toBeNull()
    expect(circuitoDaJuncao([{ fase: 'L1', corrente_a: 20 }, { fase: 'L1', corrente_a: null }])).toBeNull()
  })
  it('caso real: 4 micros monofásico → 2+2 recomendado, 3+1 alternativa', () => {
    const o = op(4, 'Monofásico 220V')
    expect(o.map((x) => x.ramais.map((r) => r.micros).join('+'))).toEqual(['2+2', '3+1'])
  })
})
