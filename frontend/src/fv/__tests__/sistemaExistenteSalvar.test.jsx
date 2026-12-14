import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

/** 14/12/2026: salvar o sistema existente digitado mandava `origem: 'manual'`, que o banco recusa. */
vi.mock('../api/agregadosFvApi', () => ({
  listarCatalogo: vi.fn((tipo) => Promise.resolve({ equipamentos: tipo === 'modulo'
    ? [{ _id: 'm1', tipo: 'modulo', fabricante: 'Jinko', modelo: 'JKM550', potencia_w: 550, especificacoes: { potencia_w: 550 } }] : [] })),
}))
import SistemaExistente, { ORIGENS_VALIDAS } from '../componentes/SistemaExistente'

describe('SistemaExistente: salvar', () => {
  it('grava com origem aceita pelo banco (original), tipo existente', async () => {
    const salvarEtapa = vi.fn().mockResolvedValue({})
    render(<SistemaExistente projeto={{ _id: 'p1', arranjos: [{ id: 'a1', tipo: 'principal', paineis: [], inversores: [] }] }} salvarEtapa={salvarEtapa} editavel />)
    fireEvent.click(screen.getByText('Informar sistema existente'))
    await waitFor(() => expect(screen.getByLabelText('Modelo do equipamento existente').querySelectorAll('option').length).toBe(2))
    fireEvent.change(screen.getByLabelText('Modelo do equipamento existente'), { target: { value: 'm1' } })
    fireEvent.change(screen.getByLabelText('Quantidade existente'), { target: { value: '20' } })
    fireEvent.click(screen.getByText('Adicionar'))
    fireEvent.click(screen.getByText('Salvar sistema existente'))
    expect(await screen.findByText(/Confirme em cada equipamento/)).toBeTruthy()
    expect(salvarEtapa).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText('Situação JKM550'), { target: { value: 'mantido' } })
    fireEvent.click(screen.getByText('Salvar sistema existente'))
    await waitFor(() => expect(salvarEtapa).toHaveBeenCalledTimes(1))
    const [etapa, { lista }] = salvarEtapa.mock.calls[0]
    expect(etapa).toBe('arranjos')
    expect(lista[0].tipo).toBe('existente')
    expect(ORIGENS_VALIDAS.has(lista[0].origem)).toBe(true)
    expect(lista[0].paineis[0].quantidade).toBe(20)
    expect(lista[0].paineis[0].situacao).toBe('mantido')
    expect(lista[1].id).toBe('a1')   // arranjo novo preservado
  })
  it('origem inválida já gravada é corrigida no próximo save', async () => {
    const salvarEtapa = vi.fn().mockResolvedValue({})
    const ex = { id: 'existente', tipo: 'existente', origem: 'manual', paineis: [{ marca: 'Jinko', modelo: 'JKM550', potencia_w: 550, quantidade: 10, situacao: 'mantido' }], inversores: [] }
    render(<SistemaExistente projeto={{ _id: 'p1', arranjos: [ex] }} salvarEtapa={salvarEtapa} editavel />)
    fireEvent.click(screen.getByText('Editar sistema existente'))
    fireEvent.click(screen.getByText('Salvar sistema existente'))
    await waitFor(() => expect(salvarEtapa).toHaveBeenCalled())
    expect(salvarEtapa.mock.calls[0][1].lista[0].origem).toBe('original')
  })
})

describe('SistemaExistente: mantido × desinstalado', () => {
  it('marca a linha como desinstalada, grava a situação e tira da soma', async () => {
    const salvarEtapa = vi.fn().mockResolvedValue({})
    const ex = { id: 'existente', tipo: 'existente', origem: 'original', paineis: [
      { marca: 'Jinko', modelo: 'JKM550', potencia_w: 550, quantidade: 20 },
      { marca: 'Canadian', modelo: 'CS340', potencia_w: 340, quantidade: 10 } ], inversores: [] }
    render(<SistemaExistente projeto={{ _id: 'p1', arranjos: [ex] }} salvarEtapa={salvarEtapa} editavel />)
    expect(screen.getByText(/30 módulo\(s\)/)).toBeTruthy()
    expect(screen.getAllByText('A confirmar').length).toBe(2)
    fireEvent.click(screen.getByText('Editar sistema existente'))
    fireEvent.change(screen.getByLabelText('Situação JKM550'), { target: { value: 'mantido' } })
    fireEvent.change(screen.getByLabelText('Situação CS340'), { target: { value: 'desinstalado' } })
    fireEvent.click(screen.getByText('Salvar sistema existente'))
    await waitFor(() => expect(salvarEtapa).toHaveBeenCalled())
    const p = salvarEtapa.mock.calls[0][1].lista[0].paineis
    expect(p.map((x) => x.situacao)).toEqual(['mantido', 'desinstalado'])
  })
  it('fora da edição mostra a etiqueta e não soma o desinstalado', () => {
    const ex = { id: 'existente', tipo: 'existente', paineis: [
      { marca: 'Jinko', modelo: 'JKM550', potencia_w: 550, quantidade: 20, situacao: 'mantido' },
      { marca: 'Canadian', modelo: 'CS340', potencia_w: 340, quantidade: 10, situacao: 'desinstalado' } ], inversores: [] }
    render(<SistemaExistente projeto={{ _id: 'p1', arranjos: [ex] }} />)
    expect(screen.getByText(/20 módulo\(s\)/)).toBeTruthy()
    expect(screen.getByText('Desinstalado')).toBeTruthy()
    expect(screen.getByText('Continua instalado')).toBeTruthy()
  })
})
