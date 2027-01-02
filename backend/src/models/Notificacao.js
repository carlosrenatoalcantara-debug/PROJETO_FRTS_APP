import mongoose from 'mongoose'

/**
 * Notificacao — aviso do sino (in-app), por pessoa.
 *
 * Tipos: 'proposta_visualizada' (o cliente abriu o link da proposta),
 * 'safira_pendencias' (a Safira terminou e há equipamento esperando decisão) e
 * 'etiqueta_divergente' (o modelo instalado não é o do projeto).
 * Não guarda IP nem dado do visitante: só o fato, o projeto e o link interno.
 */
const notificacaoSchema = new mongoose.Schema({
  empresa_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Empresa', default: null, index: true },
  usuario_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  tipo:       { type: String, enum: ['proposta_visualizada', 'safira_pendencias', 'etiqueta_divergente', 'resposta_kit'], required: true },
  titulo:     { type: String, required: true, maxlength: 200 },
  mensagem:   { type: String, default: null, maxlength: 500 },
  link:       { type: String, default: null, maxlength: 300 },   // rota interna do app
  projeto_id: { type: mongoose.Schema.Types.ObjectId, ref: 'ProjetoFV', default: null },
  lida:       { type: Boolean, default: false, index: true },
  lida_em:    { type: Date, default: null },
}, { timestamps: true })

notificacaoSchema.index({ usuario_id: 1, createdAt: -1 })
// Avisos somem sozinhos depois de 90 dias.
notificacaoSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 3600 })

export const Notificacao = mongoose.model('Notificacao', notificacaoSchema)
