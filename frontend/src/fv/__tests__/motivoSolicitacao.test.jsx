import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

vi.mock('../api/agregadosFvApi', () => ({
  obterFolhaHomologacao: vi.fn(), obterPastaClienteHomologacao: vi.fn().mockResolvedValue({ ok: false, faltando: ['cpf_cnpj'] }), salvarFolhaHomologacao: vi.fn(), listarCatalogo: vi.fn(),
}))
import * as api from '../api/agregadosFvApi'
import MotivoSolicitacao from '../componentes/MotivoSolicitacao'
import { daArranjos, arranjoEditavel, outrosArranjos } from '../composicao'

const MOTIVOS = [
  { chave: 'ligacao_nova', rotulo: '1. Ligação Nova', ajuda: 'sem ligação' },
  { chave: 'modificacao_projeto', rotulo: '3. Modificação do Projeto MMGD (Existente)', ajuda: 'usina existente' },
]
const folha = (x = {}) => ({ motivo: null, motivo_sugerido: 'ligacao_nova', motivos: MOTIVOS, ...x })
const existente = { id: 'e1', tipo: 'existente', somente_leitura: true,
  paineis: [{ marca: 'Ronma', modelo: 'RM-620', potencia_w: 620, quantidade: 16 }],
  inversores: [{ marca: 'NEP', modelo: 'BDM-2000', potencia_kw: 2, quantidade: 4 }] }
const ampliacao = { id: 'a1', tipo: 'ampliacao', somente_leitura: false, paineis: [{ modelo: 'NOVO', quantidade: 4 }], inversores: [] }

beforeEach(() => { Object.values(api).forEach((f) => f.mockReset()); api.obterPastaClienteHomologacao.mockResolvedValue({ ok: false, faltando: ['cpf_cnpj'] }) })

describe('MotivoSolicitacao (Projeto)', () => {
  it('grava o motivo pela rota da folha', async () => {
    api.obterFolhaHomologacao.mockResolvedValue(folha())
    api.salvarFolhaHomologacao.mockResolvedValue(folha({ motivo: 'ligacao_nova' }))
    render(<MotivoSolicitacao projeto={{ _id: 'p1', arranjos: [] }} salvarEtapa={vi.fn()} />)
    await screen.findByRole('option', { name: '1. Ligação Nova' })
    fireEvent.change(screen.getByRole('combobox', { name: 'Motivo da solicitação' }), { target: { value: 'ligacao_nova' } })
    await waitFor(() => expect(api.salvarFolhaHomologacao).toHaveBeenCalledWith('p1', { motivo: 'ligacao_nova' }))
  })

  it('ampliação: mostra o sistema existente travado, com totais', async () => {
    api.obterFolhaHomologacao.mockResolvedValue(folha({ motivo: 'modificacao_projeto' }))
    render(<MotivoSolicitacao projeto={{ _id: 'p1', arranjos: [existente, ampliacao] }} salvarEtapa={vi.fn()} />)
    expect(await screen.findByText(/travado/)).toBeTruthy()
    expect(screen.getByText('9,92 kWp')).toBeTruthy()
    expect(screen.getByText('8 kW')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /sistema existente/i })).toBeNull()
  })

  it('usina de outra empresa (motivo 3, sem existente): libera informar', async () => {
    api.obterFolhaHomologacao.mockResolvedValue(folha({ motivo: 'modificacao_projeto' }))
    render(<MotivoSolicitacao projeto={{ _id: 'p1', arranjos: [] }} salvarEtapa={vi.fn()} />)
    expect(await screen.findByRole('button', { name: 'Informar sistema existente' })).toBeTruthy()
  })
})

describe('composição: o comercial nunca edita o existente', () => {
  it('daArranjos lê a ampliação, não o existente', () => {
    expect(daArranjos([existente, ampliacao]).paineis[0].modelo).toBe('NOVO')
    expect(arranjoEditavel([existente, ampliacao])).toBe(ampliacao)
    expect(outrosArranjos([existente, ampliacao])).toEqual([existente])
  })
  it('só existente → nada editável', () => {
    expect(daArranjos([existente])).toBeNull()
  })
})
