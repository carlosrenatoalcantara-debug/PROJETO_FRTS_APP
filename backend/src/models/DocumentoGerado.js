import mongoose from 'mongoose'

/**
 * DocumentoGerado — contrato (e, depois, outros documentos) gerado a partir de
 * um template (2026-12-05).
 *
 * Guarda o CONTEÚDO MONTADO (texto já preenchido, anexos, pendências), não o
 * PDF: o PDF é redesenhado do conteúdo, idêntico, sem pesar no banco. O `hash`
 * é do conteúdo — sai no rodapé do PDF para conferência.
 * Nunca é editado: gerar de novo cria o número seguinte.
 */
const documentoSchema = new mongoose.Schema({
  empresa_id: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  projeto_ref: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  tipo: { type: String, enum: ['contrato'], default: 'contrato' },
  numero: { type: Number, required: true },              // sequência por projeto e tipo
  template_ref: { type: mongoose.Schema.Types.ObjectId, required: true },
  template_nome: { type: String, default: null },
  template_versao: { type: Number, default: null },
  anexos: { type: [String], default: () => [] },
  manuais: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
  conteudo: { type: mongoose.Schema.Types.Mixed, required: true },   // { titulo, secoes }
  hash: { type: String, required: true },
  // Formalização (próximo passo): gerado → enviado → assinado.
  situacao: { type: String, enum: ['gerado', 'enviado', 'assinado', 'substituido'], default: 'gerado' },
  gerado_por: { type: String, default: null },
  gerado_por_nome: { type: String, default: null },
  gerado_em: { type: Date, default: Date.now },
}, { collection: 'documentos_gerados' })

documentoSchema.index({ projeto_ref: 1, tipo: 1, numero: 1 }, { unique: true })

export const DocumentoGerado = mongoose.models.DocumentoGerado
  || mongoose.model('DocumentoGerado', documentoSchema)
