import { describe, it, expect } from 'vitest'
import { avisosDoLote } from '../components/equipamentos/resumoLote'

describe('avisosDoLote', () => {
  it('nada a revisar → lista vazia', () => {
    expect(avisosDoLote({ detalhe: { criados: [{ modelo: 'X', fabricante: 'A' }], atualizados: [{ modelo: 'Y', divergencias: [] }] } })).toEqual([])
    expect(avisosDoLote(null)).toEqual([])
  })

  it('divergência não aplicada vira aviso com cadastro × PDF', () => {
    const [a] = avisosDoLote({ detalhe: { atualizados: [{ modelo: 'M225G4', divergencias: [{ campo: 'corrente_max_entrada', cadastro: 18, pdf: 72 }] }] } })
    expect(a).toMatch(/M225G4.*1 valor\(es\) diferente\(s\) NÃO aplicado/)
    expect(a).toMatch(/cadastro 18 × PDF 72/)
    expect(a).toMatch(/Buscar na ficha/)
  })

  it('fabricante deduzido e falha aparecem', () => {
    const r = avisosDoLote({ detalhe: {
      criados: [{ modelo: 'SUN1300G3-EU-230', fabricante: 'Deye', fabricante_deduzido: 'pelo_modelo' }],
      falhas: [{ modelo: 'XPTO', erro: 'Fabricante não identificado no PDF.' }],
    } })
    expect(r[0]).toMatch(/usado "Deye" \(pelo nome do modelo\)/)
    expect(r[1]).toMatch(/XPTO: não gravado — Fabricante não identificado/)
  })
})
