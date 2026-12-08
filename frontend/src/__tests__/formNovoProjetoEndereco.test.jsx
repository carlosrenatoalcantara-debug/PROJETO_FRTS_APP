import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

// 2026-12-08 — 1º projeto = endereço do cliente; depois: sempre endereço/UC
// novos. Mesmo endereço = botão Ampliar do projeto existente (fora daqui).
const criarMock = vi.fn()
const enderecosMock = vi.fn()
vi.mock('../fv/api/agregadosFvApi', async (orig) => ({
  ...(await orig()),
  criarProjeto: (...a) => criarMock(...a),
  listarEnderecosDoCliente: (...a) => enderecosMock(...a),
  listarClientes: () => Promise.resolve([]),
}))

import FormNovoProjeto from '../fv/componentes/FormNovoProjeto'

const MATA = { projeto_id: 'p1', projeto_nome: 'Usina Mata', uc: '700123', endereco: 'Rua da Mata, 10', cidade: 'Natal', estado: 'RN' }

beforeEach(() => {
  criarMock.mockReset().mockResolvedValue({ _id: 'novo' })
  enderecosMock.mockReset()
})

const abrir = (aoCriar = vi.fn()) => { render(<FormNovoProjeto clienteIdInicial="cli-1" abertoInicial aoCriar={aoCriar} />); return aoCriar }

describe('FormNovoProjeto — endereço', () => {
  it('1º projeto: sem pergunta, usa o cadastro do cliente', async () => {
    enderecosMock.mockResolvedValue({ enderecos: [] })
    const aoCriar = abrir()
    await screen.findByText(/1º projeto do cliente/)
    expect(screen.queryByText(/use o botão/)).toBeNull()
    fireEvent.click(screen.getByText('Criar projeto'))
    await waitFor(() => expect(aoCriar).toHaveBeenCalledWith('novo'))
    expect(criarMock.mock.calls[0][0].endereco_de).toEqual({ origem: 'cliente' })
  })

  it('cliente com projeto: novo endereço envia a conta digitada', async () => {
    enderecosMock.mockResolvedValue({ enderecos: [MATA] })
    abrir()
    await screen.findByText(/use o botão/)
    fireEvent.change(screen.getByLabelText('UC / nº do cliente'), { target: { value: '700999' } })
    fireEvent.change(screen.getByLabelText('Endereço (rua e número)'), { target: { value: 'Rua da Albacora, 55' } })
    fireEvent.click(screen.getByText('Criar projeto'))
    await waitFor(() => expect(criarMock).toHaveBeenCalled())
    const { endereco_de } = criarMock.mock.calls[0][0]
    expect(endereco_de.origem).toBe('conta')
    expect(endereco_de.conta.numero_cliente === '700999' && endereco_de.conta.numeroCliente === '700999').toBeTruthy()
    expect(endereco_de.conta.endereco_completo).toBe('Rua da Albacora, 55')
  })

  it('cliente com projeto: não oferece ampliação aqui (é o botão Ampliar do projeto)', async () => {
    enderecosMock.mockResolvedValue({ enderecos: [MATA] })
    abrir()
    await screen.findByText(/use o botão/)
    expect(screen.queryByText(/Criar ampliação/)).toBeNull()
    expect(screen.queryByLabelText('Projeto a ampliar')).toBeNull()
  })

  it('erro do servidor (UC já usada) aparece como veio', async () => {
    enderecosMock.mockResolvedValue({ enderecos: [MATA] })
    criarMock.mockRejectedValue(Object.assign(new Error('Esta UC/endereço já é do projeto "Usina Mata".'), { codigo: 'ENDERECO_JA_TEM_PROJETO' }))
    abrir()
    await screen.findByText(/use o botão/)
    fireEvent.change(screen.getByLabelText('UC / nº do cliente'), { target: { value: '700123' } })
    fireEvent.click(screen.getByText('Criar projeto'))
    expect((await screen.findByRole('alert')).textContent).toMatch(/ENDERECO_JA_TEM_PROJETO/)
  })
})
