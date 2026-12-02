import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render as renderRtl, screen, waitFor, fireEvent, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
const render = (ui) => renderRtl(<MemoryRouter>{ui}</MemoryRouter>)

/**
 * Situação no topo do projeto (2026-12-01): linha Cadastro → Orçamento →
 * Enviada → Aceita; depois do aceite, três trilhas da opção aceita, marcadas
 * com data e autor por quem edita o bloco.
 */
const api = {
  listarOpcoes: vi.fn(), obterEnvioDaProposta: vi.fn(), obterTrilhas: vi.fn(), marcarPassoDaTrilha: vi.fn(),
}
vi.mock('../api/agregadosFvApi', () => ({
  listarOpcoes: (...a) => api.listarOpcoes(...a),
  obterEnvioDaProposta: (...a) => api.obterEnvioDaProposta(...a),
  obterTrilhas: (...a) => api.obterTrilhas(...a),
  marcarPassoDaTrilha: (...a) => api.marcarPassoDaTrilha(...a),
}))
const permissoes = { pode: () => true }
vi.mock('../../hooks/usePermissao', () => ({ usePermissao: () => permissoes }))

import SituacaoProjeto from '../componentes/SituacaoProjeto'
import { linhaPrincipal, dataDoFato, hojeLocal } from '../situacaoProposta'

const OP1 = { _id: 'p1', opcao_rotulo: 'Opção 01', orcamento: { estado: 'APROVADO' }, baseline: { hash: 'h' }, proposta_aceite: { aceita: true } }
const OP2 = { _id: 'p2', opcao_rotulo: 'Opção 02', orcamento: { estado: 'RASCUNHO' } }
const ENVIO = { enviada: true, canais: [{ canal: 'whatsapp', em: '2026-11-30T22:12:00Z' }], ultimo: { visualizacoes: 3 } }
const PROJ = { clienteId: { nome: 'João' } }

const trilhas = (estado = {}) => ({
  liberado: true,
  trilhas: [
    { chave: 'financeiro', rotulo: 'Financeiro', bloco: 'financeiro', passos: [
      { chave: 'equipamento', rotulo: 'Equipamento', feito: false },
      { chave: 'parte1', rotulo: 'Parte 1', feito: false },
      { chave: 'parte2', rotulo: 'Parte 2', feito: false }] },
    { chave: 'homologacao', rotulo: 'Homologação', bloco: 'fv.homologacao', passos: [
      { chave: 'pedido', rotulo: 'Pedido preenchido', feito: false, ...(estado.pedido ?? {}) },
      { chave: 'documentacao', rotulo: 'Documentação', feito: false }] },
    { chave: 'engenharia', rotulo: 'Engenharia e operação', bloco: 'fv.engenharia', passos: [
      { chave: 'instalacao', rotulo: 'Instalação', feito: false }] },
  ],
})

beforeEach(() => {
  vi.clearAllMocks()
  permissoes.pode = () => true
  api.obterEnvioDaProposta.mockResolvedValue(ENVIO)
})

describe('linhaPrincipal (pura)', () => {
  it('1 · Cadastro → Orçamento → Enviada (com visualizações) → Aceita', () => {
    const l = linhaPrincipal({ projeto: PROJ, opcoes: [OP1, OP2], envio: ENVIO, aceita: OP1 })
    expect(l.map((p) => p.rotulo)).toEqual(['Cadastro', 'Orçamento', 'Enviada', 'Aceita'])
    expect(l.map((p) => p.feito)).toEqual([true, true, true, true])
    expect(l[0].detalhe).toBe('João')
    expect(l[2].detalhe).toMatch(/^WhatsApp .* · 3 visualizações$/)
    expect(l[3].detalhe).toBe('Opção 01')
  })

  it('2 · nada feito: sem cliente, sem envio, aguardando aceite', () => {
    const l = linhaPrincipal({ projeto: {}, opcoes: [{ _id: 'x' }], envio: null, aceita: null })
    expect(l.map((p) => p.feito)).toEqual([false, false, false, false])
    expect(l[0].detalhe).toBe('sem cliente')
    expect(l[3].detalhe).toBe('aguardando')
  })

  it('3 · data do fato não desloca o dia pelo fuso; hoje vem no formato do input', () => {
    expect(dataDoFato('2026-11-20T00:00:00.000Z')).toBe('20/11/26')
    expect(hojeLocal(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
  })
})

describe('SituacaoProjeto', () => {
  it('4 · antes do aceite: só a linha principal; trilhas não são pedidas', async () => {
    api.listarOpcoes.mockResolvedValue({ opcoes: [OP2], aceita: null })
    render(<SituacaoProjeto projeto={PROJ} projetoId="p2" />)
    await waitFor(() => expect(screen.getByTestId('situacao-linha-principal')).toBeTruthy())
    expect(screen.queryByTestId('situacao-trilhas')).toBe(null)
    expect(api.obterTrilhas).not.toHaveBeenCalled()
  })

  it('5 · depois do aceite: três trilhas da opção ACEITA, mesmo abrindo outra opção', async () => {
    api.listarOpcoes.mockResolvedValue({ opcoes: [OP1, OP2], aceita: OP1 })
    api.obterTrilhas.mockResolvedValue(trilhas())
    render(<SituacaoProjeto projeto={PROJ} projetoId="p2" />)
    await waitFor(() => expect(screen.getByTestId('situacao-trilhas')).toBeTruthy())
    expect(api.obterTrilhas).toHaveBeenCalledWith('p1')
    for (const t of ['financeiro', 'homologacao', 'engenharia']) expect(screen.getByTestId(`trilha-${t}`)).toBeTruthy()
    expect(screen.getByText(/Trilhas da Opção 01/)).toBeTruthy()
  })

  it('6 · quem edita marca com data; o passo mostra data e autor', async () => {
    api.listarOpcoes.mockResolvedValue({ opcoes: [OP1], aceita: OP1 })
    api.obterTrilhas.mockResolvedValue(trilhas())
    api.marcarPassoDaTrilha.mockResolvedValue(trilhas({ pedido: { feito: true, feito_em: '2026-11-20T00:00:00Z', por_nome: 'Maria' } }))
    render(<SituacaoProjeto projeto={PROJ} projetoId="p1" />)
    const homol = await screen.findByTestId('trilha-homologacao')
    fireEvent.click(within(homol).getByText('Pedido preenchido'))
    const editor = screen.getByTestId('editor-homologacao-pedido')
    fireEvent.change(editor.querySelector('input[type="date"]'), { target: { value: '2026-11-20' } })
    fireEvent.click(within(editor).getByText('Marcar como feito'))
    await waitFor(() => expect(api.marcarPassoDaTrilha).toHaveBeenCalledWith('p1', 'homologacao', 'pedido',
      { feito: true, data: '2026-11-20', observacao: null }))
    await waitFor(() => expect(within(screen.getByTestId('trilha-homologacao')).getByText('20/11/26 · Maria')).toBeTruthy())
    expect(screen.queryByTestId('editor-homologacao-pedido')).toBe(null)
  })

  it('7 · sem editar no bloco: só leitura, sem botão', async () => {
    permissoes.pode = (bloco) => bloco !== 'financeiro'
    api.listarOpcoes.mockResolvedValue({ opcoes: [OP1], aceita: OP1 })
    api.obterTrilhas.mockResolvedValue(trilhas())
    render(<SituacaoProjeto projeto={PROJ} projetoId="p1" />)
    const fin = await screen.findByTestId('trilha-financeiro')
    expect(within(fin).getByText(/só leitura/)).toBeTruthy()
    expect(within(fin).queryAllByRole('button')).toHaveLength(0)
    expect(within(screen.getByTestId('trilha-engenharia')).queryAllByRole('button').length).toBeGreaterThan(0)
  })
})
