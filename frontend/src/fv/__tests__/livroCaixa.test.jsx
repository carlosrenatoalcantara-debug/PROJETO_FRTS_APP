import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

/**
 * Livro caixa (2026-12-02): da opção aceita; previsto do orçamento; realizar
 * (editar) e estornar (aprovar); distribuidor fora das somas; quitação pedida
 * e decidida pelo Financeiro.
 */
const { api, permissoes, ORDEM } = vi.hoisted(() => ({
  api: {
    listarOpcoes: vi.fn(), obterCaixa: vi.fn(), gerarPrevistoCaixa: vi.fn(), criarLancamentoCaixa: vi.fn(),
    realizarLancamentoCaixa: vi.fn(), estornarLancamentoCaixa: vi.fn(), pedirQuitacaoCaixa: vi.fn(), decidirQuitacaoCaixa: vi.fn(),
  },
  permissoes: { niveis: { financeiro: 'aprovar' } },
  ORDEM: { nenhum: 0, visualizar: 1, editar: 2, aprovar: 3 },
}))
vi.mock('../api/agregadosFvApi', () => api)
vi.mock('../../hooks/usePermissao', () => ({
  usePermissao: () => ({ pode: (b, a) => ORDEM[permissoes.niveis[b] ?? 'nenhum'] >= ORDEM[a] }),
}))

import EtapaLivroCaixa, { lerValor } from '../paginas/etapas/EtapaLivroCaixa'

describe('lerValor', () => {
  it('0 · formatos pt-BR e ponto decimal', () => {
    expect(lerValor('5.340,00')).toBe(5340)
    expect(lerValor('10.000')).toBe(10000)
    expect(lerValor('1.234.567')).toBe(1234567)
    expect(lerValor('5340.5')).toBe(5340.5)
    expect(lerValor('R$ 1.000,50')).toBe(1000.5)
    expect(lerValor('abc')).toBeNaN()
  })
})

const CATS = {
  receita: [['entrada', 'Entrada'], ['parcela', 'Parcela'], ['avulsa', 'Receita avulsa']],
  despesa: [['kit', 'Kit / equipamentos'], ['cabo_ca', 'Cabo CA'], ['manutencao', 'Manutenção']],
}
const L = (o) => ({ projeto_ref: 'p1', fora_do_caixa: false, origem: 'orcamento', estornado: false, situacao: 'previsto', ...o })
const CAIXA = (extra = {}) => ({
  liberado: true, tem_previsto: true, categorias: CATS, quitacoes: [],
  lancamentos: [
    L({ _id: 'k', tipo: 'despesa', categoria: 'kit', descricao: 'Kit fotovoltaico — TVI', valor_r: 20000, fora_do_caixa: true }),
    L({ _id: 'e', tipo: 'receita', categoria: 'entrada', descricao: 'Entrada', valor_r: 1000 }),
    L({ _id: 'm', tipo: 'despesa', categoria: 'mao_de_obra', descricao: 'Mão de obra', valor_r: 1280, situacao: 'realizado', data: '2026-11-20T00:00:00Z' }),
  ],
  resumo: {
    receitas: { previsto: 11680, realizado: 0 }, despesas: { previsto: 1280, realizado: 1280 },
    saldo: { previsto: 10400, realizado: -1280 }, a_receber: 11680, a_pagar: 0,
    distribuidor: { previsto: 20000, realizado: 0 },
  },
  ...extra,
})

const montar = (id = 'p1') => render(
  <MemoryRouter initialEntries={[`/fv/projetos/${id}/caixa`]}>
    <Routes><Route path="/fv/projetos/:id/caixa" element={<EtapaLivroCaixa />} /></Routes>
  </MemoryRouter>)

beforeEach(() => {
  vi.clearAllMocks()
  permissoes.niveis = { financeiro: 'aprovar' }
  api.listarOpcoes.mockResolvedValue({ opcoes: [], aceita: { _id: 'p1', opcao_rotulo: 'Opção 01' } })
  api.obterCaixa.mockResolvedValue(CAIXA())
})

describe('Livro caixa', () => {
  it('1 · sem aceite: fechado, com caminho para a Proposta', async () => {
    api.listarOpcoes.mockResolvedValue({ opcoes: [], aceita: null })
    montar()
    expect(await screen.findByTestId('caixa-fechado')).toBeTruthy()
    expect(api.obterCaixa).not.toHaveBeenCalled()
  })

  it('2 · lê o caixa da opção ACEITA mesmo aberto em outra', async () => {
    api.listarOpcoes.mockResolvedValue({ opcoes: [], aceita: { _id: 'p1', opcao_rotulo: 'Opção 01' } })
    montar('p3')
    await screen.findByTestId('livro-caixa')
    expect(api.obterCaixa).toHaveBeenCalledWith('p1')
    expect(screen.getByText(/Opção 01 \(opção aceita\)/)).toBeTruthy()
  })

  it('3 · kit no quadro do distribuidor, fora de receitas/despesas', async () => {
    montar()
    await screen.findByTestId('livro-caixa')
    expect(within(screen.getByTestId('caixa-distribuidor')).getByText('Kit fotovoltaico — TVI')).toBeTruthy()
    expect(within(screen.getByTestId('caixa-despesas')).queryByText('Kit fotovoltaico — TVI')).toBe(null)
    expect(screen.getByTestId('resumo-distribuidor').textContent).toMatch(/20\.000,00/)
  })

  it('4 · sem previsto: botão gera do orçamento e mostra as lacunas', async () => {
    api.obterCaixa.mockResolvedValue(CAIXA({ tem_previsto: false, lancamentos: [] }))
    api.gerarPrevistoCaixa.mockResolvedValue({ ...CAIXA(), lacunas: ['Política sem regra de pagamento: usada a padrão.'] })
    montar()
    fireEvent.click(await screen.findByTestId('gerar-previsto'))
    await waitFor(() => expect(api.gerarPrevistoCaixa).toHaveBeenCalledWith('p1'))
    expect(await screen.findByText(/usada a padrão/)).toBeTruthy()
  })

  it('5 · realizar previsto com data, valor pt-BR e comprovante', async () => {
    api.realizarLancamentoCaixa.mockResolvedValue(CAIXA())
    montar()
    const linha = await screen.findByTestId('lanc-e')
    fireEvent.click(within(linha).getByText('Realizar'))
    const form = screen.getByTestId('realizar-e')
    const [, valor, , comp] = form.querySelectorAll('input')
    fireEvent.change(valor, { target: { value: '1.000,50' } })
    fireEvent.change(comp, { target: { value: 'PIX 123' } })
    fireEvent.click(within(form).getByText('Confirmar realizado'))
    await waitFor(() => expect(api.realizarLancamentoCaixa).toHaveBeenCalledWith('p1', 'e',
      expect.objectContaining({ valor_r: 1000.5, comprovante: 'PIX 123' })))
  })

  it('6 · estorno exige motivo; só quem aprova vê o botão', async () => {
    api.estornarLancamentoCaixa.mockResolvedValue(CAIXA())
    montar()
    const linha = await screen.findByTestId('lanc-m')
    fireEvent.click(within(linha).getByText('Estornar'))
    const form = screen.getByTestId('estornar-m')
    const botao = within(form).getByRole('button', { name: 'Estornar' })
    expect(botao.disabled).toBe(true)
    fireEvent.change(form.querySelector('input'), { target: { value: 'duplicado' } })
    fireEvent.click(botao)
    await waitFor(() => expect(api.estornarLancamentoCaixa).toHaveBeenCalledWith('p1', 'm', 'duplicado'))
  })

  it('7 · com editar (sem aprovar): realiza, mas não estorna nem decide quitação', async () => {
    permissoes.niveis = { financeiro: 'editar' }
    api.obterCaixa.mockResolvedValue(CAIXA({ quitacoes: [{ id: 'q1', estado: 'PENDENTE', valor_acordado_r: 10000, pendente_r: 10680, desconto_r: 680, data: '2026-11-28T00:00:00Z' }] }))
    montar()
    await screen.findByTestId('livro-caixa')
    expect(screen.queryAllByText('Estornar')).toHaveLength(0)
    expect(screen.getAllByText('Realizar').length).toBeGreaterThan(0)
    expect(within(screen.getByTestId('quitacao-pendente')).queryByText('Aprovar quitação')).toBe(null)
  })

  it('8 · só visualizar: nenhum botão de ação', async () => {
    permissoes.niveis = { financeiro: 'visualizar' }
    montar()
    await screen.findByTestId('livro-caixa')
    expect(screen.queryByText('Novo lançamento')).toBe(null)
    expect(screen.queryAllByText('Realizar')).toHaveLength(0)
  })

  it('9 · quitação: pede com total acordado; Financeiro aprova', async () => {
    api.pedirQuitacaoCaixa.mockResolvedValue(CAIXA({ quitacoes: [{ id: 'q1', estado: 'PENDENTE', valor_acordado_r: 10000, pendente_r: 11680, desconto_r: 1680, data: '2026-11-28T00:00:00Z' }] }))
    api.decidirQuitacaoCaixa.mockResolvedValue(CAIXA())
    montar()
    const q = await screen.findByTestId('quitacao')
    fireEvent.change(q.querySelector('input'), { target: { value: '10.000' } })
    fireEvent.click(within(q).getByText('Pedir aprovação'))
    await waitFor(() => expect(api.pedirQuitacaoCaixa).toHaveBeenCalledWith('p1', expect.objectContaining({ valor_acordado_r: 10000 })))
    fireEvent.click(await screen.findByText('Aprovar quitação'))
    await waitFor(() => expect(api.decidirQuitacaoCaixa).toHaveBeenCalledWith('p1', 'q1', true))
  })

  it('10 · novo lançamento manual de manutenção prevista', async () => {
    api.criarLancamentoCaixa.mockResolvedValue(CAIXA())
    montar()
    fireEvent.click(await screen.findByText('Novo lançamento'))
    const f = screen.getByTestId('novo-lancamento')
    const [, categoria, situacao] = f.querySelectorAll('select')
    fireEvent.change(categoria, { target: { value: 'manutencao' } })
    fireEvent.change(situacao, { target: { value: 'previsto' } })
    fireEvent.change(f.querySelector('input'), { target: { value: '350' } })
    fireEvent.click(within(f).getByText('Lançar'))
    await waitFor(() => expect(api.criarLancamentoCaixa).toHaveBeenCalledWith('p1',
      expect.objectContaining({ tipo: 'despesa', categoria: 'manutencao', situacao: 'previsto', valor_r: 350 })))
  })
})
