import mongoose from 'mongoose'
import { EI360_PROVIDER_KEYS } from '../ei360/connectorRegistry.js'
import { isEncryptedEi360Secret } from '../services/ei360SecretService.js'

const ei360ConnectionSchema = new mongoose.Schema({
  empresa_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Empresa', required: true },
  cliente_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Cliente', default: null },
  ativo_id: { type: mongoose.Schema.Types.ObjectId, ref: 'AtivoEquipamento', default: null },
  provider: { type: String, enum: EI360_PROVIDER_KEYS, required: true },
  provider_account_ref: { type: String, default: null, maxlength: 200 },
  status: { type: String, enum: ['pending', 'active', 'revoked', 'error'], default: 'pending' },
  scopes: { type: [String], default: [] },
  consent_granted_at: { type: Date, default: null },
  consent_revoked_at: { type: Date, default: null },
  secret_ciphertext: { type: String, default: null, select: false },
  secret_version: { type: Number, default: 1 },
  last_sync_at: { type: Date, default: null },
  last_sync_status: { type: String, enum: ['never', 'ok', 'error'], default: 'never' },
  reler_tudo: { type: Boolean, default: false },   // equipamento recém-vinculado: a próxima coleta busca 30 dias
  last_sync_error: { type: String, default: null, maxlength: 300 },   // texto para a tela, sem credencial
  last_sync_result: {
    type: new mongoose.Schema({
      recebidas: Number, novas: Number, atualizadas: Number, fora_da_conta: Number, series_repetidas: Number,
      tipos_sem_suporte: Number, dias_pendentes: Number,
    }, { _id: false }),
    default: null,
  },
}, {
  timestamps: true,
  collection: 'ei360_connections',
  toJSON: { transform: (_doc, ret) => { delete ret.secret_ciphertext; return ret } },
  toObject: { transform: (_doc, ret) => { delete ret.secret_ciphertext; return ret } },
})

ei360ConnectionSchema.index({ empresa_id: 1, provider: 1, status: 1 }, { name: 'ei360_tenant_provider_status' })
ei360ConnectionSchema.index({ empresa_id: 1, cliente_id: 1, provider: 1, status: 1 }, { name: 'ei360_tenant_client_provider_status' })
ei360ConnectionSchema.index({ empresa_id: 1, ativo_id: 1, provider: 1, status: 1 }, { name: 'ei360_tenant_asset_provider_status' })
ei360ConnectionSchema.pre('validate', function validarCifraDeSegredos() {
  if (this.secret_ciphertext && !isEncryptedEi360Secret(this.secret_ciphertext)) {
    this.invalidate('secret_ciphertext', 'Credenciais precisam estar cifradas.')
  }
})

export const EI360Connection = mongoose.models.EI360Connection
  || mongoose.model('EI360Connection', ei360ConnectionSchema)
export default EI360Connection
