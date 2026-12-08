import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

vi.mock('../api/agregadosFvApi', () => ({
  listarDocumentosTecnicos: vi.fn(), obterDocumentoTecnico: vi.fn(), emitirProjetoExecutivo: vi.fn(), obterMemorialCalculo: vi.fn(),
  listarInstaladoresCampo: vi.fn(async () => ({ instaladores: [] })), listarEnviosCampo: vi.fn(async () => ({ envios: [] })), listarAtivosCampo: vi.fn(async () => ({ ativos: [] })), revelarSenhaCampo: vi.fn(),
  criarEnvioCampo: vi.fn(), revogarEnvioCampo: vi.fn(),
}))
import * as api from '../api/agregadosFvApi'
import EtapaExecutivo from '../paginas/etapas/EtapaExecutivo'

const renderizar = () => render(
  <MemoryRouter initialEntries={['/fv/projetos/p1/executivo']}>
    <Routes><Route path="/fv/projetos/:id/executivo" element={<EtapaExecutivo />} /></Routes>
  </MemoryRouter>,
)
const homolog = { _id: 'd1', marco: 'homologacao_enviada', revisao: 0, criado_em: '2026-12-07T12:00:00Z', situacao: 'completo' }
const memorial = { situacao: 'completo', identificacao: {}, premissas: [], secoes: [], lacunas: [], conclusao: null }

beforeEach(() => { Object.values(api).forEach((f) => f.mockReset()) })

describe('EtapaExecutivo', () => {
  it('lista versões congeladas e oferece a próxima revisão do Executivo', async () => {
    api.listarDocumentosTecnicos.mockResolvedValue({ documentos: [homolog] })
    renderizar()
    expect(await screen.findByText('Enviado à concessionária')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Emitir Projeto Executivo (Rev 00)' })).toBeTruthy()
  })

  it('emitir congela e abre a versão emitida, sem recalcular o memorial', async () => {
    api.listarDocumentosTecnicos.mockResolvedValueOnce({ documentos: [] })
      .mockResolvedValueOnce({ documentos: [{ ...homolog, _id: 'd2', marco: 'executivo_emitido' }] })
    api.emitirProjetoExecutivo.mockResolvedValue({ documento: { _id: 'd2' } })
    api.obterDocumentoTecnico.mockResolvedValue({ documento: { _id: 'd2', hash: 'abc', unifilar_svg: '<svg data-t="u"></svg>', memorial } })
    renderizar()
    fireEvent.click(await screen.findByRole('button', { name: 'Emitir Projeto Executivo (Rev 00)' }))
    await waitFor(() => expect(api.emitirProjetoExecutivo).toHaveBeenCalledWith('p1'))
    expect(await screen.findByLabelText('Unifilar congelado')).toBeTruthy()
    expect(screen.getByText(/Versão congelada/)).toBeTruthy()
    expect(api.obterMemorialCalculo).not.toHaveBeenCalled()
  })

  it('recusa do servidor aparece na tela', async () => {
    api.listarDocumentosTecnicos.mockResolvedValue({ documentos: [] })
    api.emitirProjetoExecutivo.mockRejectedValue(new Error('O memorial tem item não conforme: Voc máximo. Corrija antes de emitir.'))
    renderizar()
    fireEvent.click(await screen.findByRole('button', { name: /Emitir Projeto Executivo/ }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/não conforme/)
  })
})
