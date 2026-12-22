import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

/** Local no mapa (página Projeto, 22/12): aberto, obrigatório, exato × aproximado. Dados fictícios. */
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
const apiFetch = vi.fn()
vi.mock('../../services/http', () => ({ apiFetch: (...a) => apiFetch(...a) }))

import LocalInstalacao from '../componentes/LocalInstalacao'
import { pontoConfirmado, areaMinima, localExigido, faltaLocal, LOCAL_OBRIGATORIO_DESDE } from '../localDoProjeto'

const LOC = { cidade: 'Cidade Teste', latitude: -5, longitude: -35, irradiancia_kwh_kwp_dia: 5.5 }
const salvar = vi.fn()
const montar = (p = {}) => render(
  <LocalInstalacao localizacao={LOC} latitude={-5} longitude={-35} origem="nominatim_completo"
    endereco="Rua Fictícia, 1" salvar={salvar} projetoId="p1" {...p} />)
const confirmado = (extra = {}) => ({ ...LOC, ponto_confirmado: { latitude: -5, longitude: -35, zoom: 20, confirmado_em: '2026-12-22', ...extra } })

describe('LocalInstalacao', () => {
  beforeEach(() => {
    vi.clearAllMocks(); salvar.mockResolvedValue({})
    globalThis.URL.createObjectURL = vi.fn(() => 'blob:foto'); globalThis.URL.revokeObjectURL = vi.fn()
    apiFetch.mockResolvedValue({ ok: true, blob: async () => new Blob(['x']) })
  })

  it('sem ponto: mapa já aberto, sem botão para abrir, e nada gravado', () => {
    montar({ obrigatorio: true })
    expect(screen.getByTestId('mapa')).toBeTruthy()
    expect(screen.queryByText('Visualizar mapa')).toBeNull()
    expect(screen.getByTestId('status-local').textContent).toContain('Obrigatório')
    expect(salvar).not.toHaveBeenCalled()
  })

  it('projeto anterior à regra: avisa sem dizer obrigatório', () => {
    montar({ obrigatorio: false })
    expect(screen.getByTestId('status-local').textContent).toContain('anterior à regra')
  })

  it('"É aqui (local exato)" grava o ponto, a precisão e o resto da localização', async () => {
    montar()
    fireEvent.click(screen.getByText('clicar telhado'))
    fireEvent.click(screen.getByText('aproximar'))
    fireEvent.click(screen.getByText('É aqui (local exato)'))
    await waitFor(() => expect(salvar).toHaveBeenCalledTimes(1))
    expect(salvar.mock.calls[0][0]).toMatchObject({
      cidade: 'Cidade Teste', irradiancia_kwh_kwp_dia: 5.5,
      latitude: -5.5, longitude: -35.5, geocoding_origem: 'usuario_manual',
      ponto_confirmado: { latitude: -5.5, longitude: -35.5, zoom: 20, precisao: 'exato' },
    })
  })

  it('centro da cidade: exato só de perto; aproximado vale de longe', async () => {
    montar({ origem: 'cidade_estado' })
    expect(document.body.textContent).toContain('centro da cidade')
    expect(screen.getByText('É aqui (local exato)').disabled).toBe(true)
    fireEvent.click(screen.getByText('Local aproximado (cidade)'))
    await waitFor(() => expect(salvar).toHaveBeenCalledTimes(1))
    expect(salvar.mock.calls[0][0].ponto_confirmado).toMatchObject({ precisao: 'aproximado', zoom: 14 })
  })

  it('confirmado: imagem fixa em vez do mapa interativo; "Editar local" reabre', async () => {
    montar({ localizacao: confirmado() })
    expect(screen.queryByTestId('mapa')).toBeNull()
    expect(await screen.findByTestId('foto-fixa')).toBeTruthy()
    expect(apiFetch.mock.calls[0][0]).toContain('/api/projetos-fv/p1/proposta/foto-local?v=2026-12-22')
    expect(screen.getByTestId('status-local').textContent).toContain('foto aérea sai na proposta')
    expect(screen.queryByText('Tirar a foto do orçamento')).toBeNull()
    fireEvent.click(screen.getByText('Editar local'))
    expect(screen.getByTestId('mapa')).toBeTruthy()
    fireEvent.click(screen.getByText('Cancelar'))
    expect(screen.queryByTestId('mapa')).toBeNull()
  })

  it('aproximado: diz que a proposta sai sem foto', () => {
    montar({ localizacao: confirmado({ precisao: 'aproximado' }) })
    expect(screen.getByTestId('status-local').textContent).toContain('sem foto aérea')
  })

  it('imagem fixa indisponível: avisa e continua confirmado', async () => {
    apiFetch.mockResolvedValue({ ok: false, status: 502 })
    montar({ localizacao: confirmado() })
    expect(await screen.findByTestId('foto-fixa-indisponivel')).toBeTruthy()
  })

  it('sem coordenadas: pede o endereço em vez do mapa', () => {
    montar({ latitude: null, longitude: null })
    expect(screen.queryByTestId('mapa')).toBeNull()
    expect(document.body.textContent).toContain('Preencha o endereço')
  })

  it('erro ao salvar aparece e o mapa continua aberto', async () => {
    salvar.mockRejectedValue(new Error('Projeto congelado'))
    montar()
    fireEvent.click(screen.getByText('aproximar'))
    fireEvent.click(screen.getByText('É aqui (local exato)'))
    expect((await screen.findByRole('alert')).textContent).toContain('Projeto congelado')
    expect(screen.getByTestId('mapa')).toBeTruthy()
  })
})

describe('localDoProjeto', () => {
  const p = { latitude: -5, longitude: -35, confirmado_em: 'x' }
  it('confirmação vale até 300 m das coordenadas do projeto', () => {
    expect(pontoConfirmado({ ...LOC, latitude: -5.0025, ponto_confirmado: p })?.precisao).toBe('exato')
    expect(pontoConfirmado({ ...LOC, latitude: -5.003, ponto_confirmado: p })).toBeNull()
    expect(pontoConfirmado({ ...LOC, latitude: -6, ponto_confirmado: p })).toBeNull()
  })
  it('obrigatório só para projetos criados a partir do corte', () => {
    const antes = new Date(LOCAL_OBRIGATORIO_DESDE.getTime() - 1).toISOString()
    expect(localExigido({ createdAt: antes })).toBe(false)
    expect(localExigido({ createdAt: LOCAL_OBRIGATORIO_DESDE.toISOString() })).toBe(true)
    expect(faltaLocal({ createdAt: LOCAL_OBRIGATORIO_DESDE.toISOString(), localizacao: LOC })).toBe(true)
    expect(faltaLocal({ createdAt: LOCAL_OBRIGATORIO_DESDE.toISOString(), localizacao: confirmado({ precisao: 'aproximado' }) })).toBe(false)
  })
  it('área: 5 m²/kWp, da Necessidade ou estimada pelo consumo', () => {
    expect(areaMinima({ potenciaKwp: 6.2 })).toEqual({ kwp: 6.2, area_m2: 31, origem: 'necessidade' })
    // 600 ÷ (5 × 30 × 0,8) = 5 kWp → 25 m²
    expect(areaMinima({ consumo: 600, hsp: 5, eficiencia: 0.8 })).toEqual({ kwp: 5, area_m2: 25, origem: 'estimativa' })
    expect(areaMinima({ consumo: 600, hsp: null, eficiencia: 0.8 }).falta).toEqual(['HSP do local'])
    expect(areaMinima({ consumo: 0, hsp: 5, eficiencia: 0 }).falta).toEqual(['consumo', 'eficiência'])
  })
})
