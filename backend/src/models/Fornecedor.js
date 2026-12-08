import mongoose from 'mongoose'

/**
 * Fornecedor de material elétrico (Lampadinha, Alphatronic, Ivanlux, Comcel…)
 * — 2026-12-08. Recebe a lista de material do Executivo para cotar, por
 * WhatsApp e/ou e-mail. Desativar não apaga: cotações antigas citam o nome.
 */
const FornecedorSchema = new mongoose.Schema({
  empresa_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Empresa', default: null, index: true },
  nome:       { type: String, required: true, trim: true, maxlength: 120 },
  contato:    { type: String, default: null, trim: true, maxlength: 120 },
  whatsapp:   { type: String, default: null, trim: true, maxlength: 20 },   // só dígitos, com DDI
  email:      { type: String, default: null, trim: true, lowercase: true, maxlength: 160 },
  ativo:      { type: Boolean, default: true },
}, { collection: 'fornecedores', timestamps: { createdAt: 'criado_em', updatedAt: 'atualizado_em' } })

export const Fornecedor = mongoose.model('Fornecedor', FornecedorSchema)
