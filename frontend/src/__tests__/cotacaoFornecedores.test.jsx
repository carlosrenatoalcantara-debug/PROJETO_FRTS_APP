import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

// 2026-12-08 — cotação da lista de material com fornecedores.
const api = vi.hoisted(() => ({
  listarFornecedores: vi.fn(), salvarFornecedor: vi.fn(), desativarFornecedor: vi.fn(),
  listarCotacoesMaterial: vi.fn(), pedirCotacoesMaterial: vi.fn(), revogarCotacaoMaterial: vi.fn(),
}))
vi.mock('../fv/api/agregadosFvApi', async (orig) => ({
  ...(await orig()),
  ...Object.fromEntries(Object.keys(api).map((k) => [k, (...a) => api[k](...a)])),
}))
import CotacaoFornecedores from '../fv/componentes/CotacaoFornecedores'
import CotacaoPublica from '../pages/CotacaoPublica'

const LAMP = { _id: 'f1', nome: 'Lampadinha', whatsapp: '5584999990001', email: null }
const ALPHA = { _id: 'f2', nome: 'Alphatronic', whatsapp: null, email: 'v@a.invalid' }
const QUADRO = {
  linhas: [{ id: 'i1', descricao: 'Cabo 6 mm²', unidade: 'm', quantidade: 75, menor: 9,
    valores: [{ cotacao_id: 'c1', valor_unitario: 9.5, disponivel: true }, { cotacao_id: 'c2', valor_unitario: 9, disponivel: true }] }],
  fornecedores: [
    { cotacao_id: 'c1', fornecedor: 'Lampadinha', respondeu: true, subtotal: 712.5, frete: 30, total: 742.5, faltando: 0, melhor: true },
    { cotacao_id: 'c2', fornecedor: 'Alphatronic', respondeu: true, subtotal: 675, frete: null, total: 675, faltando: 1, melhor: false },
  ],
}

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset())
  api.listarFornecedores.mockResolvedValue({ fornecedores: [LAMP, ALPHA] })
  api.listarCotacoesMaterial.mockResolvedValue({ revisao: 2, cotacoes: [], quadro: QUADRO })
})

describe('CotacaoFornecedores', () => {
  it('marca fornecedores e pede cotação; mostra o botão do WhatsApp', async () => {
    api.pedirCotacoesMaterial.mockResolvedValue({ pedidos: [
      { cotacao: { _id: 'c9', fornecedor: { nome: 'Lampadinha' }, email: { motivo: 'Fornecedor sem e-mail.' } }, link: 'L', texto: 'T', whatsapp: 'https://wa.me/5584999990001?text=T' },
    ] })
    render(<CotacaoFornecedores projetoId="p1" />)
    fireEvent.click(await screen.findByLabelText('Marcar Lampadinha'))
    fireEvent.click(screen.getByText('Pedir cotação (1)'))
    await waitFor(() => expect(api.pedirCotacoesMaterial).toHaveBeenCalledWith('p1', { fornecedor_ids: ['f1'], enviar_email: true }))
    expect(screen.getByText('Enviar no WhatsApp').getAttribute('href')).toBe('https://wa.me/5584999990001?text=T')
    expect(screen.getByText(/e-mail não enviado/)).toBeTruthy()
  })

  it('quadro: menor total marcado só para quem cotou tudo', async () => {
    render(<CotacaoFornecedores projetoId="p1" />)
    const quadro = await screen.findByLabelText('Quadro comparativo')
    expect(quadro.textContent).toMatch(/★/)
    expect(screen.getByText(/Rev 02/)).toBeTruthy()
  })

  it('cadastra fornecedor novo e já marca', async () => {
    api.salvarFornecedor.mockResolvedValue({ fornecedor: { _id: 'f3', nome: 'Comcel' } })
    render(<CotacaoFornecedores projetoId="p1" />)
    fireEvent.click(await screen.findByText('+ Cadastrar fornecedor'))
    fireEvent.change(screen.getByLabelText('Nome (ex.: Lampadinha)'), { target: { value: 'Comcel' } })
    fireEvent.change(screen.getByLabelText('WhatsApp (DDD + número)'), { target: { value: '84 98888-0000' } })
    fireEvent.click(screen.getByText('Salvar fornecedor'))
    await waitFor(() => expect(api.salvarFornecedor).toHaveBeenCalledWith({ nome: 'Comcel', contato: '', whatsapp: '84 98888-0000', email: '' }))
  })
})

describe('CotacaoPublica (link do fornecedor)', () => {
  it('preenche preços e envia; "não tenho" vai sem preço', async () => {
    const cot = { empresa: 'Forte Solar', fornecedor: 'Lampadinha', cidade_obra: 'Natal/RN', expira_em: '2026-12-31',
      itens: [{ id: 'i1', descricao: 'Cabo 6 mm²', unidade: 'm', quantidade: 75 }, { id: 'i2', descricao: 'Quadro 6', unidade: 'pç', quantidade: 1 }], resposta: null }
    global.fetch = vi.fn((u, o) => Promise.resolve({ ok: true, json: () => Promise.resolve({ cotacao: o?.method === 'PUT' ? { ...cot, resposta: { respondido_em: new Date().toISOString() } } : cot }) }))
    render(<MemoryRouter initialEntries={['/cotacao/tok']}><Routes><Route path="/cotacao/:token" element={<CotacaoPublica />} /></Routes></MemoryRouter>)
    fireEvent.change(await screen.findByLabelText('Preço de Cabo 6 mm²'), { target: { value: '9,50' } })
    fireEvent.click(screen.getByLabelText('Não tenho Quadro 6'))
    expect(screen.getByText(/712,50/)).toBeTruthy()
    fireEvent.click(screen.getByText('Enviar cotação'))
    await screen.findByRole('status')
    const corpo = JSON.parse(global.fetch.mock.calls.find(([, o]) => o?.method === 'PUT')[1].body)
    expect(corpo.precos).toEqual([
      { id: 'i1', valor_unitario: '9,50', disponivel: true, observacao: '' },
      { id: 'i2', valor_unitario: '', disponivel: false, observacao: '' },
    ])
  })
})
