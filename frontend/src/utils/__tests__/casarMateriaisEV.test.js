import { describe, it, expect } from 'vitest'
import { identidadeCabo, itensParaCasar, aplicarCasamento } from '../casarMateriaisEV'

/** EV casa material pelo servidor (2026-12-08) — nunca por pedaço de texto. */
describe('casarMateriaisEV', () => {
  it('cabo: identidade do template (bitola, condutores, isolação, condutor)', () => {
    const id = Object.fromEntries(identidadeCabo('Cabo Fase L1 (6mm² Cu 0,6/1kV — Preto)').map((e) => [e.chave, e.valor]))
    expect(id).toEqual({ bitola_mm2: '6', n_condutores: '1', tensao_isolamento_v: '0,6/1kV', material_condutor: 'cobre' })
    expect(identidadeCabo('Cabo 2,5mm² 450/750')[0].valor).toBe('2.5')
    expect(identidadeCabo('Cabo sem bitola')).toEqual([])
  })

  it('6 mm² e 16 mm² são identidades diferentes (o erro do casamento antigo)', () => {
    const [a, b] = itensParaCasar([
      { descricao: 'Cabo Fase L1 (6mm² Cu 0,6/1kV — Preto)', categoria: 'Cabos' },
      { descricao: 'Cabo Fase L1 (16mm² Cu 0,6/1kV — Preto)', categoria: 'Cabos' },
    ])
    expect(a.especificacoes[0].valor).toBe('6')
    expect(b.especificacoes[0].valor).toBe('16')
  })

  it('categoria do BOM vira a do catálogo; fora de cabo, sem identidade (casa por descrição/apelido)', () => {
    const [d] = itensParaCasar([{ descricao: 'Disjuntor termomagnético (40A Curva C · 2P)', categoria: 'Proteções' }])
    expect(d).toEqual({ descricao: 'Disjuntor termomagnético (40A Curva C · 2P)', categoria: 'protecao_eletrica', especificacoes: [] })
  })

  it('aplica a resposta: preço e id do casado; sem casamento ou sem preço = não cadastrado', () => {
    const linhas = [{ descricao: 'A', preco_unitario: 0 }, { descricao: 'B', preco_unitario: 0 }, { descricao: 'C', preco_unitario: 0 }]
    const r = aplicarCasamento(linhas, [
      { material: { _id: 'm1', preco: 12.9 } },
      { material: null },
      { material: { _id: 'm3', preco: null } },
    ])
    expect(r[0]).toMatchObject({ descricao: 'A', preco_unitario: 12.9, material_id: 'm1', nao_cadastrado: false })
    expect(r[1]).toMatchObject({ material_id: null, nao_cadastrado: true })
    expect(r[2]).toMatchObject({ material_id: 'm3', nao_cadastrado: true, preco_unitario: 0 })
  })
})
