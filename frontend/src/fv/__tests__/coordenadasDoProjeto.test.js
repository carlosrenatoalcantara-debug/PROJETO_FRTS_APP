import { describe, it, expect, vi } from 'vitest'
import { resolverCoordenadas, cidadeUfDoProjeto } from '../coordenadasDoProjeto'

/** Sem lat/lon gravadas, o projeto ainda sabe onde fica. Dados fictícios. */
const achou = (lat, lon, origem = 'nominatim_completo') => ({ lat, lon, geocoding_origem: origem, geocoding_confianca: 0.9 })

describe('resolverCoordenadas', () => {
  it('coordenadas gravadas vencem e não regravam', async () => {
    const geo = vi.fn()
    const r = await resolverCoordenadas({ localizacao: { latitude: -5.8, longitude: -35.2 } }, geo)
    expect(r).toMatchObject({ latitude: -5.8, longitude: -35.2, gravar: false })
    expect(geo).not.toHaveBeenCalled()
  })

  it('usa as coordenadas da conta de energia sem geocodificar', async () => {
    const geo = vi.fn()
    const r = await resolverCoordenadas({ fatura_extracao: { latitude: -5.1, longitude: -36.6 } }, geo)
    expect(r).toMatchObject({ latitude: -5.1, longitude: -36.6, origem: 'conta', origemGravar: null, gravar: true })
    expect(geo).not.toHaveBeenCalled()
  })

  it('geocodifica o endereço da conta com cidade/UF', async () => {
    const geo = vi.fn(async () => achou(-5.79, -35.21))
    const r = await resolverCoordenadas({ fatura_extracao: { endereco: 'Rua Fictícia 10', cidade: 'Natal', estado: 'RN' } }, geo)
    expect(geo).toHaveBeenCalledWith('Rua Fictícia 10, Natal, RN, Brasil')
    expect(r).toMatchObject({ latitude: -5.79, origem: 'nominatim_completo', gravar: true })
  })

  it('endereço não encontrado (zona rural): cai para o centro da cidade, com a origem declarada', async () => {
    const geo = vi.fn(async (q) => (q.startsWith('Sítio') ? null : achou(-5.47, -36.83)))
    const r = await resolverCoordenadas({ localizacao: { endereco_completo: 'Sítio Fictício, zona rural', cidade: 'Currais Novos', estado: 'RN' } }, geo)
    expect(geo).toHaveBeenLastCalledWith('Currais Novos, RN, Brasil')
    expect(r).toMatchObject({ latitude: -5.47, origem: 'cidade_estado', gravar: true })
  })

  it('sem endereço nem cidade/UF: null (a tela pede o HSP manual)', async () => {
    expect(await resolverCoordenadas({}, vi.fn())).toBeNull()
  })

  it('cidade/UF vêm da conta quando a localização não tem', () => {
    expect(cidadeUfDoProjeto({ fatura_extracao: { cidade: 'Mossoró', estado: 'RN' } })).toEqual({ cidade: 'Mossoró', uf: 'RN' })
  })
})
