/**
 * dimensionamentoCondutorCC.js — corrente mínima e dimensionamento dos
 * condutores CC de um arranjo FV (2026-12-19).
 *
 * Separado de propósito da compatibilidade do inversor: aqui nada é comparado
 * com limite de equipamento. O critério depende do TRECHO (série, subarranjo,
 * arranjo) e da PROTEÇÃO contra sobrecorrente — não há fator único.
 *
 * NBR 16690, Tabela 5 — capacidade mínima de corrente dos circuitos:
 *   série sem proteção, única no arranjo   1,5 × Isc
 *   série sem proteção, demais casos       Inp + 1,5 × Isc × (Spo − 1)
 *   série com proteção                     In da proteção da série
 *   subarranjo sem proteção                maior entre In(arranjo) + 1,25 × ΣIsc dos
 *                                          outros subarranjos e 1,25 × Isc do subarranjo
 *   subarranjo com proteção                In da proteção do subarranjo
 *   arranjo sem proteção                   1,25 × Isc do arranjo
 *   arranjo com proteção                   In da proteção do arranjo
 * Nota (a): condutor junto ao módulo → no mínimo Tamb máx + 40 °C.
 *
 * PROCEDÊNCIA: fórmulas lidas no texto do projeto ABNT NBR 16690 em consulta
 * nacional (mar/2018), de acesso público; a edição de 2019 não foi lida direto.
 * A tela cita só a tabela, que fontes sobre a edição de 2019 confirmam. O item
 * 5.2, citado antes, trata de efeitos térmicos e não tem este cálculo.
 *
 * Cada MPPT independente é um arranjo próprio. Puro: sem I/O, sem React.
 */
export const REFERENCIA_CONDUTOR_CC = 'ABNT NBR 16690:2019, Tabela 5'

export const CIRCUITO_CC = Object.freeze({ SERIE: 'serie', SUBARRANJO: 'subarranjo', ARRANJO: 'arranjo' })

export const ESTADO_CONDUTOR = Object.freeze({
  ADEQUADO: 'adequado', INSUFICIENTE: 'insuficiente', PENDENTE: 'pendente',
})

export const FATOR_SERIE_SEM_PROTECAO = 1.5
export const FATOR_ARRANJO_SEM_PROTECAO = 1.25
/** Acréscimo mínimo sobre a Tamb máxima para cabo junto ao módulo (°C). */
export const ACRESCIMO_TEMP_JUNTO_MODULO_C = 40
export const TEXTO_PENDENTE = 'Dimensionamento de cabos pendente'

const _num = (v) => (v === null || v === undefined || v === '' || typeof v === 'boolean' || !Number.isFinite(Number(v)) ? null : Number(v))
const _pos = (v) => { const n = _num(v); return n !== null && n > 0 ? n : null }
const _r = (v) => Math.round(v * 1000) / 1000
const _br = (v) => String(Math.round(v * 100) / 100).replace('.', ',')

/**
 * Isc de projeto do módulo: o MAIOR valor aplicável. A corrente inicial e o
 * ganho bifacial só entram quando o fabricante os informa.
 * @returns {{ isc_a: number|null, origem: string }}
 */
export function iscDeProjeto({ isc, iscInicial = null, ganhoBifacialPct = null } = {}) {
  const base = _pos(isc)
  if (base === null) return { isc_a: null, origem: 'ausente' }
  const ganho = _num(ganhoBifacialPct)
  const bif = ganho !== null && ganho > 0 ? base * (1 + ganho / 100) : null
  const ini = _pos(iscInicial)
  const maior = Math.max(base, bif ?? 0, ini ?? 0)
  return { isc_a: _r(maior), origem: maior === base ? 'stc' : maior === bif ? 'ganho_bifacial' : 'corrente_inicial' }
}

/**
 * Corrente mínima que o condutor do trecho deve suportar.
 *
 * @param {object} p
 * @param {'serie'|'subarranjo'|'arranjo'} p.circuito
 * @param {number} p.isc                        Isc do módulo (A)
 * @param {number} [p.stringsParalelo]          série: Spo; subarranjo/arranjo: strings do trecho
 * @param {boolean|null} [p.protegido]          há proteção NO trecho? null = não informado
 * @param {number|null} [p.correnteProtecaoA]   In da proteção do trecho
 * @param {number|null} [p.protecaoJusanteA]    In da proteção a jusante (Inp); 0/null = não há
 * @param {number} [p.stringsOutrosSubarranjos] soma das strings dos outros subarranjos
 * @param {number} [p.correnteRetornoA]         retorno do inversor, se o fabricante declarar
 * @returns {{ circuito, corrente_a: number|null, formula: string|null, calculo: string|null,
 *             referencia: string, isc_projeto_a: number|null, isc_origem: string, faltando: string[] }}
 */
export function correnteMinimaCondutorCC({
  circuito, isc, iscInicial = null, ganhoBifacialPct = null, stringsParalelo = 1, protegido = null,
  correnteProtecaoA = null, protecaoJusanteA = null, stringsOutrosSubarranjos = 0, correnteRetornoA = null,
} = {}) {
  const ip = iscDeProjeto({ isc, iscInicial, ganhoBifacialPct })
  const base = { circuito: circuito ?? null, corrente_a: null, formula: null, calculo: null,
    referencia: REFERENCIA_CONDUTOR_CC, isc_projeto_a: ip.isc_a, isc_origem: ip.origem, faltando: [] }
  if (!Object.values(CIRCUITO_CC).includes(circuito)) return { ...base, faltando: ['tipo do circuito (série, subarranjo ou arranjo)'] }
  if (protegido === null || protegido === undefined) return { ...base, faltando: ['existência de proteção contra sobrecorrente no trecho'] }

  const fim = (corrente, formula, calculo) => {
    const ret = _pos(correnteRetornoA)
    return ret === null ? { ...base, corrente_a: _r(corrente), formula, calculo }
      : { ...base, corrente_a: _r(corrente + ret), formula: `${formula} + Iretorno`, calculo: `${calculo} + ${_br(ret)}` }
  }

  if (protegido) {
    const In = _pos(correnteProtecaoA)
    if (In === null) return { ...base, faltando: ['corrente nominal da proteção'] }
    return fim(In, 'In da proteção do trecho', _br(In))
  }

  const n = _num(stringsParalelo)
  const faltando = []
  if (ip.isc_a === null) faltando.push('Isc do módulo')
  if (!Number.isInteger(n) || n < 1) faltando.push('número de strings em paralelo')
  if (faltando.length) return { ...base, faltando }
  const I = ip.isc_a

  if (circuito === CIRCUITO_CC.SERIE) {
    if (n === 1) return fim(FATOR_SERIE_SEM_PROTECAO * I, '1,5 × Isc', `1,5 × ${_br(I)}`)
    const inp = _pos(protecaoJusanteA) ?? 0
    return fim(inp + FATOR_SERIE_SEM_PROTECAO * I * (n - 1), 'Inp + 1,5 × Isc × (Spo − 1)',
      `${_br(inp)} + 1,5 × ${_br(I)} × (${n} − 1)`)
  }
  if (circuito === CIRCUITO_CC.ARRANJO) {
    return fim(FATOR_ARRANJO_SEM_PROTECAO * I * n, '1,25 × Isc do arranjo', `1,25 × ${_br(I)} × ${n}`)
  }
  const outros = Math.max(0, _num(stringsOutrosSubarranjos) ?? 0)
  const inA = _pos(protecaoJusanteA) ?? 0
  const a = inA + FATOR_ARRANJO_SEM_PROTECAO * I * outros
  const b = FATOR_ARRANJO_SEM_PROTECAO * I * n
  return a > b
    ? fim(a, 'In(arranjo) + 1,25 × ΣIsc dos outros subarranjos', `${_br(inA)} + 1,25 × ${_br(I)} × ${outros}`)
    : fim(b, '1,25 × Isc do subarranjo', `1,25 × ${_br(I)} × ${n}`)
}

/** Temperatura de referência do cabo: a maior entre a da célula e Tamb máx + 40 °C. */
export function temperaturaCaboJuntoModulo(tAmbMaxC, tCelulaC = null) {
  const t = _num(tAmbMaxC)
  if (t === null) return _num(tCelulaC)
  return Math.round(Math.max(t + ACRESCIMO_TEMP_JUNTO_MODULO_C, _num(tCelulaC) ?? -Infinity) * 10) / 10
}

/**
 * Verifica um condutor escolhido. Faltando qualquer dado → `pendente`, com a
 * lista do que falta; nunca aprova nem reprova por suposição.
 *
 * @param {object} p
 * @param {object} p.corrente            saída de `correnteMinimaCondutorCC`
 * @param {string} [p.tipoCabo]          ex.: 'solar'
 * @param {number} [p.secaoMm2]
 * @param {number} [p.izReferenciaA]     capacidade do cabo no método de instalação usado
 * @param {string} [p.metodoInstalacao]
 * @param {number} [p.fatorTemperatura]
 * @param {number} [p.fatorAgrupamento]
 * @param {number} [p.quedaPct]
 * @param {number} [p.quedaLimitePct]
 */
export function verificarCondutorCC({
  corrente, tipoCabo = null, secaoMm2 = null, izReferenciaA = null, metodoInstalacao = null,
  fatorTemperatura = null, fatorAgrupamento = null, quedaPct = null, quedaLimitePct = null,
} = {}) {
  const minima = _pos(corrente?.corrente_a)
  const faltando = [...(corrente?.faltando ?? [])]
  if (minima === null && !faltando.length) faltando.push('corrente mínima do circuito')
  if (!tipoCabo) faltando.push('tipo do cabo')
  if (_pos(secaoMm2) === null) faltando.push('seção do cabo')
  if (_pos(izReferenciaA) === null) faltando.push('capacidade de condução do cabo')
  if (!metodoInstalacao) faltando.push('método de instalação')
  if (_pos(fatorTemperatura) === null) faltando.push('temperatura do cabo')
  if (_pos(fatorAgrupamento) === null) faltando.push('agrupamento de circuitos')
  if (_num(quedaPct) === null || _pos(quedaLimitePct) === null) faltando.push('queda de tensão')
  const base = { corrente_minima_a: minima, iz_corrigida_a: null, faltando }
  if (faltando.length) {
    return { ...base, estado: ESTADO_CONDUTOR.PENDENTE, mensagem: `${TEXTO_PENDENTE}: falta ${faltando.join(', ')}.` }
  }
  const iz = _r(Number(izReferenciaA) * Number(fatorTemperatura) * Number(fatorAgrupamento))
  const motivos = []
  if (iz < minima) motivos.push(`Iz corrigida ${_br(iz)} A menor que a corrente mínima ${_br(minima)} A`)
  if (Number(quedaPct) > Number(quedaLimitePct)) motivos.push(`queda de tensão ${_br(Number(quedaPct))} % acima de ${_br(Number(quedaLimitePct))} %`)
  return { ...base, iz_corrigida_a: iz,
    estado: motivos.length ? ESTADO_CONDUTOR.INSUFICIENTE : ESTADO_CONDUTOR.ADEQUADO,
    mensagem: motivos.length ? `Cabo insuficiente: ${motivos.join('; ')}.` : `Cabo adequado: Iz ${_br(iz)} A ≥ ${_br(minima)} A.` }
}

export default { correnteMinimaCondutorCC, verificarCondutorCC, iscDeProjeto, temperaturaCaboJuntoModulo }
