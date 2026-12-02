import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within, renderHook } from '@testing-library/react'
import PermissoesPorPessoa from '../PermissoesPorPessoa'
import { podeNivel, nivelEfetivo } from '../../../utils/rbacBlocos'
import { usePermissao } from '../../../hooks/usePermissao'
import { AuthContext } from '../../../context/AuthContext'

/**
 * Permissões por PESSOA e por BLOCO (2026-12-01): linhas = pessoas; abas
 * FV · EV · Sistema; Financeiro nas duas abas; EV sem homologação.
 */
const N4 = ['nenhum', 'visualizar', 'editar', 'aprovar']
const N3 = ['nenhum', 'visualizar', 'editar']
const BLOCOS = [
  { chave: 'fv.cadastro', aba: 'fv', rotulo: 'Cadastro', niveis: ['nenhum', 'visualizar', 'editar', 'administrar'] },
  { chave: 'fv.comercial', aba: 'fv', rotulo: 'Comercial', niveis: N4, rotuloNivel: { visualizar: 'ver (só preço de venda)' } },
  { chave: 'fv.homologacao', aba: 'fv', rotulo: 'Homologação', niveis: N3 },
  { chave: 'ev.cadastro', aba: 'ev', rotulo: 'Cadastro', niveis: N3 },
  { chave: 'ev.contrato', aba: 'ev', rotulo: 'Contrato', niveis: N3, emBreve: true },
  { chave: 'financeiro', aba: 'financeiro', rotulo: 'Financeiro', niveis: N4 },
  { chave: 'catalogo', aba: 'sistema', rotulo: 'Catálogo', niveis: N3 },
  { chave: 'configuracoes', aba: 'sistema', rotulo: 'Configurações', niveis: ['nenhum', 'visualizar', 'editar', 'administrar'] },
]
const padrao = { 'fv.cadastro': 'editar', 'fv.comercial': 'editar', 'fv.homologacao': 'visualizar',
  'ev.cadastro': 'editar', 'ev.contrato': 'editar', financeiro: 'nenhum', catalogo: 'visualizar', configuracoes: 'nenhum' }
const BIA = { _id: 'u2', nome: 'Bia', perfil: 'comercial', ativo: true, padrao,
  ajustes: { financeiro: 'visualizar' }, efetivas: { ...padrao, financeiro: 'visualizar' } }

const ok = (corpo) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(corpo) })

beforeEach(() => {
  global.fetch = vi.fn((url, init) => (init?.method === 'PUT'
    ? ok({ sucesso: true, alteracoes: { 'fv.homologacao': { de: 'visualizar', para: 'editar' } } })
    : ok({ sucesso: true, blocos: BLOCOS, pessoas: [BIA] })))
})

describe('PermissoesPorPessoa', () => {
  it('1 · linha por pessoa; FV mostra Financeiro (FV e EV) e marca o ajuste', async () => {
    render(<PermissoesPorPessoa />)
    const tabela = await screen.findByTestId('matriz-permissoes')
    expect(within(tabela).getByText('Bia')).toBeTruthy()
    expect(within(tabela).getByText('Homologação')).toBeTruthy()
    expect(within(tabela).getByText('FV e EV')).toBeTruthy()
    expect(screen.getAllByLabelText('ajuste')).toHaveLength(1)          // só o Financeiro difere do perfil
    expect(within(tabela).getByText('ver (só preço de venda)')).toBeTruthy()
  })

  it('2 · EV: sem homologação, contrato "em breve", Financeiro também aparece', async () => {
    render(<PermissoesPorPessoa />)
    await screen.findByTestId('matriz-permissoes')
    fireEvent.click(screen.getByRole('tab', { name: 'EV' }))
    const tabela = screen.getByTestId('matriz-permissoes')
    expect(within(tabela).queryByText('Homologação')).toBe(null)
    expect(within(tabela).getByText('em breve')).toBeTruthy()
    expect(within(tabela).getByText('Financeiro')).toBeTruthy()
  })

  it('3 · cada bloco só oferece os seus níveis; salvar envia as efetivas da pessoa', async () => {
    render(<PermissoesPorPessoa />)
    await screen.findByTestId('matriz-permissoes')
    const homol = screen.getByLabelText('Bia — Homologação')
    expect([...homol.options].map((o) => o.value)).toEqual(N3)
    const salvar = screen.getByText('Salvar').closest('button')
    expect(salvar.disabled).toBe(true)
    fireEvent.change(homol, { target: { value: 'editar' } })
    expect(salvar.disabled).toBe(false)
    fireEvent.click(salvar)
    await waitFor(() => {
      const put = global.fetch.mock.calls.find(([, i]) => i?.method === 'PUT')
      expect(put[0]).toBe('/api/gestao/permissoes/u2')
      expect(JSON.parse(put[1].body).efetivas['fv.homologacao']).toBe('editar')
    })
    expect(await screen.findByText(/1 alteração\(ões\) salva/)).toBeTruthy()
  })

  it('4 · "Padrão" volta ao perfil (retira o ajuste)', async () => {
    render(<PermissoesPorPessoa />)
    await screen.findByTestId('matriz-permissoes')
    fireEvent.click(screen.getByText('Padrão'))
    expect(screen.queryAllByLabelText('ajuste')).toHaveLength(0)
  })
})

describe('níveis e usePermissao', () => {
  it('5 · módulo antigo = maior nível dos seus blocos', () => {
    const ef = { 'fv.cadastro': 'visualizar', 'fv.engenharia': 'editar', financeiro: 'nenhum' }
    expect(nivelEfetivo(ef, 'fv')).toBe('editar')
    expect(podeNivel(ef, 'financeiro')).toBe(false)
    expect(podeNivel(ef, 'fv.engenharia', 'editar')).toBe(true)
    expect(podeNivel(ef, 'fv.engenharia', 'aprovar')).toBe(false)
  })

  it('6 · usePermissao usa /api/minhas-permissoes da pessoa', async () => {
    global.fetch = vi.fn(() => ok({ sucesso: true, efetivas: { 'fv.comercial': 'visualizar', financeiro: 'aprovar' } }))
    const wrapper = ({ children }) => (
      <AuthContext.Provider value={{ user: { _id: 'u9', perfil: 'comercial' } }}>{children}</AuthContext.Provider>
    )
    const { result } = renderHook(() => usePermissao(), { wrapper })
    await waitFor(() => expect(result.current.efetivas).toBeTruthy())
    expect(global.fetch).toHaveBeenCalledWith('/api/minhas-permissoes')
    expect(result.current.pode('fv.comercial', 'editar')).toBe(false)
    expect(result.current.pode('financeiro', 'aprovar')).toBe(true)
  })

  it('7 · sem login (legado) libera; o servidor decide', () => {
    const { result } = renderHook(() => usePermissao())
    expect(result.current.anonimo).toBe(true)
    expect(result.current.pode('configuracoes', 'administrar')).toBe(true)
  })
})
