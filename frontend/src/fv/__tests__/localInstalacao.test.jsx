import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

/** Local confirmado no mapa: opcional, e sem confirmação não há foto. Dados fictícios. */
vi.mock('@vis.gl/react-google-maps', () => ({
  useApiIsLoaded: () => true,
  Map: ({ children, onClick, onZoomChanged, defaultZoom }) => (
    <div data-testid="mapa" data-zoom={defaultZoom}>
      <button onClick={() => onClick({ detail: { latLng: { lat: -5.5, lng: -35.5 } } })}>clicar telhado</button>
      <button onClick={() => onZoomChanged({ detail: { zoom: 20.4 } })}>aproximar</button>
      {children}
    </div>
  ),
  Marker: () => null,
}))
vi.mock('../../utils/googleMapsKey', () => ({ temChaveGoogleMaps: () => true }))

import LocalInstalacao, { pontoConfirmado } from '../componentes/LocalInstalacao'

const LOC = { cidade: 'Cidade Teste', latitude: -5, longitude: -35, irradiancia_kwh_kwp_dia: 5.5 }
const salvar = vi.fn()
const montar = (p = {}) => render(
  <LocalInstalacao localizacao={LOC} latitude={-5} longitude={-35} origem="nominatim_completo"
    endereco="Rua Fictícia, 1" salvar={salvar} {...p} />)

describe('LocalInstalacao', () => {
  beforeEach(() => { vi.clearAllMocks(); salvar.mockResolvedValue({}) })

  it('fechado por padrão: não abre mapa nem grava nada', () => {
    montar()
    expect(screen.queryByTestId('mapa')).toBeNull()
    expect(document.body.textContent).toContain('sai sem foto aérea')
    expect(salvar).not.toHaveBeenCalled()
  })

  it('"É aqui" grava o ponto clicado, sem perder o resto da localização', async () => {
    montar()
    fireEvent.click(screen.getByText('Visualizar mapa'))
    fireEvent.click(screen.getByText('clicar telhado'))
    fireEvent.click(screen.getByText('aproximar'))
    fireEvent.click(screen.getByText('É aqui'))
    await waitFor(() => expect(salvar).toHaveBeenCalledTimes(1))
    expect(salvar.mock.calls[0][0]).toMatchObject({
      cidade: 'Cidade Teste', irradiancia_kwh_kwp_dia: 5.5,
      latitude: -5.5, longitude: -35.5, geocoding_origem: 'usuario_manual',
      ponto_confirmado: { latitude: -5.5, longitude: -35.5, zoom: 20 },
    })
    await waitFor(() => expect(screen.queryByTestId('mapa')).toBeNull())
  })

  it('centro da cidade: avisa e não deixa confirmar de longe', () => {
    montar({ origem: 'cidade_estado' })
    fireEvent.click(screen.getByText('Visualizar mapa'))
    expect(document.body.textContent).toContain('centro da cidade')
    expect(screen.getByText('É aqui').disabled).toBe(true)
    fireEvent.click(screen.getByText('aproximar'))
    expect(screen.getByText('É aqui').disabled).toBe(false)
  })

  it('confirmado: avisa que sai no orçamento e permite tirar', async () => {
    const localizacao = { ...LOC, ponto_confirmado: { latitude: -5, longitude: -35, zoom: 20, confirmado_em: '2026-12-20' } }
    montar({ localizacao })
    expect(document.body.textContent).toContain('sai no orçamento')
    fireEvent.click(screen.getByText('Tirar a foto do orçamento'))
    await waitFor(() => expect(salvar.mock.calls[0][0].ponto_confirmado).toBeNull())
  })

  it('ponto que não bate mais com o projeto não vale', () => {
    expect(pontoConfirmado({ ...LOC, latitude: -6, ponto_confirmado: { latitude: -5, longitude: -35, confirmado_em: 'x' } })).toBeNull()
  })

  it('erro ao salvar aparece e o mapa continua aberto', async () => {
    salvar.mockRejectedValue(new Error('Projeto congelado'))
    montar()
    fireEvent.click(screen.getByText('Visualizar mapa'))
    fireEvent.click(screen.getByText('É aqui'))
    expect((await screen.findByRole('alert')).textContent).toContain('Projeto congelado')
    expect(screen.getByTestId('mapa')).toBeTruthy()
  })
})
