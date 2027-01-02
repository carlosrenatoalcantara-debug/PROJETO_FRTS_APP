import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'

/** P1-COT-KIT-01 — pedido de kit FV a distribuidor, pela tela. */
const api = vi.hoisted(() => ({
  listarCotacoesKit: vi.fn(), pedirCotacoesKit: vi.fn(), mudarEstadoCotacaoKit: vi.fn(), salvarDistribuidorKit: vi.fn(), removerDistribuidorKit: vi.fn(),
}))
let projetoAtual
vi.mock('../providers/ProjetoProvider', () => {
  const ctx = () => ({ projetoId: 'p1', projeto: projetoAtual, acoes: {} })
  return { useProjeto: ctx, useProjetoOpcional: ctx }
})
vi.mock('../api/agregadosFvApi', async (orig) => ({ ...(await orig()), ...Object.fromEntries(Object.keys(api).map((k) => [k, (...a) => api[k](...a)])) }))
vi.mock('../paginas/etapas/EtapaDimensionamento', () => ({ default: () => <p>calculo</p> }))
vi.mock('../paginas/etapas/OpcoesDoOrcamento', () => ({ default: () => <p>opcoes</p> }))

import CotarKit from '../componentes/CotarKit'
import { PaginaOrcamento } from '../paginas/PaginaSecoes'

const PROJETO = {
  _id: 'p1', nome: 'Maria Segredo', recursos: { cotacao_kit: true }, dimensionamento: { potencia_kwp: 9.76 },
  local_instalacao: { tipo: 'Cerâmico', descricao: '', apoio: 'madeira' }, fatura_extracao: { tipo_ligacao: 'Trifásico', tensao_v: 380 },
  localizacao: { cidade: 'Mossoró', estado: 'RN' },
}
const FOTUS = { _id: 'd1', nome: 'Fotus', contato: 'João', whatsapp: '5584999990001', topologias: ['string', 'micro'], ufs: [], marcas: [] }
const CE = { _id: 'd2', nome: 'Só Ceará', contato: null, whatsapp: '5585999990001', topologias: ['string'], ufs: ['CE'], marcas: [] }
const pedido = (x = {}) => ({ _id: 'k1', codigo: 'KIT-1001-A', estado: 'rascunho', criado_em: '2027-01-02T12:00:00Z', distribuidor: { _id: 'd1', nome: 'Fotus' },
  requisitos: { kwp: 9.76 }, topologias: ['string'], marca: null, aceita_equivalente: true, mensagem: 'Olá', whatsapp: 'https://wa.me/55?text=Ol%C3%A1', mudou: [], ...x })

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset())
  api.listarCotacoesKit.mockResolvedValue({ distribuidores: [FOTUS, CE], pedidos: [] })
  projetoAtual = PROJETO
})
const abrir = async () => { render(<CotarKit />); fireEvent.click(await screen.findByText('Novo pedido de kit')) }
const gerar = () => screen.getByText(/^Gerar pedido/)

describe('CotarKit', () => {
  it('mostra a necessidade, a prévia e gera o pedido só com o que é compatível', async () => {
    api.pedirCotacoesKit.mockResolvedValue({ pedidos: [pedido()] })
    await abrir()
    expect(screen.getByText('9,76 kWp')).toBeTruthy()
    expect(gerar().disabled).toBe(true)
    expect(screen.getByLabelText('Só Ceará').disabled).toBe(true)
    expect(screen.getByText('Não atende RN.')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Fotus'))
    const previa = screen.getByTestId('previa-kit').textContent
    expect(previa).toContain('telhado cerâmico sobre madeira')
    expect(previa).not.toContain('Maria')
    fireEvent.click(gerar())
    await waitFor(() => expect(api.pedirCotacoesKit).toHaveBeenCalledWith('p1', expect.objectContaining({
      distribuidor_ids: ['d1'], topologias: ['string'], cidade: 'Mossoró', uf: 'RN', chave: expect.stringMatching(/.{8,}/) })))
  })

  it('tentar de novo depois de erro usa a mesma chave; mudar o pedido troca a chave', async () => {
    api.pedirCotacoesKit.mockRejectedValue(new Error('sem rede'))
    await abrir()
    fireEvent.click(screen.getByLabelText('Fotus'))
    fireEvent.click(gerar()); expect(await screen.findByText('sem rede')).toBeTruthy()
    fireEvent.click(gerar()); await waitFor(() => expect(api.pedirCotacoesKit).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(gerar().disabled).toBe(false))
    fireEvent.change(screen.getByLabelText('Marca preferida'), { target: { value: 'Deye' } })
    fireEvent.click(gerar()); await waitFor(() => expect(api.pedirCotacoesKit).toHaveBeenCalledTimes(3))
    const [c1, c2, c3] = api.pedirCotacoesKit.mock.calls.map((c) => c[1].chave)
    expect(c1).toBe(c2)
    expect(c3).not.toBe(c1)
  })

  it('faixa que não contém a necessidade bloqueia e explica', async () => {
    await abrir()
    fireEvent.click(screen.getByLabelText('Fotus'))
    fireEvent.change(screen.getByLabelText('Máximo aceito (kWp)'), { target: { value: '9' } })
    expect(screen.getByText(/O máximo aceito não pode ser menor que 9,76 kWp/)).toBeTruthy()
    expect(gerar().disabled).toBe(true)
  })

  it('projeto incompleto: diz o que falta e não deixa pedir', async () => {
    projetoAtual = { _id: 'p1', recursos: { cotacao_kit: true } }
    render(<CotarKit />)
    await waitFor(() => expect(api.listarCotacoesKit).toHaveBeenCalled())
    expect(screen.getByText(/Potência \(kWp\)/)).toBeTruthy()
    expect(screen.getByText(/Tensão da rede/)).toBeTruthy()
    expect(screen.queryByText('Novo pedido de kit')).toBeNull()
  })

  it('abrir o WhatsApp não conta como enviado: a pessoa confirma', async () => {
    api.listarCotacoesKit.mockResolvedValue({ distribuidores: [FOTUS], pedidos: [pedido()] })
    api.mudarEstadoCotacaoKit.mockImplementation(async (_p, _c, estado) => ({ pedido: pedido({ estado }) }))
    render(<CotarKit />)
    const li = within(await screen.findByTestId('pedido-KIT-1001-A'))
    const link = li.getByText('Enviar no WhatsApp')
    expect(link.getAttribute('href')).toMatch(/^https:\/\/wa\.me\//)
    fireEvent.click(link)
    expect(await li.findByText('WhatsApp aberto: você enviou?')).toBeTruthy()
    fireEvent.click(li.getByText('Sim, enviei'))
    expect(await li.findByText('Enviado, aguardando resposta')).toBeTruthy()
    expect(api.mudarEstadoCotacaoKit.mock.calls.map((c) => c[2])).toEqual(['whatsapp_aberto', 'enviado_confirmado'])
  })

  it('pedido desatualizado aparece com o motivo', async () => {
    api.listarCotacoesKit.mockResolvedValue({ distribuidores: [FOTUS], pedidos: [pedido({ estado: 'enviado_confirmado', mudou: ['potência', 'telhado'] })] })
    render(<CotarKit />)
    expect(await screen.findByText(/Desatualizada: mudou potência, telhado/)).toBeTruthy()
  })

  it('cadastra distribuidor e já deixa marcado', async () => {
    api.salvarDistribuidorKit.mockResolvedValue({ distribuidor: FOTUS, ja_existia: true })
    await abrir()
    fireEvent.click(screen.getByText('+ Cadastrar distribuidor'))
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Fotus' } })
    fireEvent.click(screen.getByText('Salvar distribuidor'))
    expect(await screen.findByText(/já era fornecedor; agora também vende kit/)).toBeTruthy()
    expect(screen.getByLabelText('Fotus').checked).toBe(true)
  })

  it('página: só aparece com a chave ligada', async () => {
    const { unmount } = render(<PaginaOrcamento />)
    expect(screen.getByText('Cotar kit com distribuidor')).toBeTruthy()
    await waitFor(() => expect(api.listarCotacoesKit).toHaveBeenCalledTimes(1))
    unmount()
    projetoAtual = { ...PROJETO, recursos: undefined }
    render(<PaginaOrcamento />)
    expect(screen.queryByText('Cotar kit com distribuidor')).toBeNull()
    expect(api.listarCotacoesKit).toHaveBeenCalledTimes(1)
  })
})
