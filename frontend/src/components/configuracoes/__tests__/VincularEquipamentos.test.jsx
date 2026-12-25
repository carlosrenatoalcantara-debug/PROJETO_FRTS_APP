import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const api = vi.hoisted(() => ({ buscarEquipamentos: vi.fn(), vincularEquipamentos: vi.fn() }))
vi.mock('../../../services/ei360Api', () => api)
import VincularEquipamentos from '../VincularEquipamentos'

const eq = (serie, extra = {}) => ({ provider: 'DEYE_DIRECT', fabricante: 'Deye', serie, tipo: 'inversor', usina: `Usina ${serie}`, cliente_id: null, vinculado: false, de_projeto: false, sugestao: null, ...extra })
const dados = {
  falhas: [],
  clientes: [{ id: 'c1', nome: 'Ana Fictícia', cidade: 'Natal' }, { id: 'c2', nome: 'Beto Fictício', cidade: '' }],
  equipamentos: [
    eq('S1', { sugestao: { cliente_id: 'c1', certa: true } }),
    eq('S2', { sugestao: { cliente_id: 'c2', certa: false } }),
    eq('S3'),
    eq('S4', { vinculado: true, cliente_id: 'c1' }),
    eq('S5', { vinculado: true, cliente_id: 'c2', de_projeto: true }),
  ],
}
const abrir = async () => { render(<VincularEquipamentos />); fireEvent.click(screen.getByText('Buscar equipamentos das contas')); await screen.findByText(/5 equipamentos nas contas; 3 usinas sem cliente/) }
beforeEach(() => { api.buscarEquipamentos.mockReset().mockResolvedValue(dados); api.vincularEquipamentos.mockReset().mockResolvedValue({ novos: 2, alterados: 0, de_projeto: 0 }) })

describe('VincularEquipamentos', () => {
  it('não consulta a conta sozinho; só marca a sugestão certa; grava o que foi marcado', async () => {
    await abrir()
    expect(api.buscarEquipamentos).toHaveBeenCalledTimes(1)
    expect(screen.getByLabelText('Marcar Usina S1').checked).toBe(true)
    expect(screen.getByLabelText('Cliente de Usina S2').value).toBe('c2')
    expect(screen.getByLabelText('Marcar Usina S2').checked).toBe(false)
    expect(screen.getByLabelText('Marcar Usina S3').disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Cliente de Usina S3'), { target: { value: 'c2' } })
    fireEvent.click(screen.getByText('Vincular 2 usinas marcadas'))
    await screen.findByText(/2 equipamentos vinculados/)
    expect(api.vincularEquipamentos).toHaveBeenCalledWith([
      { provider: 'DEYE_DIRECT', serie: 'S1', cliente_id: 'c1' }, { provider: 'DEYE_DIRECT', serie: 'S3', cliente_id: 'c2' },
    ])
  })
  it('uma linha por usina: o cliente vale para todos os inversores dela', async () => {
    const u = (serie, extra) => eq(serie, { usina: 'Usina Um', usina_id: '1', ...extra })
    api.buscarEquipamentos.mockResolvedValue({ ...dados, equipamentos: [
      u('M1', { tipo: 'microinversor' }), u('M2', { tipo: 'microinversor' }), u('M3', { tipo: 'microinversor' }), u('M4'),
      u('V1', { vinculado: true, cliente_id: 'c1' }), u('P1', { vinculado: true, cliente_id: 'c1', de_projeto: true }),
      eq('G1', { provider: 'GROWATT_DIRECT', fabricante: 'Growatt', usina: '' }), eq('G2', { provider: 'GROWATT_DIRECT', fabricante: 'Growatt', usina: '' }),
    ] })
    render(<VincularEquipamentos />)
    fireEvent.click(screen.getByText('Buscar equipamentos das contas'))
    await screen.findByText(/8 equipamentos nas contas; 3 usinas sem cliente/)
    expect(screen.getByText(/3 microinversores e 1 inversor/).textContent).toContain('e mais 1')
    fireEvent.change(screen.getByLabelText('Cliente de Usina Um'), { target: { value: 'c2' } })
    fireEvent.change(screen.getByLabelText('Procurar'), { target: { value: 'm4' } })
    fireEvent.click(screen.getByText('Vincular 1 usina marcada'))
    await waitFor(() => expect(api.vincularEquipamentos).toHaveBeenCalledWith(['M1', 'M2', 'M3', 'M4'].map((serie) => ({ provider: 'DEYE_DIRECT', serie, cliente_id: 'c2' }))))
  })
  it('linha escondida pelo filtro não é gravada', async () => {
    await abrir()
    fireEvent.change(screen.getByLabelText('Procurar'), { target: { value: 'usina s3' } })
    expect(screen.getByText('Vincular 0 usinas marcadas').closest('button').disabled).toBe(true)
  })
  it('vinculado: troca o cliente; o do projeto não se mexe', async () => {
    await abrir()
    fireEvent.change(screen.getByLabelText('Mostrar'), { target: { value: 'feito' } })
    expect(screen.queryByLabelText('Cliente de Usina S5')).toBeNull()
    expect(screen.getByLabelText('Marcar Usina S4').checked).toBe(false)
    fireEvent.change(screen.getByLabelText('Cliente de Usina S4'), { target: { value: 'c2' } })
    fireEvent.click(screen.getByText('Vincular 1 usina marcada'))
    await waitFor(() => expect(api.vincularEquipamentos).toHaveBeenCalledWith([{ provider: 'DEYE_DIRECT', serie: 'S4', cliente_id: 'c2' }]))
  })
  it('lista longa: 50 por vez e só grava as que estão à vista', async () => {
    api.buscarEquipamentos.mockResolvedValue({ ...dados, equipamentos: Array.from({ length: 60 }, (_, i) => eq(`L${i}`, { sugestao: { cliente_id: 'c1', certa: true } })) })
    render(<VincularEquipamentos />)
    fireEvent.click(screen.getByText('Buscar equipamentos das contas'))
    await screen.findByText('Vincular 50 usinas marcadas')
    fireEvent.click(screen.getByText('Mostrar mais (10)'))
    expect(screen.getByText('Vincular 60 usinas marcadas')).toBeTruthy()
    expect(screen.queryByText(/Mostrar mais/)).toBeNull()
  })
  it('mostra a falha de um fabricante e o erro ao salvar', async () => {
    api.buscarEquipamentos.mockResolvedValue({ ...dados, falhas: [{ fabricante: 'Growatt', erro: 'Limite atingido.' }] })
    api.vincularEquipamentos.mockRejectedValue(new Error('Atualize a lista.'))
    await abrir()
    expect(screen.getByRole('alert').textContent).toBe('Growatt: Limite atingido.')
    fireEvent.click(screen.getByText('Vincular 1 usina marcada'))
    await screen.findByText('Atualize a lista.')
  })
})
