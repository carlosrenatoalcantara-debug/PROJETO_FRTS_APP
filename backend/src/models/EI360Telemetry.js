import mongoose from 'mongoose'
import { EI360_METRICS, EI360_QUALITY, EI360_FLOW_DIRECTIONS } from '../ei360/telemetryContract.js'
import { EI360_PROVIDER_KEYS } from '../ei360/connectorRegistry.js'

const ei360TelemetrySchema = new mongoose.Schema({
  empresa_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Empresa', required: true, index: true },
  ativo_id: { type: mongoose.Schema.Types.ObjectId, ref: 'AtivoEquipamento', required: true, index: true },
  connection_id: { type: mongoose.Schema.Types.ObjectId, ref: 'EI360Connection', required: true, index: true },
  provider: { type: String, enum: EI360_PROVIDER_KEYS, required: true },
  source_record_id: { type: String, required: true, maxlength: 200 },
  metric: { type: String, enum: Object.keys(EI360_METRICS), required: true },
  reading_kind: { type: String, enum: ['instantaneous', 'cumulative', 'interval', 'status'], required: true },
  value: { type: mongoose.Schema.Types.Mixed, required: true },
  unit: { type: String, enum: ['W', 'kW', 'Wh', 'kWh', 'V', 'A', 'state'], required: true },
  flow_direction: { type: String, enum: EI360_FLOW_DIRECTIONS, default: 'none' },
  phase: { type: String, default: null, maxlength: 20 },
  measured_at: { type: Date, required: true, index: true },
  collected_at: { type: Date, required: true },
  source_timezone: { type: String, default: null, maxlength: 64 },
  period_start: { type: Date, default: null },
  period_end: { type: Date, default: null },
  quality: { type: String, enum: EI360_QUALITY, default: 'good' },
  connector_version: { type: String, required: true, maxlength: 50 },
}, {
  timestamps: true,
  collection: 'ei360_telemetry',
  strict: 'throw',
})

ei360TelemetrySchema.index(
  { empresa_id: 1, connection_id: 1, source_record_id: 1, metric: 1, measured_at: 1 },
  { unique: true, name: 'ei360_reading_idempotency' },
)
ei360TelemetrySchema.index({ empresa_id: 1, ativo_id: 1, measured_at: -1 }, { name: 'ei360_asset_timeline' })
ei360TelemetrySchema.index({ empresa_id: 1, metric: 1, measured_at: -1 }, { name: 'ei360_tenant_metric_timeline' })

export const EI360Telemetry = mongoose.models.EI360Telemetry
  || mongoose.model('EI360Telemetry', ei360TelemetrySchema)
export default EI360Telemetry
