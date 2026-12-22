/**
 * redeCA.js — o inversor opera na rede do cliente? (auditoria 2026-12-20)
 *
 * Duas grandezas, conferidas contra a ficha do inversor:
 *   · FREQUÊNCIA — a rede brasileira é 60 Hz. A maioria das fichas diz "50/60 Hz"
 *     e a leitura automática gravava só o 50. Por isso:
 *       - faixa declarada que contém 60 Hz, ou 60 na lista → ok;
 *       - faixa(s) declarada(s) que EXCLUEM 60 Hz → incompatível (bloqueia);
 *       - só "50" sem faixa → atenção (provável erro de leitura: confirme na ficha);
 *       - nada declarado → não avaliado.
 *   · TENSÃO — inversor trifásico liga fase-fase (380 V na rede 220/380);
 *     mono/bifásico liga fase-neutro (220 V). Ok se a tensão-alvo está na lista
 *     da ficha, dentro da faixa, ou a ±6 % de um valor listado (400 V ≈ 380 V).
 *     Incompatível só no caso inequívoco: trifásico que só declara ≤ 240 V
 *     (sistema 127/220) numa rede de 380 V. O resto que não fecha → atenção.
 *
 * Ausência não vira aprovação: sem dado, `nao_avaliado` — e é dito.
 * Puro: sem I/O.
 */
export const FREQUENCIA_REDE_BR_HZ = 60
export const STATUS_REDE = Object.freeze({ OK: 'ok', ATENCAO: 'atencao', INCOMPATIVEL: 'incompativel', NAO_AVALIADO: 'nao_avaliado' })

const _n = (t) => Number(String(t).replace(',', '.'))
const numeros = (v) => (v === null || v === undefined ? [] : String(v).match(/\d+(?:[.,]\d+)?/g) ?? []).map(_n).filter((x) => Number.isFinite(x) && x > 0)

/** "45~55 / 55~65 Hz", "45-55Hz/55-65Hz", "57,5-62" → [[45,55],[55,65]]. */
export function faixasDoTexto(v) {
  if (v === null || v === undefined || v === '') return []
  const out = []
  const re = /(\d+(?:[.,]\d+)?)\s*(?:~|–|—|-|a|to|até)\s*(\d+(?:[.,]\d+)?)/gi
  let m
  while ((m = re.exec(String(v)))) {
    const a = _n(m[1]); const b = _n(m[2])
    if (Number.isFinite(a) && Number.isFinite(b) && a > 0 && b > 0) out.push([Math.min(a, b), Math.max(a, b)])
  }
  return out
}

/** Frequência: a ficha do inversor atende `alvo` Hz? */
export function avaliarFrequencia(esp = {}, alvo = FREQUENCIA_REDE_BR_HZ) {
  const faixas = faixasDoTexto(esp.faixa_frequencia_hz).filter(([a, b]) => b <= 100 && a >= 30)
  const lista = numeros(esp.frequencia_hz ?? esp.freq_hz ?? esp.frequencia).filter((x) => x >= 40 && x <= 70)
  // Texto "50/60" dentro da faixa também conta como lista.
  const listaFaixa = faixas.length ? [] : numeros(esp.faixa_frequencia_hz).filter((x) => x === 50 || x === 60)
  const valores = [...new Set([...lista, ...listaFaixa])]
  const declarado = [valores.length ? `${valores.join('/')} Hz` : null, esp.faixa_frequencia_hz ? `faixa ${esp.faixa_frequencia_hz}` : null].filter(Boolean).join(' · ') || null

  if (faixas.length) {
    return faixas.some(([a, b]) => alvo >= a && alvo <= b)
      ? { status: STATUS_REDE.OK, declarado, motivo: null }
      : { status: STATUS_REDE.INCOMPATIVEL, declarado,
        motivo: `A ficha do inversor declara operação em ${declarado}, sem ${alvo} Hz. A rede brasileira é ${alvo} Hz.` }
  }
  if (valores.includes(alvo)) return { status: STATUS_REDE.OK, declarado, motivo: null }
  if (valores.length) {
    return { status: STATUS_REDE.ATENCAO, declarado,
      motivo: `O cadastro do inversor registra ${valores.join('/')} Hz. A rede brasileira é ${alvo} Hz; a maioria das fichas `
        + `diz "50/60 Hz" e a leitura automática pode ter gravado só o 50. Confirme na ficha e corrija o cadastro.` }
  }
  return { status: STATUS_REDE.NAO_AVALIADO, declarado: null, motivo: 'O cadastro do inversor não informa a frequência.' }
}

/**
 * Tensão: a ficha do inversor atende a ligação na rede `tensaoRede` (fase-fase
 * do sistema: 380 na rede 220/380; 220 na rede 127/220)?
 */
export function avaliarTensao(esp = {}, { tensaoRede = null, fasesInversor = null } = {}) {
  const rede = Number(tensaoRede)
  const fases = Number(fasesInversor ?? esp.fases)
  if (!(rede > 0)) return { status: STATUS_REDE.NAO_AVALIADO, alvo_v: null, declarado: null, motivo: 'Tensão da rede da instalação não informada.' }
  if (!(fases > 0)) return { status: STATUS_REDE.NAO_AVALIADO, alvo_v: null, declarado: null, motivo: 'O cadastro do inversor não informa as fases.' }
  // Rede 380 é o sistema 220/380: fase-neutro 220. Rede 220 tri é 127/220.
  const faseNeutro = rede === 380 ? 220 : rede === 220 ? (fases === 3 ? 127 : 220) : rede
  const alvo = fases === 3 ? rede : faseNeutro
  const lista = numeros(esp.tensao_ac ?? esp.tensao_ac_nominal ?? esp.tensao_saida).filter((x) => x >= 100 && x <= 1000)
  const faixas = faixasDoTexto(esp.faixa_tensao_rede).filter(([a, b]) => a >= 80 && b <= 1200)
  const declarado = [lista.length ? `${lista.join('/')} V` : null, esp.faixa_tensao_rede ? `faixa ${esp.faixa_tensao_rede}` : null].filter(Boolean).join(' · ') || null
  if (!lista.length && !faixas.length) {
    return { status: STATUS_REDE.NAO_AVALIADO, alvo_v: alvo, declarado: null, motivo: 'O cadastro do inversor não informa a tensão CA.' }
  }
  if (lista.includes(alvo) || faixas.some(([a, b]) => alvo >= a && alvo <= b)
    || lista.some((x) => Math.abs(x - alvo) / alvo <= 0.06)) {
    return { status: STATUS_REDE.OK, alvo_v: alvo, declarado, motivo: null }
  }
  const tetoFaixa = faixas.length ? Math.max(...faixas.map(([, b]) => b)) : null
  if (fases === 3 && rede === 380 && lista.length && Math.max(...lista) <= 240 && (tetoFaixa === null || tetoFaixa < 0.9 * 380)) {
    return { status: STATUS_REDE.INCOMPATIVEL, alvo_v: alvo, declarado,
      motivo: `Inversor trifásico de ${declarado} (sistema 127/220 V) numa rede de 380 V entre fases: não pode ser ligado assim.` }
  }
  if (fases < 3 && alvo === 220 && lista.length && Math.max(...lista) <= 140 && (tetoFaixa === null || tetoFaixa < 0.9 * 220)) {
    return { status: STATUS_REDE.INCOMPATIVEL, alvo_v: alvo, declarado,
      motivo: `Inversor de ${declarado} (rede 127 V) numa ligação de 220 V: não pode ser ligado assim.` }
  }
  return { status: STATUS_REDE.ATENCAO, alvo_v: alvo, declarado,
    motivo: `A ligação pede ${alvo} V e o cadastro do inversor declara ${declarado}. Confirme na ficha antes de seguir.` }
}

/**
 * O inversor serve ao SISTEMA de tensão da região, qualquer que seja a ligação
 * do cliente? Na rede 220/380 (COSERN/RN) não existe ligação para trifásico de
 * 220 V entre fases (sistema 127/220) nem para monofásico de 127 V; na rede
 * 127/220, não existe para trifásico de 380 V. Só o caso INEQUÍVOCO: tensão sem
 * cadastro, ou que cobre o sistema por faixa ou ±6 %, não exclui.
 *
 * @param {object} esp      especificações (tensao_ac, faixa_tensao_rede, fases)
 * @param {'220/380'|'127/220'|null} sistema
 * @returns {string|null}   o motivo, ou null quando o inversor pode aparecer
 */
export function foraDoSistemaDaRede(esp = {}, sistema = null) {
  const fases = Number(esp?.fases)
  const lista = numeros(esp?.tensao_ac ?? esp?.tensao_ac_nominal ?? esp?.tensao_saida).filter((x) => x >= 100 && x <= 1000)
  const faixas = faixasDoTexto(esp?.faixa_tensao_rede).filter(([a, b]) => a >= 80 && b <= 1200)
  if (!(fases > 0) || !lista.length) return null
  const cobre = (v) => lista.some((x) => Math.abs(x - v) / v <= 0.06) || faixas.some(([a, b]) => v >= a && v <= b)
  const declarado = `${lista.join('/')} V`
  if (sistema === '220/380') {
    if (fases === 3 && !cobre(380) && Math.max(...lista) <= 240) return `trifásico de ${declarado} (sistema 127/220); a rede da região é 220/380 V`
    if (fases < 3 && !cobre(220) && Math.max(...lista) <= 140) return `${declarado} (rede 127 V); a rede da região é 220/380 V`
  }
  if (sistema === '127/220' && fases === 3 && !cobre(220) && Math.min(...lista) >= 342) return `trifásico de ${declarado}; a rede da região é 127/220 V`
  return null
}

/** As duas conferências e o pior veredito. */
export function avaliarRedeCA(esp = {}, { tensaoRede = null, fasesInversor = null, frequenciaRede = FREQUENCIA_REDE_BR_HZ } = {}) {
  const frequencia = avaliarFrequencia(esp ?? {}, frequenciaRede)
  const tensao = avaliarTensao(esp ?? {}, { tensaoRede, fasesInversor })
  const ordem = [STATUS_REDE.INCOMPATIVEL, STATUS_REDE.ATENCAO, STATUS_REDE.NAO_AVALIADO, STATUS_REDE.OK]
  const status = ordem.find((s) => frequencia.status === s || tensao.status === s)
  return { status, frequencia, tensao, frequencia_rede_hz: frequenciaRede, tensao_rede_v: Number(tensaoRede) > 0 ? Number(tensaoRede) : null }
}

export default { foraDoSistemaDaRede, avaliarRedeCA, avaliarFrequencia, avaliarTensao, faixasDoTexto, FREQUENCIA_REDE_BR_HZ, STATUS_REDE }
