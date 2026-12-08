import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

vi.mock('../api/agregadosFvApi', () => ({
  listarInstaladoresCampo: vi.fn(), listarEnviosCampo: vi.fn(), criarEnvioCampo: vi.fn(), revogarEnvioCampo: vi.fn(),
}))
import * as api from '../api/agregadosFvApi'
import EnvioCampo, { linkWhatsApp } from '../componentes/EnvioCampo'

const INST = { _id: 'u1', nome: 'Instalador Fictício', email: 'inst@teste.invalid', telefone: '(84) 90000-0000' }
beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset?.())
  api.listarInstaladoresCampo.mockResolvedValue({ instaladores: [INST] })
  api.listarEnviosCampo.mockResolvedValue({ envios: [] })
})

describe('EnvioCampo (Projeto Executivo)', () => {
  it('WhatsApp: acrescenta 55 e codifica o texto', () => {
    expect(linkWhatsApp('(84) 90000-0000', 'olá & link')).toBe('https://wa.me/5584900000000?text=ol%C3%A1%20%26%20link')
    expect(linkWhatsApp(null, 'x')).toBe(null)
  })

  it('envia ao instalador, mostra o link uma vez e o WhatsApp', async () => {
    api.criarEnvioCampo.mockResolvedValue({ link: 'https://x/campo/abc', texto: 'Olá link https://x/campo/abc',
      envio: { revisao: 1, instalador: INST, email: { enviado_em: '2026-12-07' } } })
    render(<EnvioCampo projetoId="p1" temExecutivo />)
    fireEvent.change(await screen.findByLabelText('Instalador'), { target: { value: 'u1' } })
    fireEvent.click(screen.getByText('Enviar para campo', { selector: 'button' }))
    await waitFor(() => expect(api.criarEnvioCampo).toHaveBeenCalledWith('p1', { instalador_id: 'u1', mostrar_preco: false, enviar_email: true }))
    expect(await screen.findByText('https://x/campo/abc')).toBeTruthy()
    expect(screen.getByText('enviar pelo WhatsApp').getAttribute('href')).toMatch(/^https:\/\/wa\.me\/5584900000000\?text=/)
    expect(screen.getByText(/E-mail enviado/)).toBeTruthy()
  })

  it('sem Executivo emitido ou sem instalador: avisa e não oferece envio', async () => {
    api.listarInstaladoresCampo.mockResolvedValue({ instaladores: [] })
    render(<EnvioCampo projetoId="p1" temExecutivo={false} />)
    expect(await screen.findByText(/Emita o Projeto Executivo/)).toBeTruthy()
    expect(await screen.findByText(/Nenhum instalador cadastrado/)).toBeTruthy()
    expect(screen.queryByText('Enviar para campo', { selector: 'button' })).toBe(null)
  })
})
