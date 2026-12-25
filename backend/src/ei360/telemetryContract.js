export const EI360_METRICS = Object.freeze({
  generation_power: { reading_kinds: ['instantaneous'], units: ['W', 'kW'] },
  generation_energy: { reading_kinds: ['cumulative', 'interval'], units: ['Wh', 'kWh'] },
  load_power: { reading_kinds: ['instantaneous'], units: ['W', 'kW'] },
  load_energy: { reading_kinds: ['cumulative', 'interval'], units: ['Wh', 'kWh'] },
  grid_import_energy: { reading_kinds: ['cumulative', 'interval'], units: ['Wh', 'kWh'], flow: 'import' },
  grid_export_energy: { reading_kinds: ['cumulative', 'interval'], units: ['Wh', 'kWh'], flow: 'export' },
  voltage: { reading_kinds: ['instantaneous'], units: ['V'] },
  current: { reading_kinds: ['instantaneous'], units: ['A'] },
  device_status: { reading_kinds: ['status'], units: ['state'] },
})

export const EI360_QUALITY = Object.freeze(['good', 'estimated', 'degraded'])
export const EI360_FLOW_DIRECTIONS = Object.freeze(['import', 'export', 'none'])

export class EI360InputError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'EI360InputError'
    this.code = code
  }
}

function dataValida(value) {
  const d = value instanceof Date ? new Date(value.getTime()) : new Date(value)
  return Number.isNaN(d.getTime()) ? null : d
}

/**
 * Valida e normaliza uma leitura no contrato interno. Tenant, conexão e
 * fornecedor vêm do backend; campos equivalentes enviados pela fonte são ignorados.
 * O payload bruto do fornecedor não é persistido.
 */
export function normalizarLeituraTelemetry(input, context) {
  if (!input || typeof input !== 'object' || !context || !context.empresa_id || !context.connection_id || !context.provider) {
    throw new EI360InputError('EI360_CONTEXT_REQUIRED', 'Contexto de tenant e conexão obrigatório.')
  }

  const spec = EI360_METRICS[input.metric]
  if (!spec) throw new EI360InputError('EI360_METRIC_UNSUPPORTED', 'Métrica não suportada.')
  if (!spec.reading_kinds.includes(input.reading_kind) || !spec.units.includes(input.unit)) {
    throw new EI360InputError('EI360_READING_INVALID', 'Tipo de leitura ou unidade incompatível com a métrica.')
  }

  const isStatus = input.reading_kind === 'status'
  if (isStatus ? typeof input.value !== 'boolean' : (typeof input.value !== 'number' || !Number.isFinite(input.value))) {
    throw new EI360InputError('EI360_VALUE_INVALID', 'Valor de leitura inválido.')
  }

  const measuredAt = dataValida(input.measured_at)
  const collectedAt = dataValida(context.collected_at || new Date())
  if (!measuredAt || !collectedAt) throw new EI360InputError('EI360_TIME_INVALID', 'Timestamp de leitura ou coleta inválido.')

  let periodStart = null
  let periodEnd = null
  if (input.reading_kind === 'interval') {
    periodStart = dataValida(input.period_start)
    periodEnd = dataValida(input.period_end)
    if (!periodStart || !periodEnd || periodEnd <= periodStart) {
      throw new EI360InputError('EI360_PERIOD_INVALID', 'Período de leitura inválido.')
    }
  }

  const flowDirection = spec.flow || input.flow_direction || 'none'
  if (!EI360_FLOW_DIRECTIONS.includes(flowDirection)) {
    throw new EI360InputError('EI360_FLOW_INVALID', 'Direção do fluxo inválida.')
  }

  const quality = input.quality || 'good'
  if (!EI360_QUALITY.includes(quality)) throw new EI360InputError('EI360_QUALITY_INVALID', 'Qualidade da leitura inválida.')

  const sourceRecordId = String(input.source_record_id || '').trim()
  const assetId = String(input.ativo_id || '').trim()
  if (!sourceRecordId || sourceRecordId.length > 200 || !assetId) {
    throw new EI360InputError('EI360_ID_REQUIRED', 'Identificadores da leitura e do ativo são obrigatórios.')
  }

  return {
    empresa_id: context.empresa_id,
    ativo_id: assetId,
    connection_id: context.connection_id,
    provider: context.provider,
    source_record_id: sourceRecordId,
    metric: input.metric,
    reading_kind: input.reading_kind,
    value: input.value,
    unit: input.unit,
    flow_direction: flowDirection,
    phase: input.phase || null,
    measured_at: measuredAt,
    collected_at: collectedAt,
    period_start: periodStart,
    period_end: periodEnd,
    source_timezone: input.source_timezone ? String(input.source_timezone).slice(0, 64) : null,
    quality,
    connector_version: String(context.connector_version || '1').slice(0, 50),
  }
}
