import mongoose from 'mongoose'

/**
 * PDF de ficha enviado pelo operador, à espera de ir para o OneDrive (2026-12-22).
 *
 * O servidor (Railway) não alcança o OneDrive; o programa diário deste escritório
 * (salvar-fichas.mjs, junto do backup) lê esta fila, grava o PDF na pasta
 * "Forte Solar/Catálogo/Fichas", marca `ficha_pdf` nos cadastros e apaga daqui.
 * Uma linha por documento (sha256), binário puro (sem base64).
 */
const FichaPdfPendenteSchema = new mongoose.Schema({
  sha256: { type: String, required: true, unique: true },
  nome: { type: String, default: null },
  tipo: { type: String, default: null },
  fabricante: { type: String, default: null },
  modelos: { type: [String], default: [] },
  tamanho_bytes: { type: Number, required: true },
  conteudo: { type: Buffer, required: true },
  criado_em: { type: Date, default: Date.now },
}, { collection: 'fichas_pdf_pendentes', versionKey: false })

export const FichaPdfPendente = mongoose.models.FichaPdfPendente || mongoose.model('FichaPdfPendente', FichaPdfPendenteSchema)
