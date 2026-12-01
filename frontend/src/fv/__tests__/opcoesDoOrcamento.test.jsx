import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'

/**
 * Orçamento · Equipamentos como acordeão de opções (2026-12-01).
 *  1. cada opção mostra o resumo do kit (kWp do kit, geração, atendimento);
 *  2. a opção desta página abre com o formulário; fecha e reabre;
 *  3. abrir OUTRA opção leva ao Orçamento dela;
 *  4. nova opção é criada no servidor (que herda a necessidade) e abre;
 *  5. sem grupo, a única opção é este projeto, já aberta;
 *  6. salvar o orçamento relê os resumos.
 */
const listarOpcoes = vi.fn()
const criarOpcao = vi.fn()
const excluirProjeto = vi.fn()
const navegar = vi.fn()
vi.mock('../api/agregadosFvApi', () => ({
  listarOpcoes: (...a) => listarOpcoes(...a),
  criarOpcao: (...a) => criarOpcao(...a),
}))
vi.mock('../../services/projetosFvLifecycleApi', () => ({ excluirProjeto: (...a) => excluirProjeto(...a) }))
vi.mock('react-router-dom', () => ({ useNavigate: () => navegar }))
vi.mock('../providers/ProjetoProvider', () => ({
  useProjeto: () => ({ projetoId: 'p1', projeto: { _id: 'p1', updatedAt: 'x' } }),
}))

import OpcoesDoOrcamento from '../paginas/etapas/OpcoesDoOrcamento'
import { avisarMudancaDeOpcoes } from '../eventosAceite'

const O1 = { _id: 'p1', opcao_rotulo: 'Opção 01', proposta_aceite: { aceita: true }, topologia: 'string',
  kit: { potencia_kwp: 9.2, geracao_mensal_kwh: 1180, atendimento_pct: 114, necessidade_kwp: 8.1 },
  modulos: [{ marca: 'Renesola', modelo: 'RS6', quantidade: 16, potencia_w: 575 }],
  orcamento: { estado: 'RASCUNHO', total_venda_r: 31680 } }
const O3 = { _id: 'p3', opcao_rotulo: 'Opção 03', proposta_aceite: { aceita: false }, topologia: 'micro',
  kit: { potencia_kwp: 9.28, geracao_mensal_kwh: 1190, atendimento_pct: 115, necessidade_kwp: 8.1 },
  modulos: [{ marca: 'Renesola', modelo: 'RS6', quantidade: 16, potencia_w: 580 }] }

const montar = async () => {
  render(<OpcoesDoOrcamento formulario={<p>FORMULÁRIO DA OPÇÃO</p>} />)
  await waitFor(() => expect(listarOpcoes).toHaveBeenCalled())
}

beforeEach(() => {
  vi.clearAllMocks()
  listarOpcoes.mockResolvedValue({ opcoes: [O1, O3] })
})

describe('OpcoesDoOrcamento', () => {
  it('1 · resumo de cada opção com o kWp DO KIT e o atendimento', async () => {
    await montar()
    await waitFor(() => expect(screen.getByText(/9,28 kWp/)).toBeTruthy())
    expect(screen.getByText(/9,2 kWp · String/)).toBeTruthy()
    expect(screen.getAllByTestId('energia-da-opcao')[0].textContent).toMatch(/114% da potência necessária \(8,1 kWp\)/)
  })

  it('2 · a opção desta página abre com o formulário e fecha/reabre', async () => {
    await montar()
    expect(screen.getByText('FORMULÁRIO DA OPÇÃO')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Fechar Opção 01'))
    expect(screen.queryByText('FORMULÁRIO DA OPÇÃO')).toBe(null)
    fireEvent.click(screen.getByLabelText('Abrir Opção 01'))
    expect(screen.getByText('FORMULÁRIO DA OPÇÃO')).toBeTruthy()
  })

  it('3 · abrir outra opção leva ao Orçamento dela', async () => {
    await montar()
    await waitFor(() => expect(screen.getByLabelText('Abrir Opção 03')).toBeTruthy())
    fireEvent.click(screen.getByLabelText('Abrir Opção 03'))
    expect(navegar).toHaveBeenCalledWith('/fv/projetos/p3/orcamentos')
    expect(screen.getAllByText('FORMULÁRIO DA OPÇÃO')).toHaveLength(1)   // uma aberta por vez
  })

  it('4 · nova opção: criada no servidor e aberta', async () => {
    criarOpcao.mockResolvedValue({ item: { _id: 'p4' } })
    await montar()
    fireEvent.click(screen.getByText('+ Nova opção'))
    await waitFor(() => expect(criarOpcao).toHaveBeenCalledWith('p1'))
    expect(navegar).toHaveBeenCalledWith('/fv/projetos/p4/orcamentos')
  })

  it('5 · sem grupo, a única opção é este projeto, já aberta', async () => {
    listarOpcoes.mockResolvedValue({ opcoes: [] })
    await montar()
    expect(screen.getByText('Opção 01')).toBeTruthy()
    expect(screen.getByText('FORMULÁRIO DA OPÇÃO')).toBeTruthy()
    expect(screen.queryByText('excluir')).toBe(null)
  })

  it('6 · salvar o orçamento relê os resumos; aceita não tem excluir', async () => {
    await montar()
    await waitFor(() => expect(screen.getAllByText('excluir')).toHaveLength(1))   // só a Opção 03
    act(() => avisarMudancaDeOpcoes())
    await waitFor(() => expect(listarOpcoes).toHaveBeenCalledTimes(2))
  })
})
