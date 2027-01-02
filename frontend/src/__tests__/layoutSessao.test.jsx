import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'

/**
 * 2026-12-08 — painel sem sessão abria e cada tela mostrava "Erro ao carregar
 * clientes" (API 401). Agora vai ao login e volta para a mesma tela.
 */
vi.mock('../components/layout/Sidebar', () => ({ default: () => <nav>menu</nav> }))
vi.mock('../components/layout/Header', () => ({ default: () => <header>topo</header> }))
vi.mock('../components/AssisteIA', () => ({ default: () => null }))

const auth = { token: null, loading: false, login: vi.fn(), logout: vi.fn(), user: null }
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth }))

import Layout from '../components/layout/Layout'
import Login from '../pages/Login'

function Onde() { const l = useLocation(); return <p data-testid="onde">{l.pathname + l.search}</p> }
const montar = (inicio) => render(
  <MemoryRouter initialEntries={[inicio]}>
    <Routes>
      <Route path="/login" element={<><Login /><Onde /></>} />
      <Route path="/" element={<Layout />}>
        <Route path="clientes" element={<p>tela clientes</p>} />
        <Route path="dashboard" element={<p>tela dashboard</p>} />
      </Route>
    </Routes>
  </MemoryRouter>,
)

beforeEach(() => {
  Object.assign(auth, { token: null, loading: false })
  auth.login.mockReset()
  localStorage.clear()
})

describe('Painel exige sessão', () => {
  it('sem sessão: vai ao login guardando a tela pedida', async () => {
    montar('/clientes?x=1')
    expect((await screen.findByTestId('onde')).textContent).toBe('/login?volta=%2Fclientes%3Fx%3D1')
    expect(screen.queryByText('tela clientes')).toBeNull()
  })

  it('verificando a sessão: não pisca o login', () => {
    auth.loading = true
    montar('/clientes')
    expect(screen.getByText('Carregando…')).toBeTruthy()
    expect(screen.queryByTestId('onde')).toBeNull()
  })

  it('com sessão: abre a tela', () => {
    auth.token = 'tok'
    montar('/clientes')
    expect(screen.getByText('tela clientes')).toBeTruthy()
  })

  it('login avisa o AuthContext e volta para a tela pedida', async () => {
    global.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ accessToken: 'novo', refreshToken: 'r', user: { nome: 'X' } }) }))
    auth.login.mockImplementation((t) => { auth.token = t })
    montar('/login?volta=%2Fclientes')
    fireEvent.change(document.querySelector('input[type="email"]'), { target: { value: 'a@teste.invalid' } })
    fireEvent.change(document.querySelector('input[type="password"]'), { target: { value: 'x' } })
    fireEvent.submit(document.querySelector('form'))
    await waitFor(() => expect(screen.getByText('tela clientes')).toBeTruthy())
    expect(auth.login).toHaveBeenCalledWith('novo', { nome: 'X' })
  })

  it.each(['%2F%2Fsite-malicioso.example', '%2F%5Csite-malicioso.example', '%2F%09%2Fsite-malicioso.example'])('volta para fora do sistema é ignorada: %s', async (volta) => {
    global.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ accessToken: 'novo', user: {} }) }))
    auth.login.mockImplementation((t) => { auth.token = t })
    montar(`/login?volta=${volta}`)
    fireEvent.change(document.querySelector('input[type="email"]'), { target: { value: 'a@teste.invalid' } })
    fireEvent.change(document.querySelector('input[type="password"]'), { target: { value: 'x' } })
    fireEvent.submit(document.querySelector('form'))
    await waitFor(() => expect(screen.getByText('tela dashboard')).toBeTruthy())
  })
})
