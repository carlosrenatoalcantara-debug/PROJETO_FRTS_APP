/**
 * Põe o PDF enviado pelo operador na fila do OneDrive (2026-12-22).
 * Nunca derruba o envio: qualquer falha aqui só vai para o log.
 */
import { createHash } from 'node:crypto'
import { FichaPdfPendente } from '../models/FichaPdfPendente.js'

/** Documento do Mongo tem teto de 16 MB; folga para o resto da linha. */
export const LIMITE_PDF_BYTES = 15 * 1024 * 1024
/** Atlas gratuito tem 512 MB: a fila não passa disto (o programa diário esvazia). */
export const LIMITE_FILA_BYTES = 150 * 1024 * 1024

const ehPdf = (b) => Buffer.isBuffer(b) && b.length > 4 && b.subarray(0, 5).toString('latin1') === '%PDF-'

/**
 * @returns {Promise<{guardado: boolean, motivo?: string, sha256?: string}>}
 */
export async function guardarPdfEnviado({ buffer, nome = null, tipo = null, fabricante = null, modelos = [] } = {}) {
  try {
    if (!ehPdf(buffer)) return { guardado: false, motivo: 'nao_pdf' }
    if (buffer.length > LIMITE_PDF_BYTES) return { guardado: false, motivo: 'grande_demais' }
    const sha256 = createHash('sha256').update(buffer).digest('hex')
    const limpos = [...new Set((modelos ?? []).map((m) => String(m ?? '').trim()).filter(Boolean))].slice(0, 50)
    const ja = await FichaPdfPendente.findOne({ sha256 }).select('modelos').lean()
    if (ja) {
      if (limpos.length) await FichaPdfPendente.updateOne({ sha256 }, { $addToSet: { modelos: { $each: limpos } } })
      return { guardado: true, sha256 }
    }
    const [{ total = 0 } = {}] = await FichaPdfPendente.aggregate([{ $group: { _id: null, total: { $sum: '$tamanho_bytes' } } }])
    if (total + buffer.length > LIMITE_FILA_BYTES) return { guardado: false, motivo: 'fila_cheia' }
    await FichaPdfPendente.create({ sha256, nome, tipo, fabricante, modelos: limpos, tamanho_bytes: buffer.length, conteudo: buffer })
    return { guardado: true, sha256 }
  } catch (err) {
    console.warn('[fichas-pdf] não entrou na fila do OneDrive:', err?.message)
    return { guardado: false, motivo: 'erro' }
  }
}
