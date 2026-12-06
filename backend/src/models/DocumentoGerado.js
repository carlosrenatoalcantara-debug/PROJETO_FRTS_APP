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
  // Pacote para assinatura (2026-12-06) — regras em dominio/formalizacao/pacoteAssinatura.js.
  envio: { type: mongoose.Schema.Types.Mixed, default: null },        // { canal, destinatario, em, ... }
  assinatura: { type: mongoose.Schema.Types.Mixed, default: null },   // { forma, referencia, em, ... }
  // Documentos da concessionária no pacote; ausente = lista padrão nunca editada.
  itens_pacote: {
    type: [new mongoose.Schema({
      id: { type: String, required: true },
      nome: { type: String, required: true },
      assinado: { type: Boolean, default: false },
      assinado_em: { type: Date, default: null },
    }, { _id: false })],
    default: undefined,
  },
  substituido_por: { type: Number, default: null },
  eventos: {
    type: [new mongoose.Schema({
      em: { type: Date, required: true }, por: { type: String, default: null }, nome: { type: String, default: null },
      acao: { type: String, required: true }, detalhe: { type: String, default: null },
    }, { _id: false })],
    default: () => [],
  },
}, { collection: 'documentos_gerados' })

documentoSchema.index({ projeto_ref: 1, tipo: 1, numero: 1 }, { unique: true })

export const DocumentoGerado = mongoose.models.DocumentoGerado
  || mongoose.model('DocumentoGerado', documentoSchema)
