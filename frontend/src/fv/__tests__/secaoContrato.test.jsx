import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

/**
 * 2026-12-05 — Seção Contrato (Formalização → Acordo aprovado).
 *  1. sem aceite: diz por quê, sem formulário;
 *  2. sem template: aponta Configurações → Templates;
 *  3. campos manuais vêm do padrão do template; pendências bloqueiam "Gerar";
 *  4. sem pendência gera e lista o nº; o corpo leva template, manuais e anexos.
 */
vi.mock('../providers/ProjetoProvider', () => ({ useProjeto: () => ({ projetoId: 'p1' }) }))
const api = vi.hoisted(() => ({
  obterContrato: vi.fn(), previaContrato: vi.fn(), gerarContrato: vi.fn(),
  rascunhoContratoPdf: vi.fn(), pdfDoContrato: vi.fn(),
  registrarEnvioContrato: vi.fn(), registrarAssinaturaContrato: vi.fn(), desfazerPassoContrato: vi.fn(), salvarItensPacote: vi.fn(),
  obterPastaClienteHomologacao: vi.fn(), registrarPastaClienteHomologacao: vi.fn(),
}))
vi.mock('../api/agregadosFvApi', () => api)

const { default: SecaoContrato } = await import('../componentes/SecaoContrato')

const TEMPLATE = {
  _id: 't1', nome: 'Contrato de serviço FV', versao: 2,
  valores_padrao: { 'manual.prazo_execucao': '30 dias' },
  campos_manuais: [
    { chave: 'manual.prazo_execucao', rotulo: 'Prazo de execução' },
    { chave: 'manual.escopo_servicos', rotulo: 'Serviços contratados' },
  ],
  anexos: [
    { id: 'anx_projeto', titulo: 'ANEXO — PROJETO', marcado_padrao: true },
    { id: 'anx_financeiro', titulo: 'ANEXO — RESUMO FINANCEIRO', marcado_padrao: false },
  ],
}
const tela = () => render(<MemoryRouter><SecaoContrato /></MemoryRouter>)

beforeEach(() => { Object.values(api).forEach((f) => f.mockReset()); api.obterPastaClienteHomologacao.mockResolvedValue({ ok: false, faltando: ['cpf_cnpj'] }) })

describe('SecaoContrato', () => {
  it('opção não aceita: explica e não mostra formulário', async () => {
    api.obterContrato.mockResolvedValue({ liberado: false, motivo: 'OPCAO_NAO_ACEITA', templates: [TEMPLATE], documentos: [] })
    tela()
    expect(await screen.findByText(/opção aceita pelo cliente/)).toBeTruthy()
    expect(screen.queryByText('Gerar contrato')).toBeNull()
    expect(api.previaContrato).not.toHaveBeenCalled()
  })

  it('sem template: aponta Configurações → Templates', async () => {
    api.obterContrato.mockResolvedValue({ liberado: true, motivo: null, templates: [], documentos: [] })
    tela()
    const link = await screen.findByText(/Criar em Configurações/)
    expect(link.getAttribute('href')).toBe('/configuracoes?aba=templates')
  })

  it('pendência bloqueia gerar; padrão do template preenche o campo', async () => {
    api.obterContrato.mockResolvedValue({ liberado: true, templates: [TEMPLATE], documentos: [] })
    api.previaContrato.mockResolvedValue({ pendencias: [{ campo: 'manual.escopo_servicos', rotulo: 'Serviços contratados' }] })
    tela()
    expect(await screen.findByText(/Faltam 1 dado/)).toBeTruthy()
    expect(screen.getByLabelText('Prazo de execução').value).toBe('30 dias')
    expect(screen.getByText('Gerar contrato').disabled).toBe(true)
    expect(screen.getByText('Ver rascunho').disabled).toBe(false)
  })

  it('sem pendência: gera e lista o contrato', async () => {
    api.obterContrato
      .mockResolvedValueOnce({ liberado: true, templates: [TEMPLATE], documentos: [] })
      .mockResolvedValue({ liberado: true, templates: [TEMPLATE], documentos: [
        { _id: 'd1', numero: 1, template_nome: 'Contrato de serviço FV', template_versao: 2, situacao: 'gerado', gerado_em: '2026-12-05T12:00:00Z', gerado_por_nome: 'Alice' },
      ] })
    api.previaContrato.mockResolvedValue({ pendencias: [] })
    api.gerarContrato.mockResolvedValue({ documento: { numero: 1 } })
    tela()
    // Espera os padrões do template entrarem: o efeito que os aplica roda depois
    // do 1º render e apagaria o que fosse digitado antes (falhava no CI lento).
    await waitFor(() => expect(screen.getByLabelText('Prazo de execução').value).toBe('30 dias'))
    fireEvent.change(screen.getByLabelText('Serviços contratados'), { target: { value: 'instalação completa' } })
    await waitFor(() => expect(screen.getByLabelText('Serviços contratados').value).toBe('instalação completa'))
    await waitFor(() => expect(screen.getByText('Todos os dados preenchidos.')).toBeTruthy())
    fireEvent.click(screen.getByText('Gerar contrato'))
    expect(await screen.findByText('Contrato nº 1 gerado.')).toBeTruthy()
    expect(api.gerarContrato).toHaveBeenCalledWith('p1', {
      template_id: 't1',
      manuais: { 'manual.prazo_execucao': '30 dias', 'manual.escopo_servicos': 'instalação completa' },
      anexos: ['anx_projeto'],
    })
    expect(screen.getByText('Contrato nº 1')).toBeTruthy()
    expect(screen.getByLabelText('Serviços contratados').value).toBe('instalação completa')
  })
})
