import { describe, it, expect, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import AliceCartao from '../componentes/AliceCartao'

/**
 * 2026-12-22 — cartão "Alice IA" na Homologação.
 *  1. sem a extensão: diz que não está instalada e mostra como instalar;
 *  2. com a extensão: "Enviar ao portal Cosern" dispara `alice:enviar`; o estado que a extensão manda aparece;
 *  3. a extensão chegando depois (evento `alice:pronta`) troca o cartão sem recarregar.
 */
describe('AliceCartao', () => {
  afterEach(() => { delete document.documentElement.dataset.aliceExtensao })

  it('sem a extensão: avisa e ensina a instalar', () => {
    render(<AliceCartao />)
    expect(screen.getByText('Alice IA')).toBeTruthy()
    expect(screen.getByAltText('Alice IA')).toBeTruthy()
    expect(screen.getByText(/não está instalada/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Enviar ao portal/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Como instalar' }))
    expect(screen.getByText(/Carregar sem compactação/)).toBeTruthy()
  })

  it('com a extensão: o botão pede o envio e mostra a resposta dela', () => {
    document.documentElement.dataset.aliceExtensao = '0.1.0'
    const pedido = vi.fn()
    window.addEventListener('alice:enviar', pedido)
    render(<AliceCartao />)
    fireEvent.click(screen.getByRole('button', { name: 'Enviar ao portal Cosern' }))
    expect(pedido).toHaveBeenCalledTimes(1)
    act(() => { window.dispatchEvent(new CustomEvent('alice:estado', { detail: 'Lendo a folha…' })) })
    expect(screen.getByRole('status').textContent).toBe('Lendo a folha…')
    window.removeEventListener('alice:enviar', pedido)
  })

  it('extensão que carrega depois do cartão: aparece o botão', () => {
    render(<AliceCartao />)
    expect(screen.queryByRole('button', { name: /Enviar ao portal/ })).toBeNull()
    act(() => { window.dispatchEvent(new CustomEvent('alice:pronta')) })
    expect(screen.getByRole('button', { name: 'Enviar ao portal Cosern' })).toBeTruthy()
  })

  it('publicada na loja: mostra "Instalar no Edge" no lugar das instruções', () => {
    render(<AliceCartao lojaUrl="https://microsoftedge.microsoft.com/addons/detail/x" />)
    expect(screen.getByRole('link', { name: 'Instalar no Edge' }).getAttribute('href')).toBe('https://microsoftedge.microsoft.com/addons/detail/x')
    expect(screen.queryByRole('button', { name: 'Como instalar' })).toBeNull()
  })

  it('marca o cartão para a extensão esconder o botão flutuante', () => {
    const { container } = render(<AliceCartao />)
    expect(container.querySelector('[data-alice-cartao]')).toBeTruthy()
  })
})
