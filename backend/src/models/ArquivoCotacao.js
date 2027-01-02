import mongoose from 'mongoose'

/**
 * Arquivo que o distribuidor mandou — P1-COT-RESP-01. Fica no MongoDB, e não no
 * disco do servidor, que é apagado a cada nova versão. Privado: só sai por link
 * temporário assinado. O nome é nosso; o que veio no envio não é guardado.
 */
const s = new mongoose.Schema({
  empresa_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Empresa', default: null, index: true },
  cotacao_id: { type: mongoose.Schema.Types.ObjectId, ref: 'CotacaoMaterial', required: true },
  hash:       { type: String, required: true },   // SHA-256 do conteúdo
  ext:        { type: String, enum: ['pdf', 'jpg', 'png', 'xlsx'], required: true },
  mime:       { type: String, required: true },
  nome:       { type: String, required: true },
  tamanho:    { type: Number, required: true },
  dados:      { type: Buffer, required: true, select: false },
}, { collection: 'arquivos_cotacao', timestamps: { createdAt: 'criado_em', updatedAt: false } })

s.index({ cotacao_id: 1, hash: 1 }, { unique: true })   // o mesmo arquivo duas vezes é um só

export const ArquivoCotacao = mongoose.model('ArquivoCotacao', s)
