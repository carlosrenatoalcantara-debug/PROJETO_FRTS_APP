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
const abrir = async () => { render(<VincularEquipamentos />); fireEvent.click(screen.getByText('Buscar equipamentos das contas')); await screen.findByText(/5 equipamentos nas contas; 3 sem cliente/) }
beforeEach(() => { api.buscarEquipamentos.mockReset().mockResolvedValue(dados); api.vincularEquipamentos.mockReset().mockResolvedValue({ novos: 2, alterados: 0, de_projeto: 0 }) })

describe('VincularEquipamentos', () => {
  it('não consulta a conta sozinho; só marca a sugestão certa; grava o que foi marcado', async () => {
    await abrir()
    expect(api.buscarEquipamentos).toHaveBeenCalledTimes(1)
    expect(screen.getByLabelText('Marcar S1').checked).toBe(true)
    expect(screen.getByLabelText('Cliente de S2').value).toBe('c2')
    expect(screen.getByLabelText('Marcar S2').checked).toBe(false)
    expect(screen.getByLabelText('Marcar S3').disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Cliente de S3'), { target: { value: 'c2' } })
    fireEvent.click(screen.getByText('Vincular 2 marcados'))
    await screen.findByText(/2 equipamentos vinculados/)
    expect(api.vincularEquipamentos).toHaveBeenCalledWith([
      { provider: 'DEYE_DIRECT', serie: 'S1', cliente_id: 'c1' }, { provider: 'DEYE_DIRECT', serie: 'S3', cliente_id: 'c2' },
    ])
  })
  it('linha escondida pelo filtro não é gravada', async () => {
    await abrir()
    fireEvent.change(screen.getByLabelText('Procurar'), { target: { value: 'usina s3' } })
    expect(screen.getByText('Vincular 0 marcados').closest('button').disabled).toBe(true)
  })
  it('vinculado: troca o cliente; o do projeto não se mexe', async () => {
    await abrir()
    fireEvent.change(screen.getByLabelText('Mostrar'), { target: { value: 'feito' } })
    expect(screen.queryByLabelText('Cliente de S5')).toBeNull()
    expect(screen.getByLabelText('Marcar S4').checked).toBe(false)
    fireEvent.change(screen.getByLabelText('Cliente de S4'), { target: { value: 'c2' } })
    fireEvent.click(screen.getByText('Vincular 1 marcado'))
    await waitFor(() => expect(api.vincularEquipamentos).toHaveBeenCalledWith([{ provider: 'DEYE_DIRECT', serie: 'S4', cliente_id: 'c2' }]))
  })
  it('lista longa: 50 por vez e só grava as que estão à vista', async () => {
    api.buscarEquipamentos.mockResolvedValue({ ...dados, equipamentos: Array.from({ length: 60 }, (_, i) => eq(`L${i}`, { sugestao: { cliente_id: 'c1', certa: true } })) })
    render(<VincularEquipamentos />)
    fireEvent.click(screen.getByText('Buscar equipamentos das contas'))
    await screen.findByText('Vincular 50 marcados')
    fireEvent.click(screen.getByText('Mostrar mais (10)'))
    expect(screen.getByText('Vincular 60 marcados')).toBeTruthy()
    expect(screen.queryByText(/Mostrar mais/)).toBeNull()
  })
  it('mostra a falha de um fabricante e o erro ao salvar', async () => {
    api.buscarEquipamentos.mockResolvedValue({ ...dados, falhas: [{ fabricante: 'Growatt', erro: 'Limite atingido.' }] })
    api.vincularEquipamentos.mockRejectedValue(new Error('Atualize a lista.'))
    await abrir()
    expect(screen.getByRole('alert').textContent).toBe('Growatt: Limite atingido.')
    fireEvent.click(screen.getByText('Vincular 1 marcado'))
    await screen.findByText('Atualize a lista.')
  })
})
