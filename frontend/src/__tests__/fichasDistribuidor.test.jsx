import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import FichasDistribuidor from '../components/equipamentos/FichasDistribuidor'

/** Fichas da BelEnergy (2027-01-01): custo antes de ler, e a fila atualiza no fim. */
const BASE = { ok: true, disponivel: true, rodando: false, ultima: null, produtos: 139, faltam: 139, fora_da_regiao: 34, resumo: { lidas: 0, ja_tenho: 0 }, nao_entraram: [], testada: false, leva: 5, custo_da_leva: null, custo_todas: null, todas: 5 }
const servir = (...estados) => {
  let i = 0
  global.fetch = vi.fn((_u, op = {}) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(op.method ? { ok: true } : { ...BASE, ...estados[Math.min(i++, estados.length - 1)] }) }))
}
beforeEach(() => vi.restoreAllMocks())
afterEach(() => vi.useRealTimers())

describe('FichasDistribuidor', () => {
  it('primeiro o teste pequeno, avisando que custa', async () => {
    servir({})
    render(<FichasDistribuidor />)
    fireEvent.click(await screen.findByText('Testar com 5 fichas'))
    expect(screen.getByText(/usa a IA paga/)).toBeTruthy()
    expect(screen.getByText(/34 são para rede 127\/220 V/)).toBeTruthy()
    await waitFor(() => expect(global.fetch.mock.calls.some(([u, o]) => u === '/api/safira/distribuidor' && o?.method === 'POST')).toBe(true))
  })

  it('depois do teste mostra o custo da leva e do total, e o que não entrou', async () => {
    servir({ testada: true, faltam: 134, leva: 20, custo_da_leva: 1.5, todas: 100, custo_todas: 10.05, resumo: { lidas: 4, ja_tenho: 1, cadastrados: 3 }, nao_entraram: [{ sku: 'A', descricao: 'INVERSOR A', url: null, motivo: 'O produto não tem ficha no site.' }] })
    render(<FichasDistribuidor />)
    expect(await screen.findByText('Ler mais 20')).toBeTruthy()
    expect(screen.getByText(/todas, R\$\s10,05.*mais 20, R\$\s1,50/)).toBeTruthy()
    expect(screen.getByText(/3 modelos novos cadastrados/)).toBeTruthy()
    fireEvent.click(screen.getByText('Ler todas (100)'))
    await waitFor(() => expect(global.fetch.mock.calls.some(([, o]) => o?.method === 'POST' && JSON.parse(o.body).todas === true)).toBe(true))
    expect(screen.getByText('1 não entraram')).toBeTruthy()
  })

  it('terminou a leva: atualiza a fila', async () => {
    vi.useFakeTimers()
    servir({ rodando: true, ultima: { feitas: 2, total: 5 } }, { ultima: { feitas: 5, total: 5, status: 'concluida' } })
    const aoTerminar = vi.fn()
    await act(async () => { render(<FichasDistribuidor aoTerminar={aoTerminar} />) })
    expect(screen.getByRole('status').textContent).toContain('2 de 5')
    expect(screen.queryByRole('button')).toBeNull()
    await act(async () => { await vi.advanceTimersByTimeAsync(10000) })
    expect(aoTerminar).toHaveBeenCalledTimes(1)
  })

  it('site fora do ar ou tudo lido: sem botão', async () => {
    servir({ disponivel: false, produtos: 0, faltam: 0, fora_da_regiao: 0 })
    render(<FichasDistribuidor />)
    expect(await screen.findByText(/não respondeu agora/)).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })
})
