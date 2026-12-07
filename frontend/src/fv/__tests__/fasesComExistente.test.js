import { describe, it, expect } from 'vitest'
import { microsExistentesPorFase, planejarComposicaoMicro } from '@fortesolar/fv-shared/engenharia/arranjos-micro'

// Caso José Ricardo: existente 2 micros em L1 e 2 em L2 (trifásico); ampliação de 2 micros.
const existente = { tipo: 'existente', somente_leitura: true, configuracao_eletrica: { micros: [
  { quantidade: 4, arranjos: [{ micros: [1, 2], fase: 'L1' }, { micros: [3, 4], fase: 'L2' }] },
] } }
const micro = { entradas: 4, modulos_por_entrada: 1, max_por_cabo_tronco: 3, rotulo: 'NEP' }

describe('fases: o novo equilibra o TOTAL da instalação', () => {
  it('lê a carga do existente por fase', () => {
    expect(microsExistentesPorFase([existente, { tipo: 'ampliacao' }])).toEqual({ L1: 2, L2: 2 })
    expect(microsExistentesPorFase([{ tipo: 'principal' }])).toBeNull()
  })
  it('2 micros novos vão para L3 (vazia), não para L1/L2', () => {
    const p = planejarComposicaoMicro({ modelos: [{ modulos: 8, quantidade: 2, micro }], fases: 'Trifásico',
      politica: 'equilibrar_fases', cargaExistente: { L1: 2, L2: 2 } })
    expect(p.por_modelo[0].arranjos.map((a) => a.fase)).toEqual(['L3'])
    expect(p.fases.por_fase).toEqual({ L1: 2, L2: 2, L3: 2 })
    expect(p.fases.equilibrado).toBe(true)
  })
  it('sem existente: comportamento antigo', () => {
    const p = planejarComposicaoMicro({ modelos: [{ modulos: 8, quantidade: 2, micro }], fases: 'Trifásico', politica: 'equilibrar_fases' })
    expect(p.por_modelo[0].arranjos.map((a) => a.fase)).toEqual(['L1', 'L2'])
  })
})
