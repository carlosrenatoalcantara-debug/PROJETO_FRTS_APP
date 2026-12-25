import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen as tela, within, fireEvent, waitFor, act } from '@testing-library/react'

const api = vi.hoisted(() => ({ buscarDeye: vi.fn(), salvarDeye: vi.fn(), removerDeye: vi.fn(), coletarDeye: vi.fn() }))
const growatt = vi.hoisted(() => ({ buscar: vi.fn(), salvar: vi.fn(), remover: vi.fn(), coletar: vi.fn() }))
const perm = vi.hoisted(() => ({ administra: true }))
vi.mock('../../../services/ei360Api', () => {
  const rota = (nome) => (f, ...a) => (f === 'deye' ? api[`${nome}Deye`](...a) : growatt[nome](...a))
  return { buscarConexao: rota('buscar'), salvarConexao: rota('salvar'), removerConexao: rota('remover'), coletarAgora: rota('coletar') }
})
vi.mock('../../../hooks/usePermissao', () => ({ usePermissao: () => ({ pode: () => perm.administra }) }))
vi.mock('../../ui/confirmarNaPagina', () => ({ confirmarNaPagina: vi.fn().mockResolvedValue(true) }))
import MonitoramentoConfig from '../MonitoramentoConfig'

const cartao = (titulo) => within(tela.getByRole('heading', { name: titulo }).parentElement.parentElement)
const screen = new Proxy({}, { get: (_o, k) => cartao('Deye (DeyeCloud)')[k] })
const base = { cifra_configurada: true, ativos: { total: 10, com_serie: 4 }, conexao: null }
const con = { conta: 'Empresa Fictícia', status: 'active', coletando: false, ultima_coleta: null, ultimo_status: 'never', ultimo_erro: null, resultado: null }
const preencher = () => {
  for (const [r, v] of [['AppId', '202600000000001'], ['AppSecret', 'segredo'], ['E-mail da conta DeyeCloud', 'a@teste.invalid'], ['Senha da conta DeyeCloud', 'senha']]) {
    fireEvent.change(screen.getByLabelText(r), { target: { value: v } })
  }
}

beforeEach(() => {
  perm.administra = true
  Object.values(api).forEach((f) => f.mockReset())
  Object.values(growatt).forEach((f) => f.mockReset())
  api.buscarDeye.mockResolvedValue(base)
  growatt.buscar.mockResolvedValue(base)
})
afterEach(() => vi.useRealTimers())

describe('MonitoramentoConfig', () => {
  it('conecta, limpa os campos e mostra as usinas', async () => {
    render(<MonitoramentoConfig />)
    await screen.findByLabelText('AppId')
    expect(screen.getByText('Conferir e salvar').closest('button').disabled).toBe(true)
    expect(screen.getByLabelText('AppSecret').type).toBe('password')
    preencher()
    api.salvarDeye.mockResolvedValue({ conta: 'Empresa Fictícia', usinas: 120 })
    api.buscarDeye.mockResolvedValue({ ...base, conexao: con })
    fireEvent.click(screen.getByText('Conferir e salvar'))
    expect(await screen.findByText('Conectado a Empresa Fictícia: 120 usinas encontradas.')).toBeTruthy()
    expect(api.salvarDeye).toHaveBeenCalledWith({ regiao: 'us', app_id: '202600000000001', app_secret: 'segredo', email: 'a@teste.invalid', senha: 'senha' })
    await waitFor(() => expect(screen.queryByLabelText('AppSecret')).toBeNull())
    fireEvent.click(screen.getByText('Trocar credencial'))
    expect(screen.getByLabelText('AppSecret').value).toBe('')
  })

  it('conta com mais de uma empresa: pede a escolha e reenvia', async () => {
    render(<MonitoramentoConfig />)
    await screen.findByLabelText('AppId')
    preencher()
    api.salvarDeye.mockRejectedValueOnce(Object.assign(new Error('Escolha qual usar.'), { empresas: [{ id: 7, nome: 'Um' }, { id: 8, nome: 'Dois' }] }))
    fireEvent.click(screen.getByText('Conferir e salvar'))
    fireEvent.change(await screen.findByLabelText('Empresa na DeyeCloud'), { target: { value: '8' } })
    api.salvarDeye.mockResolvedValue({ conta: 'Dois', usinas: 1 })
    fireEvent.click(screen.getByText('Conferir e salvar'))
    await screen.findByText('Conectado a Dois: 1 usina encontrada.')
    expect(api.salvarDeye.mock.calls[1][0].company_id).toBe(8)
  })

  it('sem chave de criptografia: avisa e não mostra o formulário', async () => {
    api.buscarDeye.mockResolvedValue({ ...base, cifra_configurada: false })
    render(<MonitoramentoConfig />)
    expect((await screen.findByRole('alert')).textContent).toMatch(/ENCRYPTION_KEY/)
    expect(screen.queryByLabelText('AppSecret')).toBeNull()
  })

  it('quem não administra só vê o estado', async () => {
    perm.administra = false
    api.buscarDeye.mockResolvedValue({ ...base, conexao: { ...con, ultimo_status: 'error', ultimo_erro: 'Deye respondeu HTTP 500.' } })
    render(<MonitoramentoConfig />)
    expect((await screen.findByRole('alert')).textContent).toMatch(/HTTP 500/)
    expect(screen.queryByText('Coletar agora')).toBeNull()
    expect(screen.queryByText('Desconectar')).toBeNull()
  })

  it('coleta: acompanha até terminar e mostra o que ficou de fora', async () => {
    vi.useFakeTimers()
    api.buscarDeye.mockResolvedValueOnce({ ...base, conexao: con }).mockResolvedValueOnce({ ...base, conexao: { ...con, coletando: true } })
      .mockResolvedValue({ ...base, conexao: { ...con, ultimo_status: 'ok', ultima_coleta: '2026-12-25T10:30:00Z', resultado: { recebidas: 60, novas: 60, atualizadas: 1, fora_da_conta: 2, series_repetidas: 1 } } })
    api.coletarDeye.mockResolvedValue({})
    render(<MonitoramentoConfig />)
    await act(async () => {})
    await act(async () => { fireEvent.click(screen.getByText('Coletar agora')) })
    expect(screen.getByRole('status').textContent).toMatch(/Buscando/)
    expect(screen.getByText('Coletar agora').closest('button').disabled).toBe(true)
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(screen.getByText(/60 dias novos gravados e 1 completado,/)).toBeTruthy()
    expect(screen.getByText(/2 equipamentos cadastrados não foram achados/)).toBeTruthy()
    expect(screen.getByText(/1 número de série está repetido/)).toBeTruthy()
    const n = api.buscarDeye.mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(20000) })
    expect(api.buscarDeye.mock.calls.length).toBe(n)
  })

  it('Growatt: só pede o token, conecta e avisa o que ficou de fora', async () => {
    render(<MonitoramentoConfig />)
    const g = cartao('Growatt')
    const campo = await g.findByLabelText('Token da Growatt')
    expect(campo.type).toBe('password')
    expect(g.queryByLabelText('Região da conta')).toBeNull()
    fireEvent.change(campo, { target: { value: 'tokenficticio0123456789' } })
    growatt.salvar.mockResolvedValue({ conta: 'Conta Growatt', equipamentos: 12 })
    growatt.buscar.mockResolvedValue({ ...base, conexao: { ...con, conta: 'Conta Growatt', ultimo_status: 'ok', ultima_coleta: '2026-12-25T10:30:00Z', resultado: { recebidas: 1, novas: 1, atualizadas: 0, fora_da_conta: 0, series_repetidas: 0, tipos_sem_suporte: 1, dias_pendentes: 3 } } })
    fireEvent.click(g.getByText('Conferir e salvar'))
    expect(await g.findByText('Growatt conectada: 12 equipamentos encontrados na conta.')).toBeTruthy()
    expect(growatt.salvar).toHaveBeenCalledWith({ token: 'tokenficticio0123456789' })
    expect(api.salvarDeye).not.toHaveBeenCalled()
    expect(g.queryByLabelText('Token da Growatt')).toBeNull()
    expect(g.getByText(/1 equipamento é de um tipo ainda não atendido/)).toBeTruthy()
    expect(g.getByText(/3 dias ficaram para a próxima coleta: a Growatt limitou/)).toBeTruthy()
  })
})
