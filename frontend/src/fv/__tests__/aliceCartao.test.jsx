import { describe, it, expect, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react'

const api = vi.hoisted(() => ({ obterFolhaHomologacao: vi.fn() }))
vi.mock('../api/agregadosFvApi', () => api)
const { default: AliceCartao, codigoFavorito, PORTAL_COSERN } = await import('../componentes/AliceCartao')

/**
 * 2026-12-22 — cartão "Alice IA" na Homologação.
 *  1. sem a extensão: favorito arrastável + "Enviar ao portal" (abre o portal ligado a esta aba);
 *  2. o portal pede a folha por mensagem: só a origem do portal recebe, lida na hora;
 *  3. com a extensão: o botão dispara `alice:enviar` e mostra o estado que ela manda.
 */
const PORTAL = 'https://gdneoenergiacosern.neoenergia.com'
describe('AliceCartao', () => {
  afterEach(() => { delete document.documentElement.dataset.aliceExtensao; vi.restoreAllMocks() })

  it('sem a extensão: favorito "Alice IA" com o código que carrega o painel do site', () => {
    render(<AliceCartao projetoId="p1" />)
    const fav = screen.getByTitle('Arraste para a barra de favoritos')
    expect(fav.getAttribute('href')).toBe(codigoFavorito(window.location.origin))
    expect(fav.getAttribute('href')).toMatch(/^javascript:.*\/alice\/alice\.js/)
    expect(screen.getByText(/arraste este botão/)).toBeTruthy()
  })

  it('Enviar ao portal: abre o portal COM opener e responde à mensagem do portal com a folha', async () => {
    const abrir = vi.spyOn(window, 'open').mockReturnValue(null)
    api.obterFolhaHomologacao.mockResolvedValue({ blocos: [{ chave: 'x' }] })
    render(<AliceCartao projetoId="p1" />)
    fireEvent.click(screen.getByRole('button', { name: 'Enviar ao portal Cosern' }))
    expect(abrir).toHaveBeenCalledWith(PORTAL_COSERN, 'alice-portal')   // sem 'noopener'
    const source = { postMessage: vi.fn() }
    window.dispatchEvent(new MessageEvent('message', { origin: PORTAL, data: { tipo: 'alice:pedir-folha' }, source }))
    await waitFor(() => expect(source.postMessage).toHaveBeenCalledWith({ tipo: 'alice:folha', projetoId: 'p1', folha: { blocos: [{ chave: 'x' }] } }, PORTAL))
    expect(api.obterFolhaHomologacao).toHaveBeenCalledWith('p1')
  })

  it('pedido de outra origem não recebe a folha', async () => {
    vi.spyOn(window, 'open').mockReturnValue(null)
    api.obterFolhaHomologacao.mockClear()
    render(<AliceCartao projetoId="p1" />)
    fireEvent.click(screen.getByRole('button', { name: 'Enviar ao portal Cosern' }))
    const source = { postMessage: vi.fn() }
    window.dispatchEvent(new MessageEvent('message', { origin: 'https://site-estranho.example', data: { tipo: 'alice:pedir-folha' }, source }))
    await new Promise((r) => setTimeout(r, 20))
    expect(source.postMessage).not.toHaveBeenCalled()
    expect(api.obterFolhaHomologacao).not.toHaveBeenCalled()
  })

  it('a extensão segue como opção, com as instruções', () => {
    render(<AliceCartao projetoId="p1" />)
    fireEvent.click(screen.getByRole('button', { name: 'Prefere a extensão do navegador?' }))
    expect(screen.getByText(/Carregar sem compactação/)).toBeTruthy()
  })

  it('com a extensão: o botão pede o envio e mostra a resposta dela', () => {
    document.documentElement.dataset.aliceExtensao = '0.2.0'
    const pedido = vi.fn()
    window.addEventListener('alice:enviar', pedido)
    render(<AliceCartao projetoId="p1" />)
    fireEvent.click(screen.getByRole('button', { name: 'Enviar ao portal Cosern' }))
    expect(pedido).toHaveBeenCalledTimes(1)
    act(() => { window.dispatchEvent(new CustomEvent('alice:estado', { detail: 'Lendo a folha…' })) })
    expect(screen.getByRole('status').textContent).toBe('Lendo a folha…')
    window.removeEventListener('alice:enviar', pedido)
  })

  it('extensão que carrega depois do cartão: troca para o modo extensão', () => {
    render(<AliceCartao projetoId="p1" />)
    act(() => { window.dispatchEvent(new CustomEvent('alice:pronta')) })
    expect(screen.getByText('Extensão pronta neste navegador.')).toBeTruthy()
  })

  it('marca o cartão para a extensão esconder o botão flutuante', () => {
    const { container } = render(<AliceCartao />)
    expect(container.querySelector('[data-alice-cartao]')).toBeTruthy()
  })
})
