import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import ClienteGerenciamento from '../pages/ClienteGerenciamento'

/** Ficha do cliente (2026-12-22): projeto FV criado por engano vai para a lixeira daqui. */
const resp = (corpo, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(corpo) })

describe('ClienteGerenciamento — lixeira do projeto FV', () => {
  it('confirma na página e manda para a lixeira (soft delete)', async () => {
    global.fetch = vi.fn((url, op = {}) => {
      if (op.method === 'DELETE') return resp({ sucesso: true, soft: true })
      if (url.includes('/api/projetos-fv/cliente/')) return resp([
        { _id: 'a1', nome: 'Ampliação - Sistema FV novo kWp', createdAt: '2026-12-06T10:00:00Z', status: 'rascunho' },
        { _id: 'o1', nome: 'Sistema FV novo kWp', createdAt: '2026-11-15T10:00:00Z', status: 'rascunho' },
      ])
      if (url.includes('/api/projetos-ev/cliente/')) return resp([])
      if (url.includes('/api/clientes/c1')) return resp({ _id: 'c1', nome: 'Cliente Teste' })
      return resp([])
    })
    render(<MemoryRouter initialEntries={['/clientes/c1']}><Routes><Route path="/clientes/:clienteId" element={<ClienteGerenciamento />} /></Routes></MemoryRouter>)
    fireEvent.click(await screen.findByRole('button', { name: 'Mover Ampliação - Sistema FV novo kWp para a lixeira' }))
    const dialogo = await screen.findByRole('dialog', { name: 'Mover projeto para a lixeira' })
    expect(dialogo.textContent).toMatch(/Dá para restaurar/)
    expect(global.fetch.mock.calls.some(([, o]) => o?.method === 'DELETE')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Mover para a lixeira' }))
    await waitFor(() => expect(screen.queryByText('Ampliação - Sistema FV novo kWp')).toBeNull())
    const del = global.fetch.mock.calls.find(([, o]) => o?.method === 'DELETE')
    expect(del[0]).toBe('/api/projetos-fv/a1')
    expect(screen.getByText('Sistema FV novo kWp')).toBeTruthy()
  })
})
