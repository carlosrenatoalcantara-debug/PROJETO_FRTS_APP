/**
 * Páginas compostas. Cadastro reúne Projeto + Beneficiárias (2026-11-22).
 * FV-COM-001 (2026-11-28): o comercial é UMA página — Orçamento — com
 * Necessidade, Equipamentos, Estrutura, MPPT e a antiga Cotação como seções.
 */
import { describe, it, expect } from 'vitest'
import {
  etapasRaizDoGrupo, subEtapasDe, secoesDe, paginaDaEtapa, etapaPorChave, progressoDosGrupos,
} from '../fluxo'

describe('fluxo · páginas compostas', () => {
  it('1 · Cadastro é a única raiz do grupo origem e só reúne beneficiárias', () => {
    expect(etapaPorChave('projeto').rotulo).toBe('Cadastro')
    expect(etapasRaizDoGrupo('origem').map((e) => e.chave)).toEqual(['projeto'])
    expect(secoesDe('projeto').map((e) => e.chave)).toEqual(['beneficiarias'])
  })

  it('2 · comercial: Orçamento → Proposta (com Aprovação dentro); seções fora da nav', () => {
    const raiz = etapasRaizDoGrupo('comercial').map((e) => e.chave)
    expect(raiz.slice(0, 2)).toEqual(['orcamentos', 'proposta'])
    // 2026-12-01: Aprovação e Financeiro são seções da Proposta (indicadores no cartão).
    expect(secoesDe('proposta').map((e) => e.chave)).toEqual(['aprovacao', 'financeiro'])
    expect(raiz).not.toContain('financeiro')
    expect(paginaDaEtapa('aprovacao')).toBe('proposta')
    for (const s of ['dimensionamento', 'equipamentos', 'estrutura', 'mppt', 'cotacao', 'aprovacao']) {
      expect(raiz).not.toContain(s)
    }
    expect(etapaPorChave('orcamentos').rotulo).toBe('Orçamento')
    expect(secoesDe('orcamentos').map((e) => e.chave))
      .toEqual(['dimensionamento', 'equipamentos', 'estrutura', 'mppt', 'cotacao'])
    expect(subEtapasDe('orcamentos')).toEqual([])
  })

  it('3 · rota antiga aponta para a página nova', () => {
    expect(paginaDaEtapa('dimensionamento')).toBe('orcamentos')
    expect(paginaDaEtapa('equipamentos')).toBe('orcamentos')
    expect(paginaDaEtapa('mppt')).toBe('orcamentos')
    expect(paginaDaEtapa('cotacao')).toBe('orcamentos')
    expect(paginaDaEtapa('beneficiarias')).toBe('projeto')
    expect(paginaDaEtapa('inexistente')).toBe(null)
  })

  it('4 · o grupo comercial começa pela Necessidade', () => {
    const comercial = progressoDosGrupos().find((g) => g.chave === 'comercial')
    expect(comercial.primeiraEtapa).toBe('dimensionamento')
  })
})
