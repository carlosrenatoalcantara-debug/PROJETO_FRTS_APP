import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

// 2026-12-08 — a tela Projeto mostra e edita UC, rua, CEP e cidade DO PROJETO
// (teste com cliente de 2 usinas: só cidade/UF apareciam).
const salvarEtapa = vi.fn()
const PROJETO = {
  _id: 'p1', nome: 'Teste 3', clienteId: { nome: 'Fictícia', endereco_completo: 'Rua do Cadastro, 1' }, tipo_projeto: 'novo',
  localizacao: { endereco_completo: 'Rua da Albacora, 55', cep: '59000-000', cidade: 'Natal', estado: 'RN', temperatura_min_historica_c: 18 },
  fatura_extracao: { numero_cliente: '700999' },
  local_resolvido: { cidade: 'Natal', estado: 'RN' },
}
vi.mock('../componentes/MotivoSolicitacao', () => ({ default: () => null }))
vi.mock('../../services/geocodingApi', () => ({ geocodificarEndereco: vi.fn(async () => null) }))
vi.mock('../../services/fvPadroesApi', () => ({ eficienciaPadraoConfigurada: vi.fn(async () => null) }))
vi.mock('../componentes/LocalInstalacao', () => ({ default: () => null }))
vi.mock('../providers/ProjetoProvider', () => ({
  useProjeto: () => ({ projetoId: 'p1', projeto: PROJETO, carregando: false, erro: null, recarregar: vi.fn(), acoes: { salvarEtapa } }),
}))
import EtapaProjeto, { coordenadasDoEnderecoNovo } from '../paginas/etapas/EtapaProjeto'

beforeEach(() => salvarEtapa.mockReset().mockResolvedValue({}))

describe('EtapaProjeto — local da instalação', () => {
  it('mostra UC, rua, CEP e cidade do projeto', () => {
    render(<EtapaProjeto />)
    expect(screen.getByLabelText('UC (nº da unidade consumidora)').value).toBe('700999')
    expect(screen.getByLabelText('Endereço da instalação (rua e número)').value).toBe('Rua da Albacora, 55')
    expect(screen.getByLabelText('CEP').value).toBe('59000-000')
    expect(screen.getByLabelText('Cidade').value).toBe('Natal')
  })

  it('editar rua/CEP grava a localizacao inteira (sem perder clima); UC vai pela fatura', async () => {
    render(<EtapaProjeto />)
    fireEvent.change(screen.getByLabelText('Endereço da instalação (rua e número)'), { target: { value: 'Rua da Albacora, 57' } })
    fireEvent.change(screen.getByLabelText('UC (nº da unidade consumidora)'), { target: { value: '700998' } })
    fireEvent.click(screen.getByText('Salvar dados técnicos'))
    await waitFor(() => expect(salvarEtapa).toHaveBeenCalledTimes(2))
    expect(salvarEtapa).toHaveBeenCalledWith('fatura', { numero_cliente: '700998' })
    const loc = salvarEtapa.mock.calls.find(([e]) => e === 'localizacao')[1]
    expect(loc.endereco_completo === 'Rua da Albacora, 57' && loc.cep === '59000-000' && loc.temperatura_min_historica_c === 18).toBeTruthy()
  })
})

describe('endereço novo × ponto confirmado (300 m)', () => {
  const confirmado = { ...PROJETO, localizacao: { ...PROJETO.localizacao, latitude: -5.8, longitude: -35.2,
    ponto_confirmado: { latitude: -5.8, longitude: -35.2, zoom: 19, confirmado_em: 'x' } } }
  const geo = (lat, lon) => async () => ({ lat, lon, geocoding_origem: 'nominatim_completo', geocoding_confianca: 0.9 })

  it('endereço corrigido a ~200 m: mantém o ponto (não troca coordenadas)', async () => {
    expect(await coordenadasDoEnderecoNovo(confirmado, { endereco_completo: 'Rua da Albacora, 75' }, geo(-5.8018, -35.2))).toBeNull()
  })
  it('endereço a ~1 km: coordenadas novas (o servidor derruba a confirmação)', async () => {
    const r = await coordenadasDoEnderecoNovo(confirmado, { endereco_completo: 'Outra Rua, 1', cidade: 'Natal' }, geo(-5.81, -35.2))
    expect(r).toMatchObject({ latitude: -5.81, longitude: -35.2, geocoding_origem: 'nominatim_completo' })
  })
  it('endereço não achado: nada muda', async () => {
    expect(await coordenadasDoEnderecoNovo(confirmado, { endereco_completo: 'x' }, async () => null)).toBeNull()
  })
  it('busca usa o endereço NOVO, não as coordenadas antigas', async () => {
    const g = vi.fn(geo(-5.9, -35.3))
    await coordenadasDoEnderecoNovo(PROJETO, { ...PROJETO.localizacao, latitude: -5.8, longitude: -35.2, endereco_completo: 'Rua Nova, 9' }, g)
    expect(g.mock.calls[0][0]).toContain('Rua Nova, 9')
  })
})
