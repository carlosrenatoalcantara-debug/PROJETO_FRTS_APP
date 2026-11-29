/**
 * datasheetMultiController.js — P0-INV-01C
 *
 * Extração MULTI-MODELO via AIOrchestrator (1 PDF → N modelos). Endpoint NOVO,
 * não toca o /extrair-datasheet legado (zero regressão).
 *
 *   POST /api/datasheet/extrair-multi  (multipart: pdf)
 *   → { ok, provider, total, itens:[{fabricante,modelo,tipo,especificacoes,qualidade}], ... }
 */

import { PDFParse } from 'pdf-parse'
import { getOrchestrator } from '../ai/index.js'
import { precisaOCR, extrairTextoOCR } from '../ai/ocr.js'
import { compactarPdf } from '../ai/compactarPdf.js'

/**
 * PDF → variantes extraídas, pelo pipeline único (texto do PDF → OCR local se
 * preciso → cascata de IA). Reusado pela busca na ficha do fabricante (AE), para
 * que a extração seja a MESMA do cadastro de inversor.
 *
 * @returns {Promise<{r: object, textoOCR: string, origemTexto: string, orch: object}>}
 */
export async function extrairVariantesDoPdf(pdfBuffer, { tipoEsperado = 'inversor' } = {}) {
  // Extração de TEXTO da camada do PDF (pdf-parse) — alimenta a cascata.
  let textoOCR = ''
  try {
    const parser = new PDFParse({ data: pdfBuffer })
    const tr = await parser.getText()
    await parser.destroy()
    textoOCR = (tr?.text || '').toString()
  } catch (e) {
    console.warn('[extrair-multi] extração de texto falhou:', e.message)
  }

  // P1-INV-OCR-01: PDF SEM camada de texto (scan/imagem) → OCR LOCAL (mupdf +
  // tesseract). O texto do OCR entra no MESMO pipeline (sem fluxo paralelo).
  let origemTexto = 'pdf_texto'
  if (precisaOCR(textoOCR)) {
    try {
      const ocr = await extrairTextoOCR(pdfBuffer)
      if (ocr.texto && ocr.texto.length > textoOCR.length) { textoOCR = ocr.texto; origemTexto = 'ocr' }
      console.log('[extrair-multi] OCR acionado: paginas=%d chars=%d', ocr.paginas, ocr.texto.length)
    } catch (e) {
      console.warn('[extrair-multi] OCR falhou:', e.message)
    }
  }

  const orch = getOrchestrator()
  const pdfIA = await compactarPdf(pdfBuffer)
  const r = await orch.extrairMulti({ pdfBuffer: pdfIA, textoOCR, tipoEsperado, origemTexto })
  return { r, textoOCR, origemTexto, orch }
}

export async function extrairDatasheetMulti(req, res) {
  try {
    if (!req.file) {
      return res.status(400).json({ ok: false, erro: 'Arquivo PDF não fornecido' })
    }
    const { r, textoOCR, orch } = await extrairVariantesDoPdf(req.file.buffer, { tipoEsperado: 'inversor' })
    const health = orch.health_snapshot()

    // ── P0-AI-01-FINAL: INSTRUMENTAÇÃO ─────────────────────────────────────────
    // Registra no log (Railway) a evidência decisiva de QUEM venceu e POR QUE os
    // outros providers foram pulados/falharam — sem expor segredos.
    const specs0 = r.itens?.[0]?.especificacoes || {}
    const erroPorProvider = {}
    for (const t of (r.tentativas || [])) {
      if (t && (t.motivo || t.pulado)) erroPorProvider[t.provider] = t.motivo || t.pulado
    }
    console.log('════════ [extrair-multi] DIAGNÓSTICO ════════')
    console.log('[extrair-multi] provider_vencedor=%s total=%d ocr_chars=%d', r.provider, r.total, textoOCR.length)
    console.log('[extrair-multi] tentativas=%s', JSON.stringify(r.tentativas))
    console.log('[extrair-multi] erros_por_provider=%s', JSON.stringify(erroPorProvider))
    console.log('[extrair-multi] breakers=%s', JSON.stringify(health.map(h => ({ p: h.provider, status: h.status, breaker: h.estadoBreaker, ultimoErro: h.ultimoErro }))))
    console.log('[extrair-multi] specs0_keys=%s qualidade0=%s', JSON.stringify(Object.keys(specs0)), JSON.stringify(r.itens?.[0]?.qualidade?.score ?? null))
    console.log('═════════════════════════════════════════════')

    res.json({
      ok: r.ok,
      provider: r.provider,
      total: r.total,
      itens: r.itens,
      preenchimentoAssistido: r.preenchimentoAssistido,
      tentativas: r.tentativas,
      // P0-AI-01-FINAL: evidência de runtime exposta na própria resposta
      _diagnostico: {
        provider_vencedor: r.provider,
        erros_por_provider: erroPorProvider,
        breakers: health,
        specs0_keys: Object.keys(specs0),
        ocr_chars: textoOCR.length,
        origem_texto: origemTexto,   // 'pdf_texto' (🟢) | 'ocr' (🟡)
      },
    })
  } catch (err) {
    console.error('❌ Erro em extrair-multi:', err)
    res.status(500).json({ ok: false, erro: err.message })
  }
}
