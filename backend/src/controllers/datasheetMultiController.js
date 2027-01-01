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
import { compactarPdf, pdfComoImagem } from '../ai/compactarPdf.js'
import { temDadoEletrico } from '../dominio/leitura/leituraVazia.js'
import { estadoDaLeitura, mensagemDoEstado, ESTADO_LEITURA } from '../dominio/leitura/estadoLeitura.js'
import { dicasParaLeitura } from '../services/leitorAprendizado.js'
import { guardarPdfEnviado } from '../services/fichasPdfPendentes.js'

/**
 * PDF → variantes extraídas, pelo pipeline único (texto do PDF → OCR local se
 * preciso → cascata de IA). Reusado pela busca na ficha do fabricante (AE), para
 * que a extração seja a MESMA do cadastro de inversor.
 *
 * @returns {Promise<{r: object, textoOCR: string, origemTexto: string, orch: object}>}
 */
/**
 * @param {object} [o]
 * @param {string} [o.tipoEsperado]
 * @param {string} [o.fabricante]  conhecido antes da leitura (Safira, AE, busca): habilita as correções conhecidas
 * @param {boolean} [o.semCache]   relê de verdade (placar)
 * @param {boolean|null} [o.comDicas]  força ligar/desligar as correções (placar A/B); null = LEITOR_DICAS
 * @param {string} [o.excluirModelo]  placar: o caso medido não recebe as próprias correções
 */
export async function extrairVariantesDoPdf(pdfBuffer, { tipoEsperado = 'inversor', fabricante = null, semCache = false, comDicas = null, excluirModelo = null } = {}) {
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
  const dicas = await dicasParaLeitura({ tipo: tipoEsperado, fabricante, ligado: comDicas, excluirModelo })
  let r = await orch.extrairMulti({ pdfBuffer: pdfIA, textoOCR, tipoEsperado, origemTexto, semCache, dicas })
  // A IA achou o modelo e nenhum número: rótulos desenhados. Mostra a página como imagem e lê de novo.
  if (['modulo', 'inversor', 'bateria'].includes(tipoEsperado) && r.ok && r.provider !== 'internal' && !r.itens.some((i) => temDadoEletrico(i.especificacoes))) {
    const imagem = await pdfComoImagem(pdfBuffer)
    const r2 = imagem ? await orch.extrairMulti({ pdfBuffer: imagem, textoOCR, tipoEsperado, origemTexto, semCache, dicas }) : null
    if (r2?.itens?.some((i) => temDadoEletrico(i.especificacoes))) r = { ...r2, relido_como_imagem: true }
  }
  if (dicas) r.dicas_usadas = true
  // Estado honesto da leitura (cota ≠ ilegível ≠ sem modelos) — vai junto do resultado.
  r.estado = estadoDaLeitura(r, textoOCR)
  r.mensagem = mensagemDoEstado(r.estado)
  if (r.estado === ESTADO_LEITURA.OK && r.provider === 'internal') {
    const falhaIA = (r.tentativas ?? []).find((t) => t.provider !== 'internal' && !t.pulado && !t.ok)
    r.aviso = `Lido só pelo leitor de texto${falhaIA ? ` (a IA não respondeu: ${String(falhaIA.motivo ?? '').slice(0, 80)})` : ''}. Confira os campos.`
  }
  return { r, textoOCR, origemTexto, orch }
}

export const TIPOS_LEITOR = Object.freeze(['inversor', 'modulo', 'carregador_ev', 'bateria'])

export async function extrairDatasheetMulti(req, res) {
  try {
    if (!req.file) {
      return res.status(400).json({ ok: false, erro: 'Arquivo PDF não fornecido' })
    }
    const pedido = String(req.tipoLeitor ?? req.query?.tipo ?? req.body?.tipo ?? 'inversor')
    const tipoEsperado = TIPOS_LEITOR.includes(pedido) ? pedido : 'inversor'
    const { r, textoOCR, orch, origemTexto } = await extrairVariantesDoPdf(req.file.buffer, { tipoEsperado })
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

    // PDF lido com dado elétrico vai para a fila do OneDrive (casado depois pelo modelo).
    if (r.ok && (r.itens ?? []).some((i) => temDadoEletrico(i?.especificacoes))) {
      await guardarPdfEnviado({ buffer: req.file.buffer, nome: req.file.originalname ?? null, tipo: tipoEsperado,
        fabricante: r.itens[0]?.fabricante ?? null, modelos: r.itens.map((i) => i?.modelo) })
    }

    res.json({
      ok: r.ok,
      provider: r.provider,
      total: r.total,
      itens: r.itens,
      preenchimentoAssistido: r.preenchimentoAssistido,
      tentativas: r.tentativas,
      estado: r.estado,
      mensagem: r.mensagem,
      aviso: r.aviso ?? null,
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
