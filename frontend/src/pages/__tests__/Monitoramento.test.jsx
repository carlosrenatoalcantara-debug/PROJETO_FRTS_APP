import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const api = vi.hoisted(() => ({ buscarGeracao: vi.fn() }))
vi.mock('../../services/ei360Api', () => api)
import Monitoramento from '../Monitoramento'
import { topoDoEixo } from '../../components/monitoramento/GeracaoDiaria'

const inv = (serie, estado = 'ok', extra = {}) => ({ id: serie, serie, tipo: 'inversor', fabricante: 'Deye', estado, dia_kwh: 5, mes_kwh: 50, ultima_leitura: '2026-12-25', ultima_geracao: '2026-12-25', ...extra })
const usina = (id, cliente_id, cliente, extra = {}) => ({ id, cliente_id, cliente, usina: `Usina ${id}`, fabricantes: ['Deye'], dia_kwh: 10, mes_kwh: 100.5, parados: 0, sem_leitura: 0, dias: { '2026-12-24': { kwh: 4, lidos: 1 }, '2026-12-25': { kwh: 10, lidos: 2 } }, equipamentos: [inv(`${id}-1`), inv(`${id}-2`)], ...extra })
const dados = {
  mes: '2026-12', dia: '2026-12-25', ultimo_dia: '2026-12-25', contas: [{ fabricante: 'Deye', ultima_coleta: '2026-12-26T10:30:00Z', erro: null, atrasada: false }],
  usinas: [usina('A', 'c1', 'Ana Fictícia'), usina('B', 'c1', 'Ana Fictícia'),
    usina('C', 'c2', 'Beto Fictício', { dia_kwh: null, mes_kwh: 20, parados: 1, equipamentos: [inv('C-1', 'sem_dados', { ultima_leitura: '2026-12-10' })] })],
}
const abrir = async (d = dados) => { api.buscarGeracao.mockResolvedValue(d); render(<MemoryRouter><Monitoramento /></MemoryRouter>); await waitFor(() => expect(screen.queryByText('Carregando…')).toBeNull()) }
beforeEach(() => { api.buscarGeracao.mockReset() })

describe('Monitoramento', () => {
  it('mostra os totais, o dia sem leitura como traço e a parada com a data', async () => {
    await abrir()
    expect(screen.getByText('Energia em 25/12/2026').nextSibling.textContent).toBe('20,0 kWh')
    expect(screen.getByText('221,0 kWh')).toBeTruthy()
    const c = screen.getByText('Beto Fictício').closest('button')
    expect(c.textContent).toContain('—')
    expect(c.textContent).toContain('Sem dados desde 10/12/2026')
    expect(screen.getByText('Usinas com inversor parado').nextSibling.textContent).toBe('1')
  })
  it('nunca lido não é parada: pede para conferir a série', async () => {
    await abrir({ ...dados, usinas: [usina('N', 'c3', 'Caio Fictício', { dia_kwh: null, mes_kwh: null, dias: {}, sem_leitura: 1, equipamentos: [inv('N-1', 'nunca_leu', { serie_da_conta: false })] })] })
    expect(screen.getByText('Usinas com inversor parado').nextSibling.textContent).toBe('0')
    expect(screen.getByText('Usinas com inversor sem leitura').nextSibling.textContent).toBe('1')
    fireEvent.click(screen.getByLabelText('Só com problema'))
    expect(screen.getByText('Sem leitura; confira o número de série')).toBeTruthy()
  })
  it('agrupa por cliente somando as usinas', async () => {
    await abrir()
    fireEvent.change(screen.getByLabelText('Agrupar por'), { target: { value: 'cliente' } })
    const ana = screen.getByText('Ana Fictícia').closest('button')
    expect(ana.textContent).toContain('2 usinas')
    expect(ana.textContent).toContain('201,0 kWh')
    fireEvent.click(ana)
    expect(screen.getByLabelText('25/12/2026: 20,0 kWh')).toBeTruthy()
  })
  it('abre a usina: dias, dia incompleto e inversores', async () => {
    await abrir()
    fireEvent.click(screen.getAllByText('Ana Fictícia')[0])
    fireEvent.focus(screen.getByLabelText('24/12/2026: 4,0 kWh (1 de 2 inversores)'))
    expect(screen.getByText(/em 24\/12\/2026/)).toBeTruthy()
    expect(screen.getByLabelText('01/12/2026: sem leitura')).toBeTruthy()
    expect(within(screen.getAllByRole('table').at(-1)).getByText('A-2')).toBeTruthy()
  })
  it('filtra paradas e procura por série', async () => {
    await abrir()
    fireEvent.click(screen.getByLabelText('Só com problema'))
    expect(screen.queryByText('Ana Fictícia')).toBeNull()
    fireEvent.click(screen.getByLabelText('Só com problema'))
    fireEvent.change(screen.getByLabelText('Procurar'), { target: { value: 'b-2' } })
    expect(screen.getAllByText('Ana Fictícia')).toHaveLength(1)
    expect(screen.getByText(/Usina B/)).toBeTruthy()
  })
  it('troca de mês consulta de novo; sem usina ensina a vincular; erro permite repetir', async () => {
    await abrir()
    api.buscarGeracao.mockResolvedValue({ ...dados, usinas: [] })
    fireEvent.change(screen.getByLabelText('Mês'), { target: { value: '2026-11' } })
    expect((await screen.findByText('Configurações → Monitoramento')).getAttribute('href')).toBe('/configuracoes?aba=monitoramento')
    expect(api.buscarGeracao).toHaveBeenLastCalledWith('2026-11')
    api.buscarGeracao.mockRejectedValue(new Error('Falhou.'))
    fireEvent.change(screen.getByLabelText('Mês'), { target: { value: '2026-10' } })
    expect((await screen.findByRole('alert')).textContent).toContain('Falhou.')
  })
  it('avisa coleta atrasada', async () => {
    await abrir({ ...dados, contas: [{ fabricante: 'Deye', ultima_coleta: '2026-12-20T10:30:00Z', erro: 'Limite.', atrasada: true }] })
    expect(screen.getByRole('alert').textContent).toMatch(/Deye: última coleta em 20\/12\/2026.*Limite\./)
  })
  it('eixo termina em número redondo', () => {
    expect([0, 3, 10, 12, 480].map(topoDoEixo)).toEqual([1, 5, 10, 20, 500])
  })
})
