import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Outlet } from 'react-router-dom'
import App from '../App'

// O Layout real exige sessão e chama a API; aqui só importa que a página
// apareça dentro dele.
vi.mock('../components/layout/Layout', () => ({
  default: () => <div data-testid="layout"><Outlet /></div>,
}))

const montar = (url) => render(
  <MemoryRouter initialEntries={[url]}>
    <App />
  </MemoryRouter>,
)

describe('endereço inexistente', () => {
  it('mostra "Página não encontrada" dentro do layout, com link para o início', async () => {
    montar('/rota-que-nao-existe')
    const titulo = await screen.findByText('Página não encontrada')
    expect(screen.getByTestId('layout').contains(titulo)).toBe(true)
    expect(screen.getByText('/rota-que-nao-existe')).toBeTruthy()
    const link = screen.getByRole('link', { name: 'Voltar ao início' })
    expect(link.getAttribute('href')).toBe('/')
  })

  it('subcaminho inexistente também cai na página', async () => {
    montar('/clientes/abc/xyz')
    expect(await screen.findByText('Página não encontrada')).toBeTruthy()
  })
})
