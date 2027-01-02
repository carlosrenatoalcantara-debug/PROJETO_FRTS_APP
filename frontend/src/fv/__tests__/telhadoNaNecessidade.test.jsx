import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

/** P1-FV-LOCAL-01 — telhado informado na Necessidade, uma vez para todas as opções. */
const salvarEtapa = vi.fn()
let projetoAtual
vi.mock('../providers/ProjetoProvider', () => {
  const ctx = () => ({ projetoId: 'p1', projeto: projetoAtual, carregando: false, erro: null, recarregar: vi.fn(), acoes: { salvarEtapa } })
  return { useProjeto: ctx, useProjetoOpcional: ctx }
})
vi.mock('../api/agregadosFvApi', () => ({
  listarCatalogo: vi.fn(async () => ({ equipamentos: [] })), validarCompatibilidadeEletrica: vi.fn(),
}))
vi.mock('../paginas/etapas/EtapaDimensionamento', () => ({ default: () => <p>calculo</p> }))
vi.mock('../paginas/etapas/OpcoesDoOrcamento', () => ({ default: () => <p>opcoes</p> }))

import TelhadoDaInstalacao from '../componentes/TelhadoDaInstalacao'
import EtapaEquipamentos from '../paginas/etapas/EtapaEquipamentos'
import { PaginaOrcamento } from '../paginas/PaginaSecoes'

const LIGADA = { recursos: { telhado_na_necessidade: true } }
const comEstrutura = (tipo, extra = {}) => ({ _id: 'p1', ...LIGADA, equipamentos: { paineis: [], inversor: {}, estrutura: { tipo, descricao: '' } }, ...extra })
const salvar = () => screen.getByText('Salvar telhado')
const marcado = (rotulo) => screen.getByLabelText(rotulo).checked

beforeEach(() => { salvarEtapa.mockReset().mockResolvedValue({}); projetoAtual = { _id: 'p1', ...LIGADA } })

describe('telhado na Necessidade', () => {
  it('escolhe o tipo, recebe a sugestão de apoio e grava os dois', async () => {
    render(<TelhadoDaInstalacao />)
    expect(salvar().disabled).toBe(true)
    expect(screen.queryByText('Montado sobre')).toBeNull()
    expect(screen.queryByLabelText('Telhado madeira')).toBeNull()
    fireEvent.click(screen.getByLabelText('Telhado cerâmico'))
    expect(marcado('Madeira')).toBe(true)
    fireEvent.click(screen.getByLabelText('Perfil metálico'))
    fireEvent.click(salvar())
    await waitFor(() => expect(salvarEtapa).toHaveBeenCalledWith('local_instalacao', { tipo: 'Cerâmico', descricao: '', apoio: 'perfil_metalico' }))
  })

  it('solo não pergunta o apoio; metálico pergunta sem sugerir', () => {
    render(<TelhadoDaInstalacao />)
    fireEvent.click(screen.getByLabelText('Telhado metálico'))
    expect(screen.getByText(/Falta informar: sobre o que/)).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Solo'))
    expect(screen.queryByText('Montado sobre')).toBeNull()
    expect(salvar().disabled).toBe(false)
  })

  it('"Outro" exige descrição', () => {
    render(<TelhadoDaInstalacao />)
    fireEvent.click(screen.getByLabelText('Outro'))
    expect(salvar().disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Descrição do telhado'), { target: { value: 'pergolado' } })
    expect(salvar().disabled).toBe(false)
  })

  it('projeto antigo "Madeira": explica, marca o apoio e não grava sozinho', () => {
    projetoAtual = comEstrutura('Madeira')
    render(<TelhadoDaInstalacao />)
    expect(screen.getByText(/gravado como “Telhado madeira”/)).toBeTruthy()
    expect(marcado('Madeira')).toBe(true)
    expect(salvar().disabled).toBe(true)
    expect(salvarEtapa).not.toHaveBeenCalled()
  })

  it('avisa as opções cujo telhado mudou e as congeladas', async () => {
    projetoAtual = comEstrutura('Laje', { proposta_grupo_id: 'g1' })
    salvarEtapa.mockResolvedValue({ grupo: { mudaram: ['Opção 02 (era Solo)'], congeladas: ['Opção 03'] } })
    render(<TelhadoDaInstalacao />)
    fireEvent.click(screen.getByLabelText('Telhado fibrocimento'))
    fireEvent.click(salvar())
    expect(await screen.findByText(/Telhado trocado: esta opção \(era Laje\), Opção 02 \(era Solo\)/)).toBeTruthy()
    expect(screen.getByText(/Não aplicado em Opção 03/)).toBeTruthy()
  })

  it('recusa do servidor aparece e o que foi escolhido fica na tela', async () => {
    salvarEtapa.mockRejectedValue(Object.assign(new Error('Projeto congelado'), { codigo: 'PROJETO_CONGELADO' }))
    render(<TelhadoDaInstalacao />)
    fireEvent.click(screen.getByLabelText('Laje'))
    fireEvent.click(salvar())
    expect(await screen.findByText('Projeto congelado (PROJETO_CONGELADO)')).toBeTruthy()
    expect(marcado('Laje')).toBe(true)
  })
})

describe('chave ligada × desligada', () => {
  it('página: o quadro só existe com a chave ligada', () => {
    const { unmount } = render(<PaginaOrcamento />)
    expect(screen.getByTestId('quadro-telhado')).toBeTruthy()
    unmount()
    projetoAtual = { _id: 'p1' }
    render(<PaginaOrcamento />)
    expect(screen.queryByTestId('quadro-telhado')).toBeNull()
  })

  it('opção: ligada mostra só o resumo com link; desligada mostra a escolha de sempre', () => {
    projetoAtual = { ...comEstrutura('Cerâmico'), local_instalacao: { tipo: 'Cerâmico', descricao: '', apoio: 'madeira' } }
    const { unmount } = render(<EtapaEquipamentos />)
    expect(screen.getByTestId('resumo-telhado').textContent).toContain('Telhado cerâmico sobre madeira')
    expect(screen.getByText('Editar na Necessidade').getAttribute('href')).toBe('#secao-estrutura')
    expect(screen.queryByLabelText('Laje')).toBeNull()
    unmount()
    projetoAtual = { ...projetoAtual, recursos: undefined }
    render(<EtapaEquipamentos />)
    expect(screen.queryByTestId('resumo-telhado')).toBeNull()
    expect(screen.getByLabelText('Laje')).toBeTruthy()
  })
})
