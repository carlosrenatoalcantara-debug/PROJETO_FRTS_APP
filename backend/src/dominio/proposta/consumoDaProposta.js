/**
 * consumoDaProposta — completa o consumo da proposta sem gravar nada (2026-12-20).
 *
 * O projeto nasce do cadastro do cliente só com a média; os 12 meses ficam na
 * conta guardada no cliente. Ordem:
 *   1. histórico do próprio projeto → nada muda;
 *   2. conta do cliente da MESMA UC → traz o histórico mês a mês;
 *   3. sem mês a mês → consumo do projeto; sem ele, o declarado pelo operador
 *      ("Consumo a atender"), para fim de orçamento.
 *
 * Conta de outra UC nunca é usada. Puro: recebe o que já foi carregado.
 */
import { numeroDaUC } from '../cliente/unidadeConsumidora.js'

// Zeros à esquerda e pontuação variam entre a conta e o cadastro.
const uc = (v) => String(v ?? '').replace(/\D/g, '').replace(/^0+/, '')
const positivo = (v) => { const n = Number(v); return v !== null && v !== '' && Number.isFinite(n) && n > 0 ? n : null }

const temHistorico = (fe) => (fe?.historico_12meses?.length ?? 0) > 0
  || (fe?.dados_brutos?.historico12Meses?.length ?? 0) > 0

/**
 * @param {object} p
 * @param {object} p.projeto
 * @param {object[]} p.contas              contas do cliente, da mais recente à mais antiga
 * @param {number|null} p.consumoDeclarado kWh/mês da necessidade vigente
 * @returns {object|null} fatura_extracao completada (cópia) ou a original
 */
export function completarConsumo({ projeto, contas = [], consumoDeclarado = null } = {}) {
  const fe = projeto?.fatura_extracao ?? null
  if (temHistorico(fe)) return fe
  const alvo = uc(numeroDaUC({ projeto }))
  const conta = alvo
    ? contas.find((c) => uc(c?.dados?.numero_cliente ?? c?.numero_cliente) === alvo && c?.dados?.historico_12_meses?.length > 0)
    : null
  if (conta) {
    return {
      ...(fe ?? {}),
      historico_12meses: conta.dados.historico_12_meses.map((m) => ({ mes: m.mes, consumo: m.consumo_kwh })),
    }
  }
  if (positivo(fe?.consumo_mensal_kwh) !== null) return fe
  const declarado = positivo(consumoDeclarado)
  return declarado === null ? fe : { ...(fe ?? {}), consumo_mensal_kwh: declarado }
}
