/**
 * medicaoSafira.js — 2027-01-01 — regras puras da medição de acerto.
 *
 * Três resultados por valor: acertou, faltou (não leu) e errou. Faltar não é
 * perigoso: a Safira pede a informação. Errar é; e pior ainda é o erro que as
 * contas da própria ficha não pegam ("silencioso"), porque esse chega à tela
 * como se estivesse certo. É ele que decide se a aprovação automática pode ligar.
 */
import { equivalente, rotuloDoCampo, RESULTADO } from './placar.js'

/** Erro nestes muda dimensionamento ou proteção. */
export const CAMPOS_PERIGOSOS = Object.freeze({
  modulo: Object.freeze(['potencia_wp', 'voc', 'vmp', 'isc', 'imp', 'coef_temp_voc', 'fusivel_serie_max']),
  inversor: Object.freeze(['potencia_kw', 'corrente_ac_saida', 'fases', 'tensao_max_entrada', 'tensao_mppt_min', 'tensao_mppt_max', 'n_mppts', 'corrente_max_por_mppt', 'corrente_isc_max']),
  bateria: Object.freeze(['capacidade_kwh', 'tensao_nominal_v', 'tensao_min_v', 'tensao_max_v', 'corrente_carga_max_a', 'corrente_descarga_max_a']),
})
/** Fichas lidas pela IA, por tipo, para a medição valer. Bateria fica fora: são poucas fichas para liberar. */
export const MINIMO = Object.freeze({ modulo: 10, inversor: 8 })
/** Medição antiga não prova nada: o modelo de IA muda sem aviso. */
export const VALIDADE_DIAS = 30

const presente = (v) => v != null && !(typeof v === 'string' && v.trim() === '')

/** Compara a leitura com o gabarito. Valor em lista no gabarito = qualquer um serve. */
export function compararComGabarito(tipo, valores = {}, lido = {}) {
  return Object.entries(valores).map(([key, certo]) => {
    const l = lido?.[key]
    const aceitos = Array.isArray(certo) ? certo : [certo]
    const resultado = !presente(l) ? RESULTADO.FALTOU : aceitos.some((c) => equivalente(c, l)) ? RESULTADO.ACERTO : RESULTADO.ERRO
    return { key, label: rotuloDoCampo(tipo, key), certo: aceitos.join(' ou '), lido: presente(l) ? l : null, resultado, perigoso: (CAMPOS_PERIGOSOS[tipo] ?? []).includes(key) }
  })
}

/**
 * @param {Array<{tipo, estado, pela_ia, campos, percebido}>} casos
 *   `percebido`: as contas da ficha não fecharam, então a Safira já mostraria "Não aprove ainda".
 */
export function resumirMedicao(casos = []) {
  const um = (lista) => {
    const lidos = lista.filter((c) => Array.isArray(c?.campos))
    const campos = lidos.flatMap((c) => c.campos.map((f) => ({ ...f, percebido: !!c.percebido })))
    const conta = (fn) => campos.filter(fn).length
    const total = campos.length
    const acertos = conta((f) => f.resultado === RESULTADO.ACERTO)
    return {
      fichas: lista.length, lidas: lidos.length, lidas_pela_ia: lidos.filter((c) => c.pela_ia).length,
      valores: total, acertos, faltaram: conta((f) => f.resultado === RESULTADO.FALTOU), erros: conta((f) => f.resultado === RESULTADO.ERRO),
      erros_silenciosos: conta((f) => f.resultado === RESULTADO.ERRO && f.perigoso && !f.percebido),
      acerto_pct: total ? Math.round((1000 * acertos) / total) / 10 : null,
    }
  }
  const de = (t) => um(casos.filter((c) => c?.tipo === t))
  return { ...um(casos), modulo: de('modulo'), inversor: de('inversor'), bateria: de('bateria') }
}

/**
 * A medição autoriza aprovar sozinha os verdes deste tipo?
 * @param {object|null} medicao  documento da última medição completa
 * @returns {{ liberado: boolean, motivo: string }}
 */
export function liberacao(tipo, medicao, { agora = new Date(), versaoLeitor = null } = {}) {
  const nome = tipo === 'modulo' ? 'placas' : 'inversores'
  const nao = (motivo) => ({ liberado: false, motivo })
  if (!MINIMO[tipo]) return nao('Este tipo de equipamento não é medido.')
  if (!medicao?.resumo?.[tipo] || medicao.amostra || medicao.status !== 'concluida') return nao('Falta a medição completa.')
  const em = new Date(medicao.em).getTime()
  if (!Number.isFinite(em) || agora.getTime() - em > VALIDADE_DIAS * 86400000) return nao(`A medição tem mais de ${VALIDADE_DIAS} dias. Meça de novo.`)
  if (versaoLeitor && medicao.versao_leitor && medicao.versao_leitor !== versaoLeitor) return nao('O leitor mudou depois da medição. Meça de novo.')
  const r = medicao.resumo[tipo]
  if (!(r.lidas_pela_ia >= MINIMO[tipo])) return nao(`A IA leu só ${r.lidas_pela_ia ?? 0} ficha(s) de ${nome}; preciso de ${MINIMO[tipo]}.`)
  if (!(r.erros_silenciosos === 0)) return nao(`A Safira errou ${r.erros_silenciosos ?? '?'} valor(es) importante(s) de ${nome} sem perceber.`)
  return { liberado: true, motivo: `Nenhum erro escondido em ${r.lidas} fichas de ${nome}.` }
}
