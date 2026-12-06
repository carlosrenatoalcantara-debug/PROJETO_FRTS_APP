import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'

/** Aba Templates das Configurações (2026-12-05). */
const api = vi.hoisted(() => ({
  catalogoTemplates: vi.fn(), listarTemplates: vi.fn(), criarTemplate: vi.fn(), salvarTemplate: vi.fn(),
  arquivarTemplate: vi.fn(), restaurarTemplate: vi.fn(), apagarTemplate: vi.fn(),
}))
const perm = vi.hoisted(() => ({ editar: true }))
vi.mock('../../../services/templatesApi', async (orig) => ({ ...(await orig()), ...api }))
vi.mock('../../../hooks/usePermissao', () => ({ usePermissao: () => ({ pode: () => perm.editar }) }))

import TemplatesConfig from '../TemplatesConfig'
import { problemasNoTexto } from '../../../services/templatesApi'

const CATALOGO = {
  campos: [
    { chave: 'cliente.nome', rotulo: 'Nome do cliente', grupo: 'Cliente', origem: 'sistema' },
    { chave: 'manual.prazo_execucao', rotulo: 'Prazo de execução', grupo: 'Na geração', origem: 'manual' },
  ],
  blocos: { assinaturas: 'Assinaturas', resumo_financeiro: 'Resumo' },
  tipos: ['contrato', 'orcamento'], modulos: ['fv', 'ev', 'geral'],
  modelos_iniciais: [{ chave: 'contrato_servico_fv', tipo: 'contrato', modulo: 'fv', nome: 'Contrato de serviço FV', descricao: 'd' }],
  modelos_sistema: [{ chave: 'orcamento_fv', tipo: 'orcamento', modulo: 'fv', nome: 'Orçamento / proposta FV', descricao: 'd' }],
}
const T1 = {
  _id: 't1', tipo: 'contrato', modulo: 'fv', nome: 'Contrato de serviço FV', descricao: '', titulo: 'CONTRATO',
  notas_internas: '', valores_padrao: {}, versao: 3, updatedAt: '2026-12-05T10:00:00Z', atualizado_por: 'Alice',
  secoes: [{ id: 'c01', tipo: 'clausula', titulo: '1. PARTES', texto: 'CONTRATANTE: ' }],
}

beforeEach(() => {
  vi.clearAllMocks()
  perm.editar = true
  api.catalogoTemplates.mockResolvedValue(CATALOGO)
  api.listarTemplates.mockResolvedValue([T1])
  api.salvarTemplate.mockResolvedValue({ ...T1, versao: 4 })
})

describe('Aba Templates', () => {
  it('1 · lista templates, modelos para começar e modelos do sistema (somente leitura)', async () => {
    render(<TemplatesConfig />)
    const lista = await screen.findByTestId('lista-templates')
    expect(within(lista).getByText('Contrato de serviço FV')).toBeTruthy()
    expect(within(lista).getByText(/v3 · .* · Alice/)).toBeTruthy()
    expect(screen.getByText('Criar a partir deste modelo')).toBeTruthy()
    expect(screen.getByText('Orçamento / proposta FV')).toBeTruthy()
    expect(screen.getByText('somente leitura')).toBeTruthy()
  })

  it('2 · sem permissão de editar: sem criar, editar nem arquivar', async () => {
    perm.editar = false
    render(<TemplatesConfig />)
    await screen.findByTestId('lista-templates')
    expect(screen.queryByText('+ Novo template')).toBe(null)
    expect(screen.queryByText('Editar')).toBe(null)
    expect(screen.queryByText('Criar a partir deste modelo')).toBe(null)
  })

  it('3 · criar a partir do modelo inicial abre o editor da cópia', async () => {
    api.criarTemplate.mockResolvedValue({ ...T1, _id: 't2', versao: 1 })
    render(<TemplatesConfig />)
    fireEvent.click(await screen.findByText('Criar a partir deste modelo'))
    await screen.findByTestId('editor-template')
    expect(api.criarTemplate).toHaveBeenCalledWith({ modelo_inicial: 'contrato_servico_fv' })
  })

  it('4 · clicar num campo insere {{campo}} no texto focado; salvar manda a versão', async () => {
    render(<TemplatesConfig />)
    fireEvent.click(await screen.findByText('Editar'))
    const texto = within(screen.getByTestId('secao-c01')).getByPlaceholderText('Texto da cláusula')
    fireEvent.focus(texto)
    texto.setSelectionRange(texto.value.length, texto.value.length)
    fireEvent.click(screen.getByText('Nome do cliente'))
    expect(texto.value).toBe('CONTRATANTE: {{cliente.nome}}')
    fireEvent.click(screen.getByText('Salvar template'))
    await waitFor(() => expect(api.salvarTemplate).toHaveBeenCalled())
    const [id, corpo] = api.salvarTemplate.mock.calls[0]
    expect(id).toBe('t1')
    expect(corpo.versao).toBe(3)
    expect(corpo.secoes[0].texto).toBe('CONTRATANTE: {{cliente.nome}}')
  })

  it('5 · campo desconhecido é apontado enquanto digita; erro do servidor aparece', async () => {
    api.salvarTemplate.mockRejectedValue(Object.assign(new Error('x'), { corpo: { erros: ['seção 1: campo desconhecido'] } }))
    render(<TemplatesConfig />)
    fireEvent.click(await screen.findByText('Editar'))
    const texto = within(screen.getByTestId('secao-c01')).getByPlaceholderText('Texto da cláusula')
    fireEvent.change(texto, { target: { value: 'oi {{cliente.cpf}}' } })
    expect(screen.getByText('campo desconhecido {{cliente.cpf}}')).toBeTruthy()
    fireEvent.click(screen.getByText('Salvar template'))
    expect(await screen.findByText('seção 1: campo desconhecido')).toBeTruthy()
  })

  it('6 · arquivar e apagar confirmam na própria linha (sem window.confirm)', async () => {
    const conf = vi.spyOn(window, 'confirm')
    render(<TemplatesConfig />)
    fireEvent.click(await screen.findByText('Arquivar'))
    expect(api.arquivarTemplate).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Cancelar'))
    expect(screen.queryByText('Confirmar')).toBeNull()
    api.arquivarTemplate.mockResolvedValue({ ...T1, arquivado: true })
    fireEvent.click(screen.getByText('Arquivar'))
    fireEvent.click(screen.getByText('Confirmar'))
    await waitFor(() => expect(api.arquivarTemplate).toHaveBeenCalledWith('t1'))
    api.apagarTemplate.mockResolvedValue({ sucesso: true })
    fireEvent.click(await screen.findByText('Apagar'))
    expect(screen.getByText(/Não dá para desfazer/)).toBeTruthy()
    fireEvent.click(screen.getByText('Confirmar'))
    await waitFor(() => expect(api.apagarTemplate).toHaveBeenCalledWith('t1'))
    expect(conf).not.toHaveBeenCalled()
    conf.mockRestore()
  })

  it('7 · validação local espelha o servidor', () => {
    const validas = new Set(['cliente.nome'])
    expect(problemasNoTexto('{{cliente.nome}}', validas)).toEqual([])
    expect(problemasNoTexto('{{cliente.cpf}}', validas)).toEqual(['campo desconhecido {{cliente.cpf}}'])
    expect(problemasNoTexto('{{cliente.nome', validas)).toHaveLength(1)
  })
})
