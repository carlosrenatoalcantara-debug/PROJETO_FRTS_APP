import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

// 2026-12-08 — a tela Projeto mostra e edita UC, rua, CEP e cidade DO PROJETO
// (teste com cliente de 2 usinas: só cidade/UF apareciam).
const salvarEtapa = vi.fn()
const PROJETO = {
  _id: 'p1', nome: 'Teste 3', clienteId: { nome: 'Fictícia', endereco_completo: 'Rua do Cadastro, 1' }, tipo_projeto: 'novo',
  localizacao: { endereco_completo: 'Rua da Albacora, 55', cep: '59000-000', cidade: 'Natal', estado: 'RN', temperatura_min_historica_c: 18 },
  fatura_extracao: { numero_cliente: '700999' },
  local_resolvido: { cidade: 'Natal', estado: 'RN' },
}
vi.mock('../componentes/MotivoSolicitacao', () => ({ default: () => null }))
vi.mock('../providers/ProjetoProvider', () => ({
  useProjeto: () => ({ projetoId: 'p1', projeto: PROJETO, carregando: false, erro: null, recarregar: vi.fn(), acoes: { salvarEtapa } }),
}))
import EtapaProjeto from '../paginas/etapas/EtapaProjeto'

beforeEach(() => salvarEtapa.mockReset().mockResolvedValue({}))

describe('EtapaProjeto — local da instalação', () => {
  it('mostra UC, rua, CEP e cidade do projeto', () => {
    render(<EtapaProjeto />)
    expect(screen.getByLabelText('UC (nº da unidade consumidora)').value).toBe('700999')
    expect(screen.getByLabelText('Endereço da instalação (rua e número)').value).toBe('Rua da Albacora, 55')
    expect(screen.getByLabelText('CEP').value).toBe('59000-000')
    expect(screen.getByLabelText('Cidade').value).toBe('Natal')
  })

  it('editar rua/CEP grava a localizacao inteira (sem perder clima); UC vai pela fatura', async () => {
    render(<EtapaProjeto />)
    fireEvent.change(screen.getByLabelText('Endereço da instalação (rua e número)'), { target: { value: 'Rua da Albacora, 57' } })
    fireEvent.change(screen.getByLabelText('UC (nº da unidade consumidora)'), { target: { value: '700998' } })
    fireEvent.click(screen.getByText('Salvar dados técnicos'))
    await waitFor(() => expect(salvarEtapa).toHaveBeenCalledTimes(2))
    expect(salvarEtapa).toHaveBeenCalledWith('fatura', { numero_cliente: '700998' })
    const loc = salvarEtapa.mock.calls.find(([e]) => e === 'localizacao')[1]
    expect(loc.endereco_completo === 'Rua da Albacora, 57' && loc.cep === '59000-000' && loc.temperatura_min_historica_c === 18).toBeTruthy()
  })
})
