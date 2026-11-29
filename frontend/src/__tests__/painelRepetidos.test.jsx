import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import PainelRepetidos from '../components/equipamentos/PainelRepetidos'

/** Pedido de 2026-11-29: o AE aponta repetidos/erro de digitação e sugere remoção — nunca apaga sozinho. */
const GRUPO = {
  relacao: 'provavel_digitacao', manter: 'old',
  itens: [
    { _id: 'old', fabricante: 'Deye', modelo: 'SUN2000G3-US-220', completude: 12, tem_ficha: true, em_uso: 1, sugestao: 'manter' },
    { _id: 'new', fabricante: 'Não especificado no documento', modelo: 'SUN2000 G3-US-220', fabricante_ausente: true, completude: 30, em_uso: 0, sugestao: 'remover' },
    { _id: 'g', fabricante: 'Deye', modelo: 'SUN2000G-US-220', completude: 9, em_uso: 2, sugestao: 'trocar_nos_projetos' },
  ],
}
const resposta = (corpo) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(corpo) })

beforeEach(() => { global.fetch = vi.fn() })

describe('PainelRepetidos', () => {
  it('lista o grupo, sugere remover só quem não está em uso e não apaga nada sozinho', async () => {
    fetch.mockReturnValueOnce(resposta({ ok: true, grupos: [GRUPO] }))
    const aoRemover = vi.fn(); const aoEditar = vi.fn()
    render(<PainelRepetidos aoRemover={aoRemover} aoEditar={aoEditar} />)
    fireEvent.click(screen.getByRole('button', { name: /Verificar repetidos/ }))
    expect(await screen.findByText(/Provável erro de digitação/)).toBeTruthy()
    expect(fetch.mock.calls[0][0]).toBe('/api/equipamentos/repetidos?tipo=inversor')
    expect(screen.getByText(/fabricante ausente \(Não especificado/)).toBeTruthy()
    expect(screen.getByText(/troque nos projetos antes/)).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'remover' })).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'remover' }))
    expect(aoRemover).toHaveBeenCalledWith(expect.objectContaining({ _id: 'new' }))
    fireEvent.click(screen.getByRole('button', { name: 'editar / ficha' }))
    expect(aoEditar).toHaveBeenCalledWith('old')
    expect(fetch).toHaveBeenCalledTimes(1)   // nenhum DELETE daqui
  })

  it('sem repetidos: diz que está limpo', async () => {
    fetch.mockReturnValueOnce(resposta({ ok: true, grupos: [] }))
    render(<PainelRepetidos />)
    fireEvent.click(screen.getByRole('button', { name: /Verificar repetidos/ }))
    expect(await screen.findByText('Nenhum repetido encontrado.')).toBeTruthy()
  })
})
