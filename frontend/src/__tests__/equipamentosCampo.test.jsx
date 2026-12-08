import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import EquipamentosCampo from '../components/campo/EquipamentosCampo'

/** Unifilar de campo (2026-12-07): tocar no equipamento e registrar série/datalogger/senha. */
const EQS = [
  { _id: 'a1', codigo: 'INV-01', tipo: 'inversor', fabricante: 'Fictícia', modelo: 'INV-5K', arranjo_id: 'arr-1', numero_serie: null, logger_id: null, senha_definida: false },
  { _id: 'a2', codigo: 'MIC-01', tipo: 'microinversor', fabricante: 'Fictícia', modelo: 'MIC-2000', arranjo_id: 'arr-1', numero_serie: 'SN9', logger_id: 'DTU1', senha_definida: true },
]
const resp = (corpo, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(corpo) })

beforeEach(() => {
  global.fetch = vi.fn((url, op = {}) => {
    if (url === '/api/publico/campo/tok/equipamentos') return resp({ sucesso: true, equipamentos: EQS })
    if (url === '/api/publico/campo/tok/equipamentos/a1' && op.method === 'POST') {
      const b = JSON.parse(op.body)
      if (b.numero_serie === 'DUP') return resp({ erro: 'O número DUP já foi lido em outro equipamento desta obra.' }, 409)
      return resp({ sucesso: true, equipamento: { ...EQS[0], numero_serie: b.numero_serie, logger_id: b.logger_id, senha_definida: !!b.senha } })
    }
    return resp({ erro: 'inesperado' }, 500)
  })
})

describe('EquipamentosCampo', () => {
  it('mostra os conversores e quantos já têm número de série', async () => {
    render(<EquipamentosCampo token="tok" />)
    expect(await screen.findByLabelText('Registrar INV-01')).toBeTruthy()
    expect(screen.getByText(/1 de 2/)).toBeTruthy()
    expect(screen.getByText(/senha ✓/)).toBeTruthy()
  })

  it('registra série, datalogger e senha; a senha não volta para a tela', async () => {
    render(<EquipamentosCampo token="tok" />)
    fireEvent.click(await screen.findByLabelText('Registrar INV-01'))
    fireEvent.change(screen.getByLabelText('Número de série'), { target: { value: 'SN123' } })
    fireEvent.change(screen.getByLabelText('Número do datalogger'), { target: { value: 'LG7' } })
    fireEvent.change(screen.getByLabelText('Senha do datalogger'), { target: { value: 'segredo' } })
    fireEvent.click(screen.getByText('Salvar'))
    await waitFor(() => expect(screen.getByText(/2 de 2/)).toBeTruthy())
    const chamada = global.fetch.mock.calls.find(([u]) => u.endsWith('/a1'))
    expect(JSON.parse(chamada[1].body)).toEqual({ numero_serie: 'SN123', logger_id: 'LG7', codigo: 'INV-01', senha: 'segredo' })
    expect(screen.queryByText(/segredo/)).toBeNull()
  })

  it('senha em branco não é enviada (não apaga a registrada)', async () => {
    render(<EquipamentosCampo token="tok" />)
    fireEvent.click(await screen.findByLabelText('Registrar INV-01'))
    fireEvent.change(screen.getByLabelText('Número de série'), { target: { value: 'SN5' } })
    fireEvent.click(screen.getByText('Salvar'))
    await waitFor(() => expect(global.fetch.mock.calls.some(([u]) => u.endsWith('/a1'))).toBe(true))
    const corpo = JSON.parse(global.fetch.mock.calls.find(([u]) => u.endsWith('/a1'))[1].body)
    expect('senha' in corpo).toBe(false)
  })

  it('número repetido: mostra a recusa do servidor', async () => {
    render(<EquipamentosCampo token="tok" />)
    fireEvent.click(await screen.findByLabelText('Registrar INV-01'))
    fireEvent.change(screen.getByLabelText('Número de série'), { target: { value: 'DUP' } })
    fireEvent.click(screen.getByText('Salvar'))
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toMatch(/desta obra/)
  })
})
