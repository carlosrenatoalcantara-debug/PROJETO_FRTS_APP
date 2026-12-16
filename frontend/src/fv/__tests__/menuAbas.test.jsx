import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'

/** Menu do projeto em abas de fichário (2026-12-05). */
vi.mock('../providers/OrcamentosProvider', () => ({ useOrcamentos: () => ({ temOrcamento: true, aprovado: { _id: 'o' } }) }))

import FluxoNav, { grupoDaRota } from '../componentes/FluxoNav'
import { progressoDosGrupos } from '../fluxo'

function Onde() { return <p data-testid="onde">{useLocation().pathname}</p> }
const montar = (rota) => render(
  <MemoryRouter initialEntries={[rota]}>
    <Routes><Route path="/fv/projetos/:id/*" element={<><FluxoNav projetoId="p1" /><Onde /></>} /></Routes>
  </MemoryRouter>)

describe('Menu em abas', () => {
  it('1 · uma linha com as seis abas, Livro caixa incluído', () => {
    montar('/fv/projetos/p1/proposta')
    expect(screen.getAllByRole('tab').map((t) => t.textContent))
      .toEqual(['Projeto', 'Comercial', 'Formalização', 'Execução', 'Entrega', 'Livro caixa'])
  })

  it('2 · abre na aba da página atual, com os sub-itens dela', () => {
    montar('/fv/projetos/p1/aprovacao')
    expect(screen.getByRole('tab', { name: 'Comercial' }).getAttribute('aria-selected')).toBe('true')
    const sub = screen.getByTestId('sub-itens')
    expect(within(sub).getByText('Orçamento')).toBeTruthy()
    expect(within(sub).getByText('Proposta').className).toMatch(/bg-slate-900/)
  })

  it('3 · clicar numa aba abre a primeira página dela e mostra os sub-itens', () => {
    montar('/fv/projetos/p1/proposta')
    fireEvent.click(screen.getByRole('tab', { name: 'Formalização' }))
    const sub = within(screen.getByTestId('sub-itens'))
    // Ordem do trabalho de quem formaliza: acordo → homologação → liberação.
    expect(sub.getAllByRole('link').map((a) => a.textContent)).toEqual(['Acordo aprovado', 'Homologação'])
    expect(sub.getByText('Homologação').getAttribute('aria-disabled')).toBe('false')
    expect(screen.getByTestId('onde').textContent).toBe('/fv/projetos/p1/baseline')
    // Comercial → Orçamento; Projeto → Cadastro; Execução → primeira disponível.
    fireEvent.click(screen.getByRole('tab', { name: 'Comercial' }))
    expect(screen.getByTestId('onde').textContent).toBe('/fv/projetos/p1/orcamentos')
    fireEvent.click(screen.getByRole('tab', { name: 'Projeto' }))
    expect(screen.getByTestId('onde').textContent).toBe('/fv/projetos/p1/projeto')
    fireEvent.click(screen.getByRole('tab', { name: 'Execução' }))
    expect(screen.getByTestId('onde').textContent).toBe('/fv/projetos/p1/engenharia')
    // Clicar na aba em que já está não troca de página.
    fireEvent.click(screen.getByRole('tab', { name: 'Execução' }))
    expect(screen.getByTestId('onde').textContent).toBe('/fv/projetos/p1/engenharia')
  })

  it('4 · aba de item único abre a página direto', () => {
    montar('/fv/projetos/p1/proposta')
    fireEvent.click(screen.getByRole('tab', { name: 'Livro caixa' }))
    expect(screen.getByTestId('onde').textContent).toBe('/fv/projetos/p1/caixa')
    expect(screen.queryByTestId('sub-itens')).toBe(null)
  })

  it('5 · menu fixo no topo', () => {
    montar('/fv/projetos/p1/proposta')
    expect(screen.getByTestId('menu-projeto').className).toMatch(/sticky -top-3 md:-top-4/)
  })

  it('6 · grupo da rota, inclusive seções', () => {
    expect(grupoDaRota('/fv/projetos/p1/dimensionamento')).toBe('comercial')
    expect(grupoDaRota('/fv/projetos/p1/caixa')).toBe('caixa')
    expect(grupoDaRota('/fv/projetos/p1/gate')).toBe('formalizacao')
    expect(grupoDaRota('/fv/projetos/p1/homologacao')).toBe('formalizacao')
    expect(grupoDaRota('/fv/projetos/p1/unifilar')).toBe('execucao')
  })

  it('7 · Execução abre no aceite, sem esperar a liberação', () => {
    const g = progressoDosGrupos({ temOrcamento: true, orcamentoAprovado: true })
    expect(g.find((x) => x.chave === 'execucao').alcancado).toBe(true)
    expect(g.find((x) => x.chave === 'formalizacao').alcancado).toBe(true)
    expect(progressoDosGrupos({ temOrcamento: true }).find((x) => x.chave === 'execucao').alcancado).toBe(false)
  })
})
