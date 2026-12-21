/**
 * avaliacaoCircuitosCC.js — grupos 2 e 3 do diagnóstico FV (2026-12-19):
 * dimensionamento dos condutores e proteção contra sobrecorrente de um MPPT.
 *
 * Nenhum resultado daqui fala de compatibilidade com o inversor, nem impede
 * salvar a topologia: o que falta vira pendência nomeada.
 */
import { fusivelDeString } from './engenhariaNormativa.js'
import {
  CIRCUITO_CC, ESTADO_CONDUTOR, REFERENCIA_CONDUTOR_CC, TEXTO_PENDENTE, correnteMinimaCondutorCC, verificarCondutorCC,
} from './dimensionamentoCondutorCC.js'

export const GRUPO_DIAGNOSTICO = Object.freeze({
  INVERSOR: 'compatibilidade_inversor', CONDUTORES: 'condutores', PROTECOES: 'protecoes',
})

const _pos = (v) => (v === null || v === undefined || v === '' || !(Number(v) > 0) || !Number.isFinite(Number(v)) ? null : Number(v))
const _br = (v) => String(Math.round(v * 100) / 100).replace('.', ',')

/** Proteção contra sobrecorrente da string. `protecaoInstaladaA` = In escolhida, se houver. */
export function avaliarProtecaoString({ isc, strings, fusivelSerieMax = null, protecaoInstaladaA = null } = {}) {
  const f = fusivelDeString({ isc, stringsParalelo: strings, fusivelSerieMax })
  const In = _pos(protecaoInstaladaA)
  const base = { exigida: f.exigido, corrente_indicada_a: f.corrente_a, faixa_a: f.faixa_a,
    corrente_reversa_a: f.corrente_reversa_a, protecao_informada_a: In, faltando: [] }
  if (f.exigido === null) return { ...base, status: 'nao_avaliado', faltando: ['Isc do módulo', 'número de strings em paralelo'], mensagem: f.motivo }
  if (f.exigido && f.fusivel_serie_max === null) {
    return { ...base, exigida: null, corrente_indicada_a: null, status: 'nao_avaliado', faltando: ['fusível série máximo do módulo'],
      mensagem: `${strings} strings em paralelo: sem o fusível série máximo do módulo não dá para dizer se a proteção é exigida nem a sua corrente.` }
  }
  if (!f.exigido && In === null) return { ...base, status: 'ok', mensagem: `Proteção de string dispensada. ${f.motivo}` }
  if (f.exigido && f.corrente_a === null) return { ...base, status: 'atencao', mensagem: f.motivo }
  if (In === null) {
    return { ...base, status: 'nao_avaliado', faltando: ['proteção de string existente (interna do inversor ou string box)'],
      mensagem: `Proteção de string exigida. ${f.motivo}` }
  }
  const min = 1.5 * Number(isc)
  const max = Math.min(2.4 * Number(isc), f.fusivel_serie_max ?? Infinity)
  const ok = In >= min && In <= max
  return { ...base, status: ok ? 'ok' : 'atencao',
    mensagem: `Proteção de string de ${_br(In)} A ${ok ? 'dentro' : 'fora'} da faixa ${_br(min)}–${_br(max)} A.` }
}

/**
 * @param {object} p
 * @param {number} p.isc
 * @param {number} p.strings               strings em paralelo no MPPT
 * @param {number[]|null} [p.stringsPorEntrada]  strings em cada entrada física, se conhecidas
 * @param {object} [p.condutor]            cabo da série: tipo_cabo, secao_mm2, iz_referencia_a, metodo_instalacao,
 *                                         fator_temperatura, fator_agrupamento, queda_pct, queda_limite_pct
 * @returns {{ protecoes: object, condutores: object }}
 */
export function avaliarCircuitosCC({
  isc, strings, iscInicial = null, ganhoBifacialPct = null, fusivelSerieMax = null, protecaoInstaladaA = null,
  stringsPorEntrada = null, condutor = null,
} = {}) {
  const protecao = avaliarProtecaoString({ isc, strings, fusivelSerieMax, protecaoInstaladaA })
  const comum = { isc, iscInicial, ganhoBifacialPct }
  const In = protecao.protecao_informada_a ?? protecao.corrente_indicada_a
  const serie = correnteMinimaCondutorCC({ ...comum, circuito: CIRCUITO_CC.SERIE, stringsParalelo: strings,
    protegido: protecao.exigida === null ? null : protecao.exigida || In !== null, correnteProtecaoA: In })
  const trechos = [serie]

  // Condutor comum só existe onde as strings se juntam ANTES do inversor. Com uma
  // string por entrada física, a junção é interna e não há esse cabo.
  const n = Number(strings)
  const porEntrada = Array.isArray(stringsPorEntrada) ? stringsPorEntrada.filter((x) => Number(x) > 0).map(Number) : null
  const juntas = porEntrada ? Math.max(0, ...porEntrada) : n
  if (juntas > 1) {
    trechos.push(correnteMinimaCondutorCC({ ...comum, protegido: false, stringsParalelo: juntas,
      circuito: juntas < n ? CIRCUITO_CC.SUBARRANJO : CIRCUITO_CC.ARRANJO, stringsOutrosSubarranjos: n - juntas }))
  }

  const c = condutor ?? {}
  const v = verificarCondutorCC({
    corrente: serie, tipoCabo: c.tipo_cabo, secaoMm2: c.secao_mm2, izReferenciaA: c.iz_referencia_a,
    metodoInstalacao: c.metodo_instalacao, fatorTemperatura: c.fator_temperatura, fatorAgrupamento: c.fator_agrupamento,
    quedaPct: c.queda_pct, quedaLimitePct: c.queda_limite_pct,
  })
  return {
    protecoes: protecao,
    condutores: {
      status: v.estado === ESTADO_CONDUTOR.ADEQUADO ? 'ok' : v.estado === ESTADO_CONDUTOR.INSUFICIENTE ? 'atencao' : 'nao_avaliado',
      estado: v.estado, referencia: REFERENCIA_CONDUTOR_CC, trechos, faltando: v.faltando,
      iz_corrigida_a: v.iz_corrigida_a, mensagem: v.mensagem,
      titulo: v.estado === ESTADO_CONDUTOR.PENDENTE ? TEXTO_PENDENTE : null,
      impede_salvar: false,
    },
  }
}
