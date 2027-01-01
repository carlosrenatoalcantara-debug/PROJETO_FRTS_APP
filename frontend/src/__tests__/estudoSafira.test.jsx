import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import EstudoSafira from '../components/equipamentos/EstudoSafira'

/** Estudo por conta própria (2027-01-01): gasto à vista e limite na mão do dono. */
const BASE = { ok: true, config: { ligado: true, limite_mes: 10 }, gasto_mes: 1.25, rodando: false, fazendo: null, buscas: { usadas: 132, cota: 5000 },
  mppt: { confere: 7, indicio: 2, inconclusivo: 1, diverge: 1, faltam: 90 }, modelos: { por_ver: 4, cadastrados: 3, fila: 2, sem_ficha: 1 },
  divergem: [{ equipamento_id: 'e1', nome: 'Deye SUN-40K', diferencas: ['nº de MPPTs: ficha 3, web 4'], fonte: 'javascript:alert(1)' }], ultimo: null }
const servir = (estado = {}, resposta = {}) => { global.fetch = vi.fn((_u, op) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(op?.method ? { ok: true, ...resposta } : { ...BASE, ...estado }) })) }
const posts = () => global.fetch.mock.calls.filter(([, o]) => o?.method === 'POST').map(([u, o]) => [u, JSON.parse(o.body)])
const abrir = () => render(<MemoryRouter><EstudoSafira /></MemoryRouter>)
beforeEach(() => vi.restoreAllMocks())

describe('EstudoSafira', () => {
  it('mostra gasto, limite e divergências, sem link inseguro', async () => {
    servir(); abrir()
    expect(await screen.findByText(/R\$\s1,25 de R\$\s10,00/)).toBeTruthy()
    expect(screen.getByText(/ficha 3, web 4/)).toBeTruthy()
    expect(screen.queryByText('site')).toBeNull()
  })
  it('muda o limite e desliga', async () => {
    servir(); abrir()
    fireEvent.change(await screen.findByLabelText('Novo limite por mês'), { target: { value: '20,50' } })
    fireEvent.click(screen.getByText('Mudar limite'))
    await waitFor(() => expect(posts()).toContainEqual(['/api/safira/estudo/config', { limite_mes: '20,50' }]))
    await waitFor(() => expect(screen.getByRole('checkbox').disabled).toBe(false))
    fireEvent.click(screen.getByRole('checkbox'))
    await waitFor(() => expect(posts()).toContainEqual(['/api/safira/estudo/config', { ligado: false }]))
  })
  it('mostra a conferência do catálogo inteiro', async () => {
    servir({ catalogo: { confere: 120, sem_confirmacao: 8, diverge: 2, faltam: 370 } }); abrir()
    expect(await screen.findByText(/120 confirmados, 8 sem confirmação suficiente, 2 com diferença, 370 a conferir/)).toBeTruthy()
  })
  it('confirma a fila no Google', async () => {
    servir({ fila: { a_conferir: 12, cadastrados: 0, ficaram: 0 } }); abrir()
    fireEvent.click(await screen.findByText('Confirmar a fila no Google'))
    await waitFor(() => expect(posts()).toContainEqual(['/api/safira/estudo', { so_fila: true }]))
  })
  it('não começou: diz por quê', async () => {
    servir({}, { iniciado: false, motivo: 'Cheguei perto do limite.' }); abrir()
    fireEvent.click(await screen.findByText('Estudar agora'))
    expect(await screen.findByText('Cheguei perto do limite.')).toBeTruthy()
  })
  it('desligado: o botão não funciona', async () => {
    servir({ config: { ligado: false, limite_mes: 10 } }); abrir()
    expect((await screen.findByText('Estudar agora')).closest('button').disabled).toBe(true)
  })
})
