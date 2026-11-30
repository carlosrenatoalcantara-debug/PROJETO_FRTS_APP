import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

/**
 * Irradiância com duas fontes: INPE/LABREN é o padrão, NASA POWER segue como
 * opção; ambas mostram o gráfico mensal. Falha do INPE não troca de fonte em
 * silêncio. Dados fictícios.
 */
const consultarIrradiancia = vi.fn()
vi.mock('../../services/fvPadroesApi', () => ({
  eficienciaPadraoConfigurada: () => Promise.resolve(null),
  politicaComercialFv: () => Promise.resolve({}),
}))
vi.mock('../api/agregadosFvApi', async (orig) => ({
  ...(await orig()),
  consultarIrradiancia: (...a) => consultarIrradiancia(...a),
  calcularDimensionamento: vi.fn(),
}))
let projetoAtual
vi.mock('../providers/ProjetoProvider', () => ({
  useProjeto: () => ({
    projetoId: 'p1', projeto: projetoAtual, carregando: false, erro: null,
    recarregar: vi.fn(), acoes: { salvarEtapa: vi.fn() },
  }),
}))
import EtapaDimensionamento from '../paginas/etapas/EtapaDimensionamento'

const MES = (base) => Object.fromEntries(['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
  .map((m, i) => [m, +(base + (i % 3) / 10).toFixed(2)]))
const INPE = {
  sucesso: true, fonte: 'inpe-labren', hsp_dia: 5.67, hsp_mensal: MES(5.5),
  inclinado_latitude: { hsp_dia: 5.7, hsp_mensal: MES(5.6) },
  ponto: { lat: -5.8005, lon: -35.249, uf: 'RN', distancia_km: 4.5 },
}
const NASA = { sucesso: true, fonte: 'nasa-power', hsp_dia: 5.9, hsp_mensal: MES(5.8) }

beforeEach(() => {
  consultarIrradiancia.mockReset()
  projetoAtual = {
    _id: 'p1', nome: 'Projeto', clienteId: { nome: 'Cliente' },
    localizacao: { cidade: 'Cidade X', estado: 'RN', latitude: -5.79, longitude: -35.2 },
    fatura_extracao: { consumo_mensal_kwh: 400 },
  }
})

describe('fonte da irradiância', () => {
  it('INPE é o padrão: consulta com fonte=inpe e a UF do projeto, adota o valor e mostra o gráfico', async () => {
    consultarIrradiancia.mockResolvedValue(INPE)
    render(<EtapaDimensionamento />)
    await waitFor(() => expect(screen.getByLabelText('HSP (kWh/m²·dia)').value).toBe('5.67'))
    expect(consultarIrradiancia).toHaveBeenCalledWith(expect.objectContaining({ fonte: 'inpe', uf: 'RN' }))
    expect(screen.getByRole('radio', { name: /INPE/ }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByTestId('grafico-hsp-mensal')).toBeTruthy()
    expect(screen.getByTestId('ponto-atlas').textContent).toMatch(/a 4.5 km/)
  })

  it('trocar para NASA consulta a NASA e troca o valor', async () => {
    consultarIrradiancia.mockResolvedValueOnce(INPE).mockResolvedValueOnce(NASA)
    render(<EtapaDimensionamento />)
    await waitFor(() => expect(screen.getByLabelText('HSP (kWh/m²·dia)').value).toBe('5.67'))
    fireEvent.click(screen.getByRole('radio', { name: /NASA/ }))
    await waitFor(() => expect(screen.getByLabelText('HSP (kWh/m²·dia)').value).toBe('5.9'))
    expect(consultarIrradiancia).toHaveBeenLastCalledWith(expect.objectContaining({ fonte: 'nasa', uf: null }))
    expect(screen.getByTestId('grafico-hsp-mensal')).toBeTruthy()
  })

  it('INPE sem ponto: mostra o motivo e oferece a NASA, sem trocar sozinho', async () => {
    consultarIrradiancia.mockRejectedValueOnce(new Error('INPE: nenhum ponto do Atlas INPE a menos de 15 km'))
    render(<EtapaDimensionamento />)
    await screen.findByText(/nenhum ponto do Atlas INPE/)
    expect(screen.getByLabelText('HSP (kWh/m²·dia)').value).toBe('')
    expect(consultarIrradiancia).toHaveBeenCalledTimes(1)
    consultarIrradiancia.mockResolvedValueOnce(NASA)
    fireEvent.click(screen.getByText('Usar NASA POWER'))
    await waitFor(() => expect(screen.getByLabelText('HSP (kWh/m²·dia)').value).toBe('5.9'))
  })

  it('pediu INPE e veio NASA (servidor antigo): marca NASA e avisa', async () => {
    consultarIrradiancia.mockResolvedValue(NASA)
    render(<EtapaDimensionamento />)
    await screen.findByText(/ainda não oferece o INPE/)
    expect(screen.getByRole('radio', { name: /NASA/ }).getAttribute('aria-checked')).toBe('true')
  })

  it('projeto que já usava NASA abre com NASA marcada', async () => {
    projetoAtual = { ...projetoAtual, localizacao: { ...projetoAtual.localizacao, fonte_irradiancia: 'nasa_power' } }
    consultarIrradiancia.mockResolvedValue(NASA)
    render(<EtapaDimensionamento />)
    await waitFor(() => expect(consultarIrradiancia).toHaveBeenCalledWith(expect.objectContaining({ fonte: 'nasa' })))
    expect(screen.getByRole('radio', { name: /NASA/ }).getAttribute('aria-checked')).toBe('true')
  })
})
