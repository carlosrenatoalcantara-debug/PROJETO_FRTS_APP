import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'

/** Menu do projeto em abas de fichário (2026-12-05). */
vi.mock('../providers/OrcamentosProvider', () => ({ useOrcamentos: () => ({ temOrcamento: true, aprovado: { _id: 'o' } }) }))
vi.mock('../providers/ContratoProvider', () => ({ useContrato: () => ({ liberadaPara: () => true }) }))

import FluxoNav, { grupoDaRota } from '../componentes/FluxoNav'

function Onde() { return <p data-testid="onde">{useLocation().pathname}</p> }
const montar = (rota) => render(
  <MemoryRouter initialEntries={[rota]}>
    <Routes><Route path="/fv/projetos/:id/*" element={<><FluxoNav projetoId="p1" /><Onde /></>} /></Routes>
  </MemoryRouter>)

describe('Menu em abas', () => {
  it('1 · uma linha com as seis abas, Livro caixa incluído', () => {
    montar('/fv/projetos/p1/proposta')
    expect(screen.getAllByRole('tab').map((t) => t.textContent))
      .toEqual(['Projeto', 'Comercial', 'Contrato', 'Execução', 'Entrega', 'Livro caixa'])
  })

  it('2 · abre na aba da página atual, com os sub-itens dela', () => {
    montar('/fv/projetos/p1/aprovacao')
    expect(screen.getByRole('tab', { name: 'Comercial' }).getAttribute('aria-selected')).toBe('true')
    const sub = screen.getByTestId('sub-itens')
    expect(within(sub).getByText('Orçamento')).toBeTruthy()
    expect(within(sub).getByText('Proposta').className).toMatch(/bg-slate-900/)
  })

  it('3 · clicar numa aba de vários itens só mostra os sub-itens; não navega', () => {
    montar('/fv/projetos/p1/proposta')
    fireEvent.click(screen.getByRole('tab', { name: 'Contrato' }))
    expect(within(screen.getByTestId('sub-itens')).getByText('Baseline')).toBeTruthy()
    expect(screen.getByTestId('onde').textContent).toBe('/fv/projetos/p1/proposta')
  })

  it('4 · aba de item único abre a página direto', () => {
    montar('/fv/projetos/p1/proposta')
    fireEvent.click(screen.getByRole('tab', { name: 'Livro caixa' }))
    expect(screen.getByTestId('onde').textContent).toBe('/fv/projetos/p1/caixa')
    expect(screen.queryByTestId('sub-itens')).toBe(null)
  })

  it('5 · menu fixo no topo', () => {
    montar('/fv/projetos/p1/proposta')
    expect(screen.getByTestId('menu-projeto').className).toMatch(/sticky -top-6/)
  })

  it('6 · grupo da rota, inclusive seções', () => {
    expect(grupoDaRota('/fv/projetos/p1/dimensionamento')).toBe('comercial')
    expect(grupoDaRota('/fv/projetos/p1/caixa')).toBe('caixa')
    expect(grupoDaRota('/fv/projetos/p1/gate')).toBe('contrato')
  })
})
