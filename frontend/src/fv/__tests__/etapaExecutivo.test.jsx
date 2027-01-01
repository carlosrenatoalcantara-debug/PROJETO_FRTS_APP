import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

vi.mock('../api/agregadosFvApi', () => ({
  listarDocumentosTecnicos: vi.fn(), obterDocumentoTecnico: vi.fn(), emitirProjetoExecutivo: vi.fn(), obterMemorialCalculo: vi.fn(),
  listarInstaladoresCampo: vi.fn(async () => ({ instaladores: [] })), listarEnviosCampo: vi.fn(async () => ({ envios: [] })), listarAtivosCampo: vi.fn(async () => ({ ativos: [] })), revelarSenhaCampo: vi.fn(), resolverDivergenciaCampo: vi.fn(),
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
    // O botão nasce desabilitado enquanto a lista carrega: clicar antes perde o clique (CI lento).
    const botao = await screen.findByRole('button', { name: 'Emitir Projeto Executivo (Rev 00)' })
    await waitFor(() => expect(botao.disabled).toBe(false))
    fireEvent.click(botao)
    await waitFor(() => expect(api.emitirProjetoExecutivo).toHaveBeenCalledWith('p1'))
    expect(await screen.findByLabelText('Unifilar congelado')).toBeTruthy()
    expect(screen.getByText(/Versão congelada/)).toBeTruthy()
    expect(api.obterMemorialCalculo).not.toHaveBeenCalled()
  })

  it('abre o Executivo vigente com a lista de material congelada', async () => {
    const ex = { ...homolog, _id: 'd3', marco: 'executivo_emitido', revisao: 1 }
    api.listarDocumentosTecnicos.mockResolvedValue({ documentos: [homolog, { ...ex, _id: 'd2', revisao: 0 }, ex] })
    api.obterDocumentoTecnico.mockResolvedValue({ documento: { _id: 'd3', hash: 'h', unifilar_svg: null, memorial,
      lista_material: { impedimento: null, itens: [{ grupo: 'CC', descricao: 'Cabo 6', unidade: 'm', quantidade: null, origens: ['String 1'], material: { descricao: 'Cabo solar 6mm² 1,8kV', preco: 9.9 } }] } } })
    renderizar()
    expect(await screen.findByText('Lista de material — Rev 01')).toBeTruthy()
    expect(api.obterDocumentoTecnico).toHaveBeenCalledWith('p1', 'd3')
    expect(screen.getByText('Cabo solar 6mm² 1,8kV')).toBeTruthy()
    expect(screen.getByText('conforme obra')).toBeTruthy()
  })

  it('recusa do servidor aparece na tela', async () => {
    api.listarDocumentosTecnicos.mockResolvedValue({ documentos: [] })
    api.emitirProjetoExecutivo.mockRejectedValue(new Error('O memorial tem item não conforme: Voc máximo. Corrija antes de emitir.'))
    renderizar()
    const botao = await screen.findByRole('button', { name: /Emitir Projeto Executivo/ })
    await waitFor(() => expect(botao.disabled).toBe(false))
    fireEvent.click(botao)
    expect((await screen.findByRole('alert')).textContent).toMatch(/não conforme/)
  })
})
