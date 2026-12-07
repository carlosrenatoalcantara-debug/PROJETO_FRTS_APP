import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

vi.mock('../api/agregadosFvApi', () => ({ obterListaMaterial: vi.fn(), cadastrarMaterialDaLista: vi.fn() }))
import * as api from '../api/agregadosFvApi'
import ListaMaterial from '../componentes/ListaMaterial'

const espec = (tipo) => [{ chave: 'tipo', valor: tipo, unidade: null }]
const itens = () => ([
  { chave: 'a', grupo: 'CA', categoria: 'protecao_eletrica', descricao: 'Disjuntor 3P 25 A', unidade: 'un', quantidade: 1,
    especificacoes: espec('Disjuntor 3P 25 A'), origens: ['Sistema completo · geral'], sem_template: false, match: 'EXACT_CANONICAL',
    material: { _id: 'm1', descricao: 'Disjuntor 3P 25 A', unidade: 'un', preco: 80 } },
  { chave: 'b', grupo: 'CA', categoria: 'cabos', descricao: 'Cabo 4mm² 450/750', unidade: 'm', quantidade: null,
    especificacoes: [{ chave: 'bitola_mm2', valor: '4' }], origens: ['Ampliação · ramal L3'], sem_template: false, match: 'EXACT_CANONICAL',
    material: { _id: 'm2', descricao: 'Cabo 4mm² 1C 450/750 cobre', unidade: 'm', preco: 5 } },
  { chave: 'c', grupo: 'CA', categoria: 'protecao_eletrica', descricao: 'Disjuntor 1P 16 A', unidade: 'un', quantidade: 1,
    especificacoes: espec('Disjuntor 1P 16 A'), origens: ['Ampliação · ramal L3'], sem_template: false, match: 'NOT_FOUND', material: null },
])

beforeEach(() => { api.obterListaMaterial.mockReset(); api.cadastrarMaterialDaLista.mockReset() })

describe('ListaMaterial (Engenharia)', () => {
  it('preço do catálogo, em branco quando falta; metragem informada entra no total', async () => {
    api.obterListaMaterial.mockResolvedValue({ impedimento: null, itens: itens() })
    render(<ListaMaterial projetoId="p1" />)
    expect(await screen.findByText('Cabo 4mm² 1C 450/750 cobre')).toBeTruthy()
    expect(screen.getByLabelText('Total').textContent).toMatch(/80,00/)
    expect(screen.getByText(/2 itens sem quantidade ou preço/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Quantidade de Cabo 4mm² 450/750'), { target: { value: '10' } })
    expect(screen.getByLabelText('Total').textContent).toMatch(/130,00/)
    expect(screen.getByText(/1 item sem quantidade ou preço/)).toBeTruthy()
  })

  it('material fora do catálogo: pergunta, cadastra com o preço e recarrega', async () => {
    api.obterListaMaterial.mockResolvedValue({ impedimento: null, itens: itens() })
    api.cadastrarMaterialDaLista.mockResolvedValue({ _id: 'm3' })
    render(<ListaMaterial projetoId="p1" />)
    fireEvent.click(await screen.findByText('Não está no catálogo — cadastrar?'))
    expect(screen.getByRole('dialog', { name: 'Cadastrar Disjuntor 1P 16 A' })).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Preço de referência'), { target: { value: '22,50' } })
    fireEvent.click(screen.getByText('Cadastrar'))
    await waitFor(() => expect(api.cadastrarMaterialDaLista).toHaveBeenCalledTimes(1))
    expect(api.cadastrarMaterialDaLista.mock.calls[0][0].descricao).toBe('Disjuntor 1P 16 A')
    expect(api.cadastrarMaterialDaLista.mock.calls[0][1]).toBe('22,50')
    await waitFor(() => expect(api.obterListaMaterial).toHaveBeenCalledTimes(2))
  })

  it('impedimento do unifilar aparece no lugar da lista', async () => {
    api.obterListaMaterial.mockResolvedValue({ impedimento: { codigo: 'X', motivo: 'Ficha do módulo incompleta.' }, itens: [] })
    render(<ListaMaterial projetoId="p1" />)
    expect(await screen.findByText('Ficha do módulo incompleta.')).toBeTruthy()
  })
})
