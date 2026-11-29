import { describe, it, expect } from 'vitest'
import { classificarCampos, errosDeCampos } from '@fortesolar/fv-shared/ai/campos-equipamento'

/** Grandeza física negativa é erro de digitação (caso real: ISC = −4 A num micro). */
describe('faixa física dos campos de equipamento', () => {
  it('corrente ISC negativa é recusada', () => {
    const erros = errosDeCampos(classificarCampos('inversor', { corrente_isc_max: -4 }, {}, { micro: true }))
    expect(erros).toEqual(['Corrente ISC máx. (A): mínimo 0.'])
  })
  it('eficiência acima de 100% é recusada', () => {
    expect(errosDeCampos(classificarCampos('inversor', { eficiencia_maxima: 975 }))).toEqual(['Eficiência máx. (%): máximo 100.'])
  })
  it('coeficientes de temperatura continuam aceitando negativo', () => {
    expect(errosDeCampos(classificarCampos('modulo', { coef_temp_voc: -0.25, coef_temp_pmax: -0.29 }))).toEqual([])
  })
})
