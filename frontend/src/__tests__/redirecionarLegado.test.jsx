import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import { OuLegado } from '../fv/RedirecionarLegado'

const Onde = () => <p data-testid="onde">{useLocation().pathname}</p>
const montar = (url) => render(
  <MemoryRouter initialEntries={[url]}>
    <Routes>
      <Route path="/projetos-fv/novo" element={<OuLegado deId="query"><p>WIZARD ANTIGO</p></OuLegado>} />
      <Route path="/projetos-fv/:id" element={<OuLegado><p>DETALHE ANTIGO</p></OuLegado>} />
      <Route path="/fv/projetos" element={<Onde />} />
      <Route path="/fv/projetos/:id" element={<Onde />} />
    </Routes>
  </MemoryRouter>,
)

describe('telas antigas de projeto FV levam ao fluxo canônico', () => {
  it('wizard com ?id= → /fv/projetos/:id', () => {
    montar('/projetos-fv/novo?id=abc123')
    expect(screen.getByTestId('onde').textContent).toBe('/fv/projetos/abc123')
  })
  it('wizard sem id → lista nova', () => {
    montar('/projetos-fv/novo')
    expect(screen.getByTestId('onde').textContent).toBe('/fv/projetos')
  })
  it('detalhes antigos → /fv/projetos/:id', () => {
    montar('/projetos-fv/abc123')
    expect(screen.getByTestId('onde').textContent).toBe('/fv/projetos/abc123')
  })
  it('?legado=1 ainda abre a tela antiga', () => {
    montar('/projetos-fv/novo?id=abc123&legado=1')
    expect(screen.getByText('WIZARD ANTIGO')).toBeTruthy()
  })
})
