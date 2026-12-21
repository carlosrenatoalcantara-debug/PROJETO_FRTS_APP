/**
 * Grupos de MPPT no motor (2026-12-14): cada MPPT conferido pelo próprio limite.
 */
import { describe, it, expect } from 'vitest'
import { sugerirDistribuicaoStrings } from '@fortesolar/fv-shared/engenharia/distribuicao-strings'
import { limitesPorMppt, mpptsDesiguais, sincronizarGruposMppt } from '@fortesolar/fv-shared/inversores'
import { inversorDoMppt } from '../paginas/etapas/EtapaMppt.jsx'
import { limitesMpptDoInversor } from '../catalogo'

const modulo = { voc: 49, vmpp: 41, isc: 14, impp: 13.2, coef_temp_voc: -0.26 }
const clima = { tMin: 15, tMax: 40 }
const base = { tensao_max_entrada: 600, mppt_min: 90, mppt_max: 550 }

describe('limites por MPPT', () => {
  const esp = {
    n_mppts: 2, corrente_max_por_mppt: 25, corrente_isc_max: 32,
    grupos_mppt: [
      { mppts: 1, strings_por_mppt: 2, corrente_max_mppt: 25, isc_max_mppt: 32 },
      { mppts: 1, strings_por_mppt: 1, corrente_max_mppt: 12.5, isc_max_mppt: null },
    ],
  }
  it('um limite por MPPT; lacuna herda o do maior e fica marcada', () => {
    const l = limitesPorMppt(esp)
    expect(l.map((x) => x.corrente_max)).toEqual([25, 12.5])
    expect(l[1].isc_max).toBe(32)
    expect(l[1].isc_herdada).toBe(true)
    expect(l[0].isc_herdada).toBe(false)
    expect(mpptsDesiguais(l)).toBe(true)
  })
  it('sem grupos → null (modelo antigo)', () => {
    expect(limitesPorMppt({ n_mppts: 2, corrente_max_por_mppt: 25 })).toBeNull()
    expect(limitesMpptDoInversor(null)).toBeNull()
  })
  it('MPPTs iguais não são desiguais', () => {
    expect(mpptsDesiguais(limitesPorMppt({ grupos_mppt: [{ mppts: 2, strings_por_mppt: 2, corrente_max_mppt: 16, isc_max_mppt: 20 }] }))).toBe(false)
  })
  it('validação do MPPT 2 usa 12,5 A e avisa o Isc herdado', () => {
    const inv = { ...base, corrente_max_mppt: 25, corrente_isc_max_mppt: 32, potencia_ca_kw: 6 }
    const { inversor, aviso } = inversorDoMppt(inv, limitesPorMppt(esp), 1)
    expect(inversor.corrente_max_mppt).toBe(12.5)
    expect(aviso?.codigo).toBe('LIMITE_MPPT_HERDADO')
    expect(inversorDoMppt(inv, limitesPorMppt(esp), 0).aviso).toBeNull()
    expect(inversorDoMppt(inv, null, 0).inversor).toBe(inv)
  })
})

describe('distribuição com MPPTs diferentes', () => {
  // SAJ-like: MPPT1 2 strings 25 A / Isc 32; MPPT2 1 string 12,5 A / Isc 16.
  const inversor = {
    ...base,
    mppts: [
      { entradas: 2, corrente_max_por_mppt: 25, corrente_isc_max: 32 },
      { entradas: 1, corrente_max_por_mppt: 12.5, corrente_isc_max: 16 },
    ],
  }
  it('usa as 3 entradas e numera o MPPT físico', () => {
    const r = sugerirDistribuicaoStrings({ totalModulos: 24, inversor, modulo, clima })
    expect(r.status).toBe('preliminar')
    expect(r.resumo.total_modulos).toBe(24)
    expect(r.resumo.total_strings).toBe(3)
    expect(r.mppts.map((m) => [m.mppt, m.strings])).toEqual([[1, 2], [2, 1]])
  })
  it('corrente do MPPT 2 conferida contra 12,5 A (não 25 A)', () => {
    const r = sugerirDistribuicaoStrings({ totalModulos: 24, inversor, modulo, clima })
    // Impp 13,2 A > 12,5 A do MPPT 2 → atenção; contra os 25 A do maior passaria como ok.
    expect(r.mppts.find((m) => m.mppt === 2).corrente).toBe('atencao')
    expect(r.mppts.find((m) => m.mppt === 1).corrente).toBe('atencao')
  })
  it('curto de um MPPT reduz só aquele MPPT', () => {
    const inv = { ...inversor, mppts: [{ entradas: 2, corrente_max_por_mppt: 25, corrente_isc_max: 32 }, { entradas: 2, corrente_max_por_mppt: 12.5, corrente_isc_max: 16 }] }
    const r = sugerirDistribuicaoStrings({ totalModulos: 30, inversor: inv, modulo, clima })
    expect(r.lacunas.some((l) => /MPPT 2: corrente de curto limita a 1/.test(l))).toBe(true)
    expect(r.mppts.find((m) => m.mppt === 2)?.strings ?? 0).toBeLessThanOrEqual(1)
  })
  it('caso que o encaixe guloso erraria: 1 longa no MPPT pequeno, 2 curtas no grande', () => {
    const inv = { ...base, mppts: [{ entradas: 2, corrente_max_por_mppt: 30, corrente_isc_max: 40 }, { entradas: 1, corrente_max_por_mppt: 15, corrente_isc_max: 20 }] }
    const r = sugerirDistribuicaoStrings({ totalModulos: 25, inversor: inv, modulo, clima })
    expect(r.status).toBe('preliminar')
    expect(r.resumo.total_modulos).toBe(25)
    for (const m of r.mppts) expect(m.strings).toBeLessThanOrEqual(m.mppt === 1 ? 2 : 1)
  })
  it('MPPT sem entradas → sem dados', () => {
    const r = sugerirDistribuicaoStrings({ totalModulos: 20, inversor: { ...base, mppts: [{ entradas: null }] }, modulo, clima })
    expect(r.status).toBe('sem_dados')
  })
  it('caminho uniforme intocado', () => {
    const r = sugerirDistribuicaoStrings({ totalModulos: 20, inversor: { ...base, numero_mppt: 2, entradas_por_mppt: 1, corrente_max_por_mppt: 16, corrente_isc_max: 20 }, modulo, clima })
    expect(r.status).toBe('preliminar')
    expect(r.resumo.total_strings).toBe(2)
  })
})

describe('2026-12-19 · 18 A e 24 A: nem por baixo nem por cima', () => {
  const STR = { subtipo: 'string' }
  const esp = () => sincronizarGruposMppt({ tipo_topologia: 'STRING', grupos_mppt: [
    { mppts: 1, strings_por_mppt: 1, corrente_max_mppt: 18, isc_max_mppt: 22 },
    { mppts: 1, strings_por_mppt: 1, corrente_max_mppt: 24, isc_max_mppt: 30 }] }, STR).especificacoes
  const correntes = (e) => limitesPorMppt(e).map((l) => l.corrente_max)

  it('gravar um valor no campo único não iguala os MPPTs; o campo volta ao resumo', () => {
    for (const valor of [24, 18, 32]) {
      const r = sincronizarGruposMppt({ ...esp(), corrente_max_por_mppt: valor }, STR)
      expect(correntes(r.especificacoes)).toEqual([18, 24])
      expect(r.especificacoes.corrente_max_por_mppt).toBe(24)
      if (valor !== 24) expect(r.avisos.join(' ')).toMatch(/não altera os grupos/)   // 24 já era o resumo
      expect(sincronizarGruposMppt(r.especificacoes, STR).acao).toBe('nada')
    }
  })
  it('lista por MPPT no campo único é aceita (diz o valor de cada um)', () => {
    const r = sincronizarGruposMppt({ ...esp(), corrente_max_por_mppt: '20/26' }, STR)
    expect(correntes(r.especificacoes)).toEqual([20, 26])
  })
  it('MPPTs iguais: o campo único continua mandando', () => {
    const igual = sincronizarGruposMppt({ tipo_topologia: 'STRING', n_mppts: 2, entradas_por_mppt: [1, 1], corrente_max_por_mppt: 16, corrente_isc_max: 20 }, STR).especificacoes
    expect(correntes(sincronizarGruposMppt({ ...igual, corrente_max_por_mppt: 20 }, STR).especificacoes)).toEqual([20, 20])
  })
  it('texto "24A/18A" com os grupos sabendo os valores vira número, sem mexer nos grupos', () => {
    const r = sincronizarGruposMppt({ ...esp(), corrente_max_por_mppt: '24A/18A', grupos_mppt_meta: { ...esp().grupos_mppt_meta, assinatura_legado: JSON.stringify([2, [1, 1], [24, 18], [30]]) } }, STR)
    expect(r.especificacoes.corrente_max_por_mppt).toBe(24)
    expect(correntes(r.especificacoes)).toEqual([18, 24])
  })
  it('só um MPPT conhecido: o campo único corrige esse e não preenche a lacuna', () => {
    const e = sincronizarGruposMppt({ tipo_topologia: 'STRING', grupos_mppt: [
      { mppts: 1, strings_por_mppt: 1, corrente_max_mppt: 24, isc_max_mppt: 30 },
      { mppts: 1, strings_por_mppt: 1, corrente_max_mppt: null, isc_max_mppt: null }] }, STR).especificacoes
    const r = sincronizarGruposMppt({ ...e, corrente_max_por_mppt: 26 }, STR).especificacoes
    expect(r.grupos_mppt.map((g) => g.corrente_max_mppt)).toEqual([26, null])
  })
  it('lacuna usa o menor conhecido', () => {
    const l = limitesPorMppt({ grupos_mppt: [
      { mppts: 1, strings_por_mppt: 1, corrente_max_mppt: 24, isc_max_mppt: 30 },
      { mppts: 1, strings_por_mppt: 1, corrente_max_mppt: 18, isc_max_mppt: 22 },
      { mppts: 1, strings_por_mppt: 1, corrente_max_mppt: null, isc_max_mppt: null }] })
    expect(l[2]).toMatchObject({ corrente_max: 18, isc_max: 22, corrente_herdada: true })
  })
})
