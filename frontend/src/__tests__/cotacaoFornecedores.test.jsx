import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

// 2026-12-08 — cotação da lista de material com fornecedores.
const api = vi.hoisted(() => ({
  listarFornecedores: vi.fn(), salvarFornecedor: vi.fn(), desativarFornecedor: vi.fn(),
  listarCotacoesMaterial: vi.fn(), pedirCotacoesMaterial: vi.fn(), revogarCotacaoMaterial: vi.fn(),
  lerOrcamentoMaterial: vi.fn(), confirmarOrcamentoMaterial: vi.fn(), escolherLojaMaterial: vi.fn(),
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
  linhas: [{ id: 'i1', descricao: 'Cabo 6 mm²', unidade: 'm', quantidade: 75, menor: 9, vale: 'c2', valor: 9,
    valores: [{ cotacao_id: 'c1', fornecedor: 'Lampadinha', valor_unitario: 9.5, disponivel: true }, { cotacao_id: 'c2', fornecedor: 'Alphatronic', valor_unitario: 9, disponivel: true },
      { cotacao_id: 'c3', fornecedor: 'Ivanlux', valor_unitario: null, motivo: 'nao_cotou' }] }],
  fornecedores: [
    { cotacao_id: 'c1', fornecedor: 'Lampadinha', respondeu: true, subtotal: 712.5, frete: 30, total: 742.5, faltando: 0, faltantes: [], melhor: true },
    { cotacao_id: 'c2', fornecedor: 'Alphatronic', respondeu: true, subtotal: 675, frete: null, total: 675, faltando: 1, melhor: false,
      faltantes: [{ id: 'i2', descricao: 'Disjuntor 1P 25 A' }], total_completado: 700, cobranca: { texto: 'T', whatsapp: 'https://wa.me/55?text=T' } },
  ],
  compra: { total: 675, lojas: 1, sem_preco: [], sem_quantidade: [], economia: null },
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

  it('ao marcar a loja, escolhe o que pedir: kit começa fora', async () => {
    api.listarCotacoesMaterial.mockResolvedValue({ revisao: 2, cotacoes: [], quadro: null, ultimos_itens: null, itens: [
      { id: 'k1', kit: true, descricao: 'Cabo 6mm² solar', unidade: 'm', quantidade: 80 },
      { id: 'i1', kit: false, descricao: 'Cabo 10mm²', unidade: 'm', quantidade: 75 },
      { id: 'i2', kit: false, descricao: 'Disjuntor 1P 40 A', unidade: 'un', quantidade: 1 }] })
    api.pedirCotacoesMaterial.mockResolvedValue({ pedidos: [] })
    render(<CotacaoFornecedores projetoId="p1" />)
    const loja = await screen.findByLabelText('Marcar Lampadinha')
    expect(screen.queryByLabelText('Itens do pedido')).toBeNull()
    fireEvent.click(loja)
    expect(screen.getByLabelText('Itens do pedido').textContent).toMatch(/2 de 3 itens marcados/)
    expect(screen.getByLabelText('Quantidade de Cabo 10mm²').value).toBe('75')
    expect(screen.getByLabelText('Pedir Cabo 6mm² solar').checked).toBe(false)
    fireEvent.click(screen.getByText('desmarcar tudo'))
    expect(screen.getByText('Pedir cotação (1)').disabled).toBe(true)
    fireEvent.click(screen.getByLabelText('Pedir Cabo 10mm²'))
    fireEvent.change(screen.getByLabelText('Quantidade de Cabo 10mm²'), { target: { value: '30' } })
    // Do kit, a pessoa digita só o que faltou.
    fireEvent.click(screen.getByLabelText('Pedir Cabo 6mm² solar'))
    expect(screen.getByLabelText('Quantidade de Cabo 6mm² solar').value).toBe('')
    expect(screen.getByText('Pedir cotação (1)').disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Quantidade de Cabo 6mm² solar'), { target: { value: '12' } })
    fireEvent.click(screen.getByText('+ Adicionar item'))
    expect(screen.getByText('Pedir cotação (1)').disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Nome do item'), { target: { value: 'Terminal final' } })
    fireEvent.change(screen.getByLabelText('Unidade de Terminal final'), { target: { value: 'pç' } })
    fireEvent.change(screen.getByLabelText('Quantidade de Terminal final'), { target: { value: '4' } })
    fireEvent.click(screen.getByText('Pedir cotação (1)'))
    await waitFor(() => expect(api.pedirCotacoesMaterial).toHaveBeenCalledWith('p1', { fornecedor_ids: ['f1'], enviar_email: true, itens: [
      { id: 'k1', quantidade: '12' }, { id: 'i1', quantidade: '30' }, { descricao: 'Terminal final', unidade: 'pç', quantidade: '4' }] }))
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

describe('Comparação e orçamento anexado (2027-01-02)', () => {
  const PEDIDO = { _id: 'c2', revisao: 2, fornecedor: { nome: 'Alphatronic' }, criado_em: '2027-01-02' }
  it('mostra só a mais barata; a seta abre as outras e escolhe a loja', async () => {
    api.escolherLojaMaterial.mockResolvedValue({ revisao: 2, cotacoes: [], quadro: QUADRO })
    render(<CotacaoFornecedores projetoId="p1" />)
    const item = await screen.findByRole('button', { name: /Cabo 6 mm²/ })
    expect(item.textContent).toMatch(/9,00\/m.*Alphatronic/)
    expect(screen.queryByText(/não cotou este item/)).toBeNull()
    fireEvent.click(item)
    expect(screen.getByText(/não cotou este item/)).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Comprar Cabo 6 mm² na Lampadinha'))
    await waitFor(() => expect(api.escolherLojaMaterial).toHaveBeenCalledWith('p1', 'i1', 'c1'))
  })

  it('orçamento incompleto é acusado pelo nome do item', async () => {
    render(<CotacaoFornecedores projetoId="p1" />)
    expect(await screen.findByText(/Orçamento incompleto: faltam 1 de 1 itens/)).toBeTruthy()
    expect(screen.getByText('Disjuntor 1P 25 A')).toBeTruthy()
    expect(screen.getByText('Pedir o que faltou no WhatsApp').getAttribute('href')).toMatch(/^https:\/\/wa\.me/)
  })

  it('anexa, avisa o que faltou, deixa corrigir e só grava no botão', async () => {
    api.listarCotacoesMaterial.mockResolvedValue({ revisao: 2, cotacoes: [PEDIDO], quadro: null })
    api.lerOrcamentoMaterial.mockResolvedValue({
      fornecedor: 'Alphatronic', itens: [{ id: 'i1', descricao: 'Cabo 10mm²', unidade: 'm', quantidade: 75 }, { id: 'i2', descricao: 'Disjuntor 1P 25 A', unidade: 'un', quantidade: 1 }],
      leitura: { numero: '9', emitido_em: '2027-01-02', total: 760, soma: 760, fecha: true, nao_lidas: 0, avisos: [], frete: null, validade_dias: 5,
        linhas: [{ n: 0, descricao: 'CABO FLEX 10MM2', unidade: 'MT', quantidade: 75, valor_unitario: 10 }, { n: 1, descricao: 'DISJUNTOR 1PC 40A', unidade: 'UN', quantidade: 1, valor_unitario: 10 }] },
      sugestao: { faltaram: ['i2'], sobras: [1],
        itens: [{ id: 'i1', situacao: 'certo', linhas: [0], valor_unitario: 10, quantidade_cotada: 75, motivos: [], alternativa: false }, { id: 'i2', situacao: 'faltou', linhas: [], valor_unitario: null, motivos: [], alternativa: false }],
        pares: { i1: [], i2: [{ n: 0 }, { n: 1, valor_unitario: 10, quantidade_cotada: 1, alternativa: true, motivos: ['a corrente: pediu 25 A, a loja cotou 40 A'] }] } },
      atual: [],
    })
    api.confirmarOrcamentoMaterial.mockResolvedValue({ faltaram: ['Disjuntor 1P 25 A'], catalogo: null })
    render(<CotacaoFornecedores projetoId="p1" />)
    fireEvent.change(await screen.findByLabelText('Anexar orçamento de Alphatronic'), { target: { files: [new File(['x'], 'o.pdf', { type: 'application/pdf' })] } })
    expect((await screen.findByRole('alert')).textContent).toMatch(/não cotou 1 de 2 itens.*Disjuntor 1P 25 A/)
    expect(api.confirmarOrcamentoMaterial).not.toHaveBeenCalled()
    // Ligar à mão o disjuntor errado: avisa a diferença e continua contando como faltante.
    fireEvent.change(screen.getByLabelText('Linha do orçamento para Disjuntor 1P 25 A'), { target: { value: '1' } })
    expect(screen.getByText(/pediu 25 A, a loja cotou 40 A/)).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toMatch(/cotou produto diferente/)
    fireEvent.change(screen.getByLabelText('Preço de Cabo 10mm²'), { target: { value: '9,80' } })
    fireEvent.click(screen.getByText('Conferi, salvar com 1 faltando'))
    await waitFor(() => expect(api.confirmarOrcamentoMaterial).toHaveBeenCalled())
    const [, cot, corpo] = api.confirmarOrcamentoMaterial.mock.calls[0]
    expect(cot).toBe('c2')
    expect(corpo.atualizar_catalogo).toBe(false)
    expect(corpo.precos).toMatchObject([{ id: 'i1', valor_unitario: '9,80', alternativa: false, descricao_loja: 'CABO FLEX 10MM2' }, { id: 'i2', valor_unitario: '10', alternativa: true }])
    expect(await screen.findByText(/Alphatronic não cotou 1 item/)).toBeTruthy()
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
