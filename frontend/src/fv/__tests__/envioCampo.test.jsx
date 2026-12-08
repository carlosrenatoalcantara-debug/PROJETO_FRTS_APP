import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

vi.mock('../api/agregadosFvApi', () => ({
  listarInstaladoresCampo: vi.fn(), listarEnviosCampo: vi.fn(), criarEnvioCampo: vi.fn(), revogarEnvioCampo: vi.fn(),
  listarAtivosCampo: vi.fn(), revelarSenhaCampo: vi.fn(),
}))
import * as api from '../api/agregadosFvApi'
import EnvioCampo, { linkWhatsApp, RegistradoEmCampo } from '../componentes/EnvioCampo'

const INST = { _id: 'u1', nome: 'Instalador Fictício', email: 'inst@teste.invalid', telefone: '(84) 90000-0000' }
beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset?.())
  api.listarInstaladoresCampo.mockResolvedValue({ instaladores: [INST] })
  api.listarEnviosCampo.mockResolvedValue({ envios: [] })
  api.listarAtivosCampo.mockResolvedValue({ ativos: [] })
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

describe('RegistradoEmCampo (entrega 3)', () => {
  const ATIVOS = [
    { _id: 'a1', codigo: 'INV-01', fabricante: 'Fictícia', modelo: 'INV-5K', numero_serie: 'SN1', logger_id: 'LG1', senha_definida: true, comissionado_por: 'campo:Instalador Fictício', registrado_em: '2026-12-07' },
    { _id: 'a2', codigo: 'MIC-01', fabricante: 'Fictícia', modelo: 'MIC', numero_serie: null, logger_id: null, senha_definida: false },
  ]
  it('lista série e datalogger; senha só ao pedir', async () => {
    api.listarAtivosCampo.mockResolvedValue({ ativos: ATIVOS })
    api.revelarSenhaCampo.mockResolvedValue({ senha: 'segredo1' })
    render(<RegistradoEmCampo projetoId="p1" />)
    expect(await screen.findByText('SN1')).toBeTruthy()
    expect(screen.getByText(/Instalador Fictício/)).toBeTruthy()
    expect(screen.queryByText('segredo1')).toBeNull()
    fireEvent.click(screen.getByText('mostrar senha'))
    expect(await screen.findByText('segredo1')).toBeTruthy()
    expect(api.revelarSenhaCampo).toHaveBeenCalledWith('p1', 'a1')
  })
  it('sem permissão: mostra a recusa do servidor', async () => {
    api.listarAtivosCampo.mockResolvedValue({ ativos: ATIVOS })
    api.revelarSenhaCampo.mockRejectedValue(new Error('Sem permissão: Engenharia'))
    render(<RegistradoEmCampo projetoId="p1" />)
    fireEvent.click(await screen.findByText('mostrar senha'))
    expect((await screen.findByRole('alert')).textContent).toMatch(/Sem permissão/)
  })
  it('nada registrado ainda: não aparece', async () => {
    api.listarAtivosCampo.mockResolvedValue({ ativos: [ATIVOS[1]] })
    const { container } = render(<RegistradoEmCampo projetoId="p1" />)
    await waitFor(() => expect(api.listarAtivosCampo).toHaveBeenCalled())
    expect(container.textContent).toBe('')
  })
})
