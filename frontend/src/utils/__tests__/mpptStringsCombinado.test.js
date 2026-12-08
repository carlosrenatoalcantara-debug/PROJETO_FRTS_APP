import { describe, it, expect } from 'vitest'
import { extrairSpecsTecnicas, parMpptStrings } from '../../../../backend/src/ai/parserTecnicoInversor.js'

// 2026-12-08 — rótulo combinado "Nº de MPPT / strings por MPPT 4/2": o leitor
// punha o nº de MPPTs também em strings por MPPT (4/4 em vez de 4/2).
describe('leitor de ficha: MPPT / strings no mesmo rótulo', () => {
  it.each([
    ['Number of MPPTs / Max. input strings per MPPT 2/1\nMax. input current per MPPT 16/16 A', 2, 1],
    ['No. of MPPT / Strings per MPPT 3 / 2\nMax. Input Current (A) 32/32/32', 3, 2],
    ['Nº de MPPT/Nº de strings por MPPT 4/2', 4, 2],
    ['Number of MPP trackers/strings per MPP tracker 2/2', 2, 2],
  ])('%s', (texto, n, spm) => {
    const d = extrairSpecsTecnicas(texto)
    expect(d.n_mppts).toBe(n)
    expect(d.strings_por_mppt).toBe(spm)
    expect(d.total_entradas_cc).toBe(n * spm)
  })

  it('corrente "16/16" ou "32/32/32" não vira par MPPT/strings', () => {
    expect(parMpptStrings('Max. input current per MPPT 16/16 A')).toBe(null)
    expect(parMpptStrings('No. of MPPT / Strings per MPPT 32/32/32')).toBe(null)
  })

  it('"Max input strings number" é o total de entradas', () => {
    expect(extrairSpecsTecnicas('MPPT Number 2\nMax input strings number 4').total_entradas_cc).toBe(4)
  })
})
