import mongoose from 'mongoose'

/**
 * TemplateDocumento — modelo de documento da organização (2026-12-05).
 *
 * Texto com campos {{grupo.campo}} do catálogo fixo (dominio/templates/
 * camposTemplate.js). Cada edição sobe a `versao` e guarda a anterior em
 * `historico` — o documento gerado registra a versão do template que usou.
 * Não se apaga: arquiva (documentos já gerados continuam rastreáveis).
 */
const secaoSchema = new mongoose.Schema({
  id: { type: String, required: true },
  tipo: { type: String, enum: ['clausula', 'anexo', 'bloco'], required: true },
  titulo: { type: String, default: '' },
  texto: { type: String, default: '' },
  bloco: { type: String, default: null },
  marcado_padrao: { type: Boolean, default: true },
}, { _id: false })

const templateSchema = new mongoose.Schema({
  empresa_id: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  tipo: { type: String, enum: ['contrato', 'orcamento'], required: true },
  modulo: { type: String, enum: ['fv', 'ev', 'geral'], default: 'geral' },
  nome: { type: String, required: true },
  descricao: { type: String, default: '' },
  titulo: { type: String, default: '' },
  notas_internas: { type: String, default: '' },
  secoes: { type: [secaoSchema], default: () => [] },
  // Padrões dos campos `manual.*` (prazo, escopo…) — editáveis na geração.
  valores_padrao: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
  origem_modelo: { type: String, default: null },   // chave do modelo inicial, se veio de um
  versao: { type: Number, default: 1 },
  arquivado: { type: Boolean, default: false },
  arquivado_em: { type: Date, default: null },
  arquivado_por: { type: String, default: null },
  criado_por: { type: String, default: null },
  atualizado_por: { type: String, default: null },
  // Versões anteriores (últimas 30), para auditoria e recuperação.
  historico: { type: [mongoose.Schema.Types.Mixed], default: () => [], select: false },
}, { timestamps: true, collection: 'templates_documento' })

templateSchema.index({ empresa_id: 1, arquivado: 1, tipo: 1 })

export const TemplateDocumento = mongoose.models.TemplateDocumento
  || mongoose.model('TemplateDocumento', templateSchema)
