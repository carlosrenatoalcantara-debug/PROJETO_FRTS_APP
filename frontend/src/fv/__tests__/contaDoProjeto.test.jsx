import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render as rtlRender, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

// 2026-12-22 — botão ao lado da UC: lê a conta DESTE projeto com a mesma leitura
// de Clientes e grava no projeto (nunca no cadastro do cliente). Dados fictícios.
const salvarEtapa = vi.fn()
const anexarConta = vi.fn()
const lerDadosDaConta = vi.fn()
const anexarContaDoCliente = vi.fn()

const PROJETO = {
  _id: 'p2', nome: 'Segundo endereço', tipo_projeto: 'novo',
  // Cadastro do cliente com a UC do 1º endereço…
  clienteId: { _id: 'c1', nome: 'Cliente Fictícia', numero_cliente: '9000000001' },
  // …e este projeto com UC própria, diferente.
  localizacao: { endereco_completo: 'Rua Exemplo B, 200', cidade: 'Cidade B', estado: 'RN' },
  fatura_extracao: { numero_cliente: '9000000002' },
}
vi.mock('../componentes/MotivoSolicitacao', () => ({ default: () => null }))
vi.mock('../providers/ProjetoProvider', () => ({
  useProjeto: () => ({ projetoId: 'p2', projeto: PROJETO, carregando: false, erro: null, recarregar: vi.fn(), acoes: { salvarEtapa, anexarConta } }),
}))
vi.mock('../../services/contasClienteApi', () => ({
  lerDadosDaConta: (...a) => lerDadosDaConta(...a),
  anexarConta: (...a) => anexarContaDoCliente(...a),
  MIMETYPES_CONTA: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
}))
import EtapaProjeto from '../paginas/etapas/EtapaProjeto'
const render = (ui) => rtlRender(<MemoryRouter>{ui}</MemoryRouter>)

const LIDA = { numeroCliente: '9000000002', distribuidora: 'COSERN', endereco: 'RUA EXEMPLO B, 200', consumoKwh: 400 }
const pdf = () => new File(['%PDF-1.4'], 'conta-b.pdf', { type: 'application/pdf' })
const escolher = (arquivo) => fireEvent.change(screen.getByTestId('arquivo-conta'), { target: { files: [arquivo] } })

beforeEach(() => {
  salvarEtapa.mockReset().mockResolvedValue({})
  anexarConta.mockReset()
  lerDadosDaConta.mockReset().mockResolvedValue(LIDA)
  anexarContaDoCliente.mockReset()
})

describe('EtapaProjeto — conta de energia do projeto', () => {
  it('o botão fica ao lado da UC', () => {
    render(<EtapaProjeto />)
    const uc = screen.getByLabelText('UC (nº da unidade consumidora)')
    const botao = screen.getByRole('button', { name: 'Ler conta de energia deste projeto' })
    expect(uc.closest('label').contains(botao)).toBe(true)
  })

  it('projeto com UC própria: lê pela mesma leitura de Clientes e grava NO PROJETO', async () => {
    anexarConta.mockResolvedValue({ aplicados: ['fatura_extracao.concessionaria', 'fatura_extracao.consumo_mensal_kwh'], mantidos: [], avisos: [] })
    render(<EtapaProjeto />)
    escolher(pdf())
    await waitFor(() => expect(anexarConta).toHaveBeenCalledTimes(1))
    expect(lerDadosDaConta).toHaveBeenCalledTimes(1)
    expect(anexarConta).toHaveBeenCalledWith({ dados: LIDA, arquivo_nome: 'conta-b.pdf', conflitos: 'perguntar' })
    expect(anexarContaDoCliente).not.toHaveBeenCalled()  // nada vai para o cadastro do cliente
    expect(salvarEtapa).not.toHaveBeenCalled()
    expect((await screen.findByRole('status')).textContent).toContain('2 campo(s) preenchido(s) neste projeto')
  })

  it('valor já digitado diferente: pergunta antes, nada é gravado até confirmar', async () => {
    const conflito = Object.assign(new Error('A conta traz valores diferentes'), {
      codigo: 'CONTA_CONFLITO',
      conflitos: [{ campo: 'fatura_extracao.numero_cliente', rotulo: 'UC', atual: '7777777777', lido: '9000000002' }],
    })
    anexarConta.mockRejectedValueOnce(conflito).mockResolvedValue({ aplicados: ['fatura_extracao.concessionaria'], mantidos: conflito.conflitos, avisos: [] })
    render(<EtapaProjeto />)
    escolher(pdf())
    const painel = await screen.findByRole('alertdialog', { name: 'Conta diverge do projeto' })
    expect(painel.textContent).toContain('7777777777')
    expect(painel.textContent).toContain('9000000002')
    expect(anexarConta).toHaveBeenCalledTimes(1)  // só a tentativa 'perguntar' (o servidor não gravou)

    fireEvent.click(screen.getByText('Manter os do projeto (preencher só o vazio)'))
    await waitFor(() => expect(anexarConta).toHaveBeenCalledTimes(2))
    expect(anexarConta.mock.calls[1][0].conflitos).toBe('manter')
    expect((await screen.findByRole('status')).textContent).toContain('1 mantido(s)')
  })

  it("'Substituir' só depois do clique do operador", async () => {
    const conflito = Object.assign(new Error('diverge'), { codigo: 'CONTA_CONFLITO',
      conflitos: [{ campo: 'fatura_extracao.tipo_ligacao', rotulo: 'Tipo de ligação', atual: 'Monofásico', lido: 'Trifásico' }] })
    anexarConta.mockRejectedValueOnce(conflito).mockResolvedValue({ aplicados: ['fatura_extracao.tipo_ligacao'], mantidos: [], avisos: [] })
    render(<EtapaProjeto />)
    escolher(pdf())
    await screen.findByRole('alertdialog')
    fireEvent.click(screen.getByText('Substituir pelos da conta'))
    await waitFor(() => expect(anexarConta).toHaveBeenCalledTimes(2))
    expect(anexarConta.mock.calls[1][0].conflitos).toBe('substituir')
  })

  it('Cancelar no conflito não grava nada', async () => {
    anexarConta.mockRejectedValueOnce(Object.assign(new Error('diverge'), { codigo: 'CONTA_CONFLITO',
      conflitos: [{ campo: 'fatura_extracao.numero_cliente', rotulo: 'UC', atual: '1', lido: '2' }] }))
    render(<EtapaProjeto />)
    escolher(pdf())
    await screen.findByRole('alertdialog')
    fireEvent.click(screen.getByText('Cancelar'))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(anexarConta).toHaveBeenCalledTimes(1)
  })

  it('com alteração digitada e não salva, o botão fica bloqueado', () => {
    render(<EtapaProjeto />)
    fireEvent.change(screen.getByLabelText('UC (nº da unidade consumidora)'), { target: { value: '123' } })
    expect(screen.getByRole('button', { name: 'Ler conta de energia deste projeto' }).disabled).toBe(true)
    expect(screen.getByText('Salve ou descarte as alterações antes de ler a conta.')).toBeTruthy()
  })

  it('arquivo que não é PDF/imagem é recusado sem chamar a leitura', async () => {
    render(<EtapaProjeto />)
    escolher(new File(['x'], 'conta.txt', { type: 'text/plain' }))
    expect((await screen.findByRole('alert')).textContent).toContain('PDF ou imagem')
    expect(lerDadosDaConta).not.toHaveBeenCalled()
  })
})
