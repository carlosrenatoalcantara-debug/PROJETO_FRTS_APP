import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

/**
 * 2026-12-05 — Folha de homologação.
 *  1. sem motivo: mostra a sugestão; escolher grava o motivo;
 *  2. Copiar põe o valor na área de transferência; campo sem valor não copia;
 *  3. campo digitável grava ao sair, só se mudou; vazio = null.
 */
const api = vi.hoisted(() => ({ obterFolhaHomologacao: vi.fn(), salvarFolhaHomologacao: vi.fn(), pedirAoComercialHomologacao: vi.fn(), obterPastaClienteHomologacao: vi.fn().mockResolvedValue({ ok: false, faltando: ['cpf_cnpj'] }) }))
vi.mock('../api/agregadosFvApi', () => api)
const { default: FolhaHomologacao } = await import('../componentes/FolhaHomologacao')

const MOTIVOS = [
  { chave: 'ligacao_nova', rotulo: '1. Ligação Nova - Conexão - MMGD', ajuda: 'sem ligação' },
  { chave: 'modificacao_contratual_conexao', rotulo: '2. Modificação Contratual com Conexão MMGD', ajuda: 'cativo vira GD' },
]
const base = (extra = {}) => ({
  motivo: null, motivo_sugerido: 'modificacao_contratual_conexao', motivos: MOTIVOS,
  modalidades: [{ chave: 'compensacao_local', rotulo: 'Compensação local' }], ramal_tipos: [], ramal_isolacoes: [],
  dados: {}, faltando: [{ chave: 'motivo', rotulo: 'Motivo da solicitação' }],
  blocos: [{ chave: 'identificacao', titulo: 'Identificação', campos: [
    { chave: 'motivo', rotulo: 'Motivo da solicitação', valor: null, origem: 'folha', obrigatorio: true },
    { chave: 'documento', rotulo: 'CPF/CNPJ', valor: '12345678901', origem: 'sistema', obrigatorio: true },
    { chave: 'celular', rotulo: 'Celular do titular', valor: null, origem: 'sistema', obrigatorio: true },
    { chave: 'uc_numero', rotulo: 'Número', valor: '299', origem: 'sistema', obrigatorio: true, padrao: '299', acao: 'conferir' },
    { chave: 'uc_bairro', rotulo: 'Bairro', valor: null, origem: 'sistema', obrigatorio: true, acao: 'portal' },
  ] }, { chave: 'coordenadas', titulo: 'Coordenadas', campos: [
    { chave: 'latitude', rotulo: 'Latitude', valor: `-5° 47' 42,12"`, origem: 'derivado', obrigatorio: true,
      partes: [{ rotulo: 'graus', valor: '-5' }, { rotulo: 'min', valor: '47' }, { rotulo: 'seg', valor: '42,12' }] },
  ] }],
  ...extra,
})

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset())
  api.obterPastaClienteHomologacao.mockResolvedValue({ ok: false, faltando: ['cpf_cnpj'] })
  Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue() } })
})

describe('FolhaHomologacao', () => {
  it('motivo é só leitura: sugere e manda escolher no Projeto', async () => {
    api.obterFolhaHomologacao.mockResolvedValue(base())
    render(<FolhaHomologacao projetoId="p1" />)
    expect(await screen.findByText(/Não escolhido — sugestão: 2\. Modificação Contratual/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Escolher no Projeto' }).getAttribute('href')).toBe('/fv/projetos/p1/projeto')
    expect(screen.queryByRole('combobox', { name: 'Motivo da solicitação' })).toBeNull()
  })

  it('motivo escolhido aparece com a ajuda', async () => {
    api.obterFolhaHomologacao.mockResolvedValue(base({ motivo: 'ligacao_nova', faltando: [] }))
    render(<FolhaHomologacao projetoId="p1" />)
    expect(await screen.findByText('1. Ligação Nova - Conexão - MMGD')).toBeTruthy()
    expect(screen.getByText(/sem ligação/)).toBeTruthy()
    expect(api.salvarFolhaHomologacao).not.toHaveBeenCalled()
  })

  it('cópia na folha diferente do Projeto: avisa e "Usar o do projeto" apaga a cópia', async () => {
    const f = base({ faltando: [], dados: { uc_codigo: '1212121212' } })
    f.blocos[0].campos.push({ chave: 'uc_codigo', rotulo: 'Código da unidade consumidora', valor: '1212121212', origem: 'folha', obrigatorio: true,
      padrao: '99999999999', acao: 'preencher', divergente_do_projeto: true, valor_projeto: '99999999999' })
    api.obterFolhaHomologacao.mockResolvedValue(f)
    api.salvarFolhaHomologacao.mockResolvedValue(base({ faltando: [] }))
    render(<FolhaHomologacao projetoId="p1" />)
    expect(await screen.findByText(/Digitado aqui é diferente do Projeto \(99999999999\)/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Usar o do projeto' }))
    await waitFor(() => expect(api.salvarFolhaHomologacao).toHaveBeenCalledWith('p1', { uc_codigo: null }))
  })

  it('sem permissão: aviso aparece, botão não', async () => {
    const f = base({ faltando: [] })
    f.blocos[0].campos.push({ chave: 'uc_codigo', rotulo: 'Código da unidade consumidora', valor: '1', origem: 'folha', divergente_do_projeto: true, valor_projeto: '2' })
    api.obterFolhaHomologacao.mockResolvedValue(f)
    render(<FolhaHomologacao projetoId="p1" podeEditar={false} />)
    expect(await screen.findByText(/diferente do Projeto \(2\)/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Usar o do projeto' })).toBeNull()
  })

  it('Copiar leva o valor; sem valor não copia', async () => {
    api.obterFolhaHomologacao.mockResolvedValue(base())
    render(<FolhaHomologacao projetoId="p1" />)
    fireEvent.click(await screen.findByLabelText('Copiar CPF/CNPJ'))
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith('12345678901'))
    expect(await screen.findByText('Copiado')).toBeTruthy()
    expect(screen.getByLabelText('Copiar Celular do titular').disabled).toBe(true)
    expect(screen.getByText('falta no cadastro')).toBeTruthy()
  })

  it('bloqueio: pede ao comercial e mostra o pedido em aberto', async () => {
    const bloq = [{ codigo: 'SEM_DOCUMENTO', texto: 'Falta o CPF/CNPJ do titular.' }]
    api.obterFolhaHomologacao.mockResolvedValue(base({ bloqueios: bloq }))
    api.pedirAoComercialHomologacao.mockResolvedValue(base({ bloqueios: bloq,
      pedido_comercial: { em: '2026-12-05T12:00:00Z', por: 'Alice', atendido_em: null } }))
    render(<FolhaHomologacao projetoId="p1" />)
    expect(await screen.findByText('Homologação bloqueada')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Observação ao comercial'), { target: { value: 'urgente' } })
    fireEvent.click(screen.getByText('Pedir ao comercial'))
    await waitFor(() => expect(api.pedirAoComercialHomologacao).toHaveBeenCalledWith('p1', 'urgente'))
    expect(await screen.findByText(/aguardando/)).toBeTruthy()
    expect(screen.queryByText('Pedir ao comercial')).toBeNull()
  })

  it('coordenadas: uma linha e um Copiar por eixo', async () => {
    api.obterFolhaHomologacao.mockResolvedValue(base())
    render(<FolhaHomologacao projetoId="p1" />)
    fireEvent.click(await screen.findByLabelText('Copiar Latitude'))
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith(`-5° 47' 42,12"`))
    expect(screen.queryByLabelText('Copiar Latitude seg')).toBeNull()
  })

  it('etiqueta o que preencher, conferir e o que o portal traz', async () => {
    api.obterFolhaHomologacao.mockResolvedValue(base())
    const { container } = render(<FolhaHomologacao projetoId="p1" />)
    await screen.findByText('Bairro')
    expect(container.querySelector('[data-acao="portal"]').textContent).toMatch(/vem do portal/)
    expect(container.querySelector('[data-acao="portal"]').textContent).not.toMatch(/falta no cadastro/)
  })

  it('pré-preenchido aparece no campo; grava ao sair só se mudou', async () => {
    api.obterFolhaHomologacao.mockResolvedValue(base())
    api.salvarFolhaHomologacao.mockResolvedValue(base({ dados: { uc_numero: '12' } }))
    render(<FolhaHomologacao projetoId="p1" />)
    const campo = await screen.findByLabelText('Editar Número')
    expect(campo.value).toBe('299')
    fireEvent.blur(campo)
    expect(api.salvarFolhaHomologacao).not.toHaveBeenCalled()
    fireEvent.change(campo, { target: { value: ' 12 ' } })
    fireEvent.blur(campo)
    await waitFor(() => expect(api.salvarFolhaHomologacao).toHaveBeenCalledWith('p1', { uc_numero: '12' }))
  })
})

describe('equipamento pré-existente', () => {
  it('fica numa caixa própria, antes do equipamento novo; sem existente, não há caixa', async () => {
    vi.mock('../../components/equipamentos/BotaoSafira', () => ({ default: () => null }))
    const ex = 'Existente (já instalado e homologado) — 20 módulos'
    const nv = 'Novo (esta solicitação) — 40 módulos'
    api.obterFolhaHomologacao.mockResolvedValue(base({ motivo: 'modificacao_contratual_conexao', blocos: [{ chave: 'equipamentos', titulo: 'Dados da Solicitação', campos: [
      { chave: 'existente_modulo_1', rotulo: 'Módulo', valor: 'Jinko · JKM550 · 20 un.', origem: 'sistema', obrigatorio: true, grupo: ex, partes: [{ rotulo: 'modelo', valor: 'JKM550' }] },
      { chave: 'modulo_1', rotulo: 'Módulo', valor: 'Osda · ODA620 · 40 un.', origem: 'sistema', obrigatorio: true, grupo: nv, partes: [{ rotulo: 'modelo', valor: 'ODA620' }] },
    ] }] }))
    const { container } = render(<FolhaHomologacao projetoId="p1" />)
    const caixa = await screen.findByRole('group', { name: 'Equipamento pré-existente' })
    expect(caixa.textContent).toContain('JKM550')
    expect(caixa.textContent).not.toContain('ODA620')
    const secao = container.querySelector('[data-bloco="equipamentos"]')
    expect(secao.textContent.indexOf('JKM550')).toBeLessThan(secao.textContent.indexOf('ODA620'))
  })
  it('sem equipamento existente não mostra a caixa', async () => {
    api.obterFolhaHomologacao.mockResolvedValue(base({ motivo: 'ligacao_nova', blocos: [{ chave: 'equipamentos', titulo: 'Dados da Solicitação', campos: [
      { chave: 'modulo_1', rotulo: 'Módulo', valor: 'Osda · ODA620 · 40 un.', origem: 'sistema', obrigatorio: true, partes: [{ rotulo: 'modelo', valor: 'ODA620' }] },
    ] }] }))
    render(<FolhaHomologacao projetoId="p1" />)
    await screen.findByText('ODA620')
    expect(screen.queryByRole('group', { name: 'Equipamento pré-existente' })).toBeNull()
  })
})
