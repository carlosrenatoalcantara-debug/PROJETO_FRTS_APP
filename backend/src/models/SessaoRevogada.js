/**
 * SessaoRevogada.js — refresh tokens encerrados pelo Sair (2026-12-26).
 *
 * Guarda só o SHA-256 do token. O índice TTL apaga o registro quando o próprio
 * token venceria: depois disso ele já é recusado pela assinatura.
 */
import mongoose from 'mongoose'

const SessaoRevogadaSchema = new mongoose.Schema({
  hash: { type: String, required: true, unique: true },
  expira_em: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
}, { timestamps: { createdAt: 'revogada_em', updatedAt: false } })

export const SessaoRevogada = mongoose.models.SessaoRevogada
  || mongoose.model('SessaoRevogada', SessaoRevogadaSchema, 'sessoes_revogadas')
