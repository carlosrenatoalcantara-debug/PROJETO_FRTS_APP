import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import SinoNotificacoes from '../components/layout/SinoNotificacoes'
import NotificacoesConfig from '../components/configuracoes/NotificacoesConfig'

function resposta(corpo, status = 200) {
  return Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(corpo) })
}

describe('Sino de notificações', () => {
  let chamadas
  beforeEach(() => {
    chamadas = []
    vi.stubGlobal('fetch', vi.fn((url, opts = {}) => {
      chamadas.push([url, opts.method || 'GET'])
      if (String(url).startsWith('/api/notificacoes?')) {
        return resposta({ nao_lidas: 1, itens: [
          { _id: 'n1', titulo: 'Cliente abriu a proposta', mensagem: 'Cliente X — Hagiv', link: '/fv/projetos/p1/proposta', lida: false, createdAt: new Date().toISOString() },
          { _id: 'n2', titulo: 'Cliente voltou à proposta', mensagem: 'Outro', link: '/fv/projetos/p2/proposta', lida: true, createdAt: new Date().toISOString() },
        ] })
      }
      return resposta({ sucesso: true })
    }))
  })
  afterEach(() => vi.unstubAllGlobals())

  function montar() {
    return render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<SinoNotificacoes />} />
          <Route path="/fv/projetos/:id/proposta" element={<p>Página da proposta</p>} />
        </Routes>
      </MemoryRouter>,
    )
  }

  it('mostra o contador de não lidas', async () => {
    montar()
    expect((await screen.findByTestId('sino-contador')).textContent).toBe('1')
    expect(screen.getByTestId('sino').getAttribute('aria-label')).toBe('Notificações: 1 não lida(s)')
  })

  it('abre a lista, marca como lida e vai ao projeto', async () => {
    montar()
    await screen.findByTestId('sino-contador')
    fireEvent.click(screen.getByTestId('sino'))
    fireEvent.click(await screen.findByText('Cliente abriu a proposta'))
    expect(await screen.findByText('Página da proposta')).toBeTruthy()
    expect(chamadas).toContainEqual(['/api/notificacoes/n1/lida', 'POST'])
  })

  it('marcar todas como lidas zera o contador', async () => {
    montar()
    await screen.findByTestId('sino-contador')
    fireEvent.click(screen.getByTestId('sino'))
    fireEvent.click(screen.getByText('Marcar todas como lidas'))
    await waitFor(() => expect(screen.queryByTestId('sino-contador')).toBeNull())
    expect(chamadas).toContainEqual(['/api/notificacoes/lidas', 'POST'])
  })

  it('falha da API não quebra o topo', async () => {
    vi.stubGlobal('fetch', vi.fn(() => resposta({ erro: 'x' }, 401)))
    montar()
    fireEvent.click(screen.getByTestId('sino'))
    expect(await screen.findByText('Não foi possível carregar os avisos.')).toBeTruthy()
  })
})

describe('Configurações → Notificações', () => {
  let corpoPut
  beforeEach(() => {
    corpoPut = null
    vi.stubGlobal('fetch', vi.fn((url, opts = {}) => {
      if (url === '/api/empresa' && opts.method === 'PUT') { corpoPut = JSON.parse(opts.body); return resposta({ sucesso: true }) }
      if (url === '/api/empresa') return resposta({ config: {} })
      if (String(url).startsWith('/api/gestao/usuarios')) {
        return resposta({ itens: [{ _id: 'u1', nome: 'Ana Vendedora', perfil: 'comercial' }, { _id: 'u2', nome: 'Inativo', ativo: false }] })
      }
      return resposta({})
    }))
  })
  afterEach(() => vi.unstubAllGlobals())

  it('padrão é o vendedor do projeto', async () => {
    render(<NotificacoesConfig />)
    const r = await screen.findByLabelText(/Vendedor do projeto/)
    expect(r.checked).toBe(true)
  })

  it('pessoas escolhidas exige ao menos uma e grava os ids', async () => {
    render(<NotificacoesConfig />)
    fireEvent.click(await screen.findByLabelText(/Pessoas escolhidas/))
    expect(screen.getByText('Escolha ao menos uma pessoa.')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Salvar/ }).disabled).toBe(true)
    fireEvent.click(await screen.findByLabelText(/Ana Vendedora/))
    expect(screen.queryByText('Inativo')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Salvar/ }))
    await screen.findByText('Salvo.')
    expect(corpoPut).toEqual({ notificacoes: { proposta_visualizada: { ativo: true, modo: 'usuarios', usuarios: ['u1'] } } })
  })
})
