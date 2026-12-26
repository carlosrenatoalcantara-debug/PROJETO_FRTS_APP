import mongoose from 'mongoose'

/**
 * PDF de CERTIFICADO (INMETRO/IEC) à espera do OneDrive (2026-12-26).
 *
 * Coleção separada das fichas de propósito: o programa das fichas trata tudo o
 * que está na fila dele como datasheet. O destino vem do cadastro que cita este
 * sha256 em `documentos_tecnicos[].pdf_pendente` — quem grava é salvar-certificados.mjs.
 */
const CertificadoPdfPendenteSchema = new mongoose.Schema({
  sha256: { type: String, required: true, unique: true },
  nome: { type: String, default: null },
  tamanho_bytes: { type: Number, required: true },
  conteudo: { type: Buffer, required: true },
  criado_em: { type: Date, default: Date.now },
}, { collection: 'certificados_pdf_pendentes', versionKey: false })

export const CertificadoPdfPendente = mongoose.models.CertificadoPdfPendente || mongoose.model('CertificadoPdfPendente', CertificadoPdfPendenteSchema)
