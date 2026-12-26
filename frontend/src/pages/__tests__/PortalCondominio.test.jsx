import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import PortalCondominio, { PortalSenha } from '../PortalCondominio'
import Acessos from '../../components/charge/Acessos'
import { comCredencial } from '../../services/http'

const DADOS = { nome: 'Síndico', locais: [{ _id: 'l1', nome: 'Condomínio Teste' }, { _id: 'l2', nome: 'Sem Mês' }],
  itens: [{ _id: 'f1', local_id: 'l1', mes: '2026-12', revisao: 2, pago_em: '2027-01-05', kwh: 269.244, valor_kwh: 1.053843, restituicao: 283.74 }] }
const resp = (status, corpo) => ({ ok: status < 400, status, json: async () => corpo })
let rotas; let chamadas
beforeEach(() => {
  sessionStorage.clear(); localStorage.clear(); chamadas = []; rotas = {}
  vi.stubGlobal('fetch', vi.fn(async (url, op = {}) => { chamadas.push({ url: String(url), ...op }); return rotas[String(url).replace('/api', '')] ?? resp(404, {}) }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.location.hash = '' })
const abrir = (tela) => render(<MemoryRouter>{tela}</MemoryRouter>)

describe('Área do síndico', () => {
  it('entra, mostra o mês fechado e guarda a sessão fora da da equipe', async () => {
    rotas = { '/charge-portal/entrar': resp(200, { token: 'T' }), '/charge-portal/relatorios': resp(200, DADOS) }
    abrir(<PortalCondominio />)
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 's@x.test' } })
    fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'x' } })
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }))
    expect(await screen.findByText('R$ 283,74')).toBeTruthy()
    expect(screen.getByText('12/2026, corrigido')).toBeTruthy()
    expect(screen.getByText('Pago em 05/01/2027')).toBeTruthy()
    expect(screen.getByText(/Ainda não há mês fechado/)).toBeTruthy()
    expect(chamadas.at(-1).headers.Authorization).toBe('Bearer T')
    expect(localStorage.length).toBe(0)
    fireEvent.click(screen.getByRole('button', { name: 'Sair' }))
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeTruthy()
    expect(sessionStorage.length).toBe(0)
  })
  it('sessão vencida volta para a entrada com aviso', async () => {
    sessionStorage.setItem('condominioSessao', 'velho')
    rotas = { '/charge-portal/relatorios': resp(401, { erro: 'Entre novamente.', codigo: 'SESSAO' }) }
    abrir(<PortalCondominio />)
    expect((await screen.findByRole('alert')).textContent).toBe('Entre novamente.')
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeTruthy()
  })
  it('cria a senha com o código do link', async () => {
    window.location.hash = '#abc'
    rotas = { '/charge-portal/senha': resp(200, { sucesso: true }) }
    abrir(<PortalSenha />)
    fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'Um-Teste-123' } })
    fireEvent.change(screen.getByLabelText('Repita a senha'), { target: { value: 'outra' } })
    fireEvent.click(screen.getByRole('button', { name: 'Criar senha' }))
    expect(screen.getByRole('alert').textContent).toMatch(/não são iguais/)
    expect(chamadas).toHaveLength(0)
    fireEvent.change(screen.getByLabelText('Repita a senha'), { target: { value: 'Um-Teste-123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Criar senha' }))
    expect(await screen.findByText('Senha criada')).toBeTruthy()
    expect(JSON.parse(chamadas[0].body)).toEqual({ token: 'abc', senha: 'Um-Teste-123' })
  })
  it('o login da equipe nunca vai para a área do síndico', () => {
    localStorage.setItem('accessToken', 'EQUIPE')
    expect(comCredencial('/api/charge-portal/relatorios', undefined)).toBeUndefined()
    expect(comCredencial('/api/charge/locais', undefined).headers.get('Authorization')).toBe('Bearer EQUIPE')
  })
  it('administrador cria o acesso e recebe o link', async () => {
    rotas = { '/charge/acessos': { ok: true, status: 200, json: async () => ({ itens: [], acesso: { nome: 'Ana' }, link: 'https://x.test/condominio/senha#abc' }) } }
    render(<Acessos locais={[{ _id: 'l1', nome: 'Condomínio Teste' }]} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Novo acesso' }))
    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Ana' } })
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'ana@x.test' } })
    expect(screen.getByRole('button', { name: 'Criar acesso' }).disabled).toBe(true)
    fireEvent.click(screen.getByLabelText('Condomínio Teste'))
    fireEvent.click(screen.getByRole('button', { name: 'Criar acesso' }))
    expect(await screen.findByText('https://x.test/condominio/senha#abc')).toBeTruthy()
    await waitFor(() => expect(JSON.parse(chamadas.find((c) => c.method === 'POST').body)).toEqual({ nome: 'Ana', email: 'ana@x.test', local_ids: ['l1'] }))
  })
})
