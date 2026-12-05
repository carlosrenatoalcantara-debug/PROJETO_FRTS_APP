/**
 * contratoPdf.js — desenha o documento montado por dominio/templates/
 * documentoContrato.js (2026-12-05). Não decide nada: só desenha.
 *
 *   • pendência sai em vermelho "[PENDENTE: …]" — nunca em branco;
 *   • rascunho leva marca d'água em todas as páginas;
 *   • rodapé com nº do documento e o início do hash do conteúdo;
 *   • data de criação do PDF = data da geração (o mesmo registro gera o mesmo PDF).
 */
import PDFDocument from 'pdfkit'

const COR = { texto: '#1f2937', suave: '#6b7280', titulo: '#0f172a', pendente: '#b91c1c', borda: '#cbd5e1', aviso: '#92400e', avisoFundo: '#fffbeb' }
const M = 56

// Helvetica padrão é WinAnsi: troca o que ela não tem por equivalente.
const limpar = (s) => String(s ?? '')
  .replace(/[‐‑‒]/g, '-')
  .replace(/[   ]/g, ' ')
  .replace(/[“”]/g, '"')
  .replace(/[‘’]/g, "'")

function escreverSegmentos(doc, segmentos, { fonte = 'Helvetica', tam = 10, largura, alinhar = 'justify', x = M } = {}) {
  if (!segmentos?.length) return
  const ultimo = segmentos.length - 1
  // pdfkit justifica mal texto `continued` (espaços largos na emenda dos
  // campos): parágrafo com campo sai alinhado à esquerda.
  if (alinhar === 'justify' && segmentos.length > 1) alinhar = 'left'
  doc.x = x
  segmentos.forEach((p, i) => {
    const opts = { width: largura, align: alinhar, continued: i < ultimo, lineGap: 2 }
    if (p.campo && !p.valor) {
      doc.font('Helvetica-Bold').fontSize(tam).fillColor(COR.pendente).text(limpar(`[PENDENTE: ${p.rotulo}]`), opts)
    } else {
      doc.font(fonte).fontSize(tam).fillColor(COR.texto).text(limpar(p.campo ? p.valor : p.texto), opts)
    }
  })
}

function tabela(doc, linhas, W) {
  const c1 = 150
  for (const [k, v] of linhas) {
    const h = Math.max(doc.font('Helvetica').fontSize(9.5).heightOfString(limpar(v), { width: W - c1 - 16 }), 12) + 10
    if (doc.y + h > doc.page.height - 70) doc.addPage()
    const y = doc.y
    doc.rect(M, y, W, h).strokeColor(COR.borda).lineWidth(0.5).stroke()
    doc.fillColor(COR.titulo).font('Helvetica-Bold').fontSize(9).text(limpar(k), M + 6, y + 5, { width: c1 - 10 })
    doc.fillColor(COR.texto).font('Helvetica').fontSize(9.5).text(limpar(v), M + c1, y + 5, { width: W - c1 - 8 })
    doc.y = y + h
  }
  doc.x = M
}

/**
 * @param {object} documento  saída de montarContrato
 * @param {object} meta       { numero, geradoEm: Date, rascunho: boolean, templateNome, templateVersao }
 * @returns {Promise<Buffer>}
 */
export function renderizarContratoPdf(documento, meta = {}) {
  const gerado = meta.geradoEm ? new Date(meta.geradoEm) : new Date()
  const doc = new PDFDocument({
    size: 'A4', margins: { top: 56, bottom: 64, left: M, right: M }, bufferPages: true,
    info: { Title: limpar(documento.titulo.map((s) => s.valor ?? s.texto ?? '').join('')), Creator: 'Forte Solar', CreationDate: gerado, ModDate: gerado },
  })
  const W = doc.page.width - 2 * M
  const partes = []
  doc.on('data', (b) => partes.push(b))
  const fim = new Promise((r) => doc.on('end', () => r(Buffer.concat(partes))))

  // Título
  doc.moveDown(0.5)
  escreverSegmentos(doc, documento.titulo, { fonte: 'Helvetica-Bold', tam: 14, largura: W, alinhar: 'center' })
  doc.moveDown(1.2)

  let primeiroAnexo = true
  for (const s of documento.secoes) {
    if (s.tipo === 'anexo' && primeiroAnexo) { doc.addPage(); primeiroAnexo = false } else if (s.tipo === 'anexo') doc.moveDown(1.2)
    if (doc.y > doc.page.height - 140) doc.addPage()

    if (s.titulo?.length) {
      escreverSegmentos(doc, s.titulo, { fonte: 'Helvetica-Bold', tam: s.tipo === 'anexo' ? 12 : 10.5, largura: W, alinhar: 'left' })
      doc.moveDown(0.35)
    }
    for (const par of s.paragrafos) { escreverSegmentos(doc, par, { largura: W }); doc.moveDown(0.45) }

    const c = s.conteudo
    if (s.bloco === 'assinaturas' && c) {
      doc.moveDown(1)
      if (doc.y > doc.page.height - 230) doc.addPage()
      const local = [c.local_data?.cidade ?? '[PENDENTE: Local de assinatura]', c.local_data?.data].filter(Boolean).join(', ')
      doc.font('Helvetica').fontSize(10).fillColor(c.local_data?.cidade ? COR.texto : COR.pendente).text(limpar(`${local}.`), M, doc.y, { width: W, align: 'right' })
      doc.moveDown(3)
      const y0 = doc.y
      const col = (W - 30) / 2
      c.partes.forEach((p, i) => {
        const x = M + i * (col + 30)
        doc.moveTo(x, y0).lineTo(x + col, y0).strokeColor(COR.texto).lineWidth(0.6).stroke()
        doc.font('Helvetica-Bold').fontSize(9).fillColor(COR.titulo).text(limpar(`${p.papel}${p.nome ? ` — ${p.nome}` : ''}`), x, y0 + 4, { width: col })
        doc.font('Helvetica').fontSize(8.5).fillColor(COR.texto)
        for (const l of p.linhas) doc.text(limpar(l), x, doc.y, { width: col })
      })
      doc.y = y0 + 60
      doc.x = M
      doc.font('Helvetica').fontSize(9).fillColor(COR.texto).text('Testemunhas:', M, doc.y)
      doc.moveDown(2)
      const y1 = doc.y
      for (let i = 0; i < (c.testemunhas ?? 2); i++) {
        const x = M + i * (col + 30)
        doc.moveTo(x, y1).lineTo(x + col, y1).strokeColor(COR.texto).lineWidth(0.6).stroke()
        doc.font('Helvetica').fontSize(8.5).text(`${i + 1}. Nome:                                  CPF:`, x, y1 + 4, { width: col })
      }
      doc.y = y1 + 30
      doc.x = M
    } else if (c?.tabela) {
      if (c.sem_dados) doc.font('Helvetica-Oblique').fontSize(9).fillColor(COR.suave).text('Indicadores financeiros indisponíveis para este projeto.', M, doc.y, { width: W })
      tabela(doc, c.tabela, W)
      if (c.aviso) {
        doc.moveDown(0.6)
        const h = doc.font('Helvetica-Bold').fontSize(9).heightOfString(limpar(c.aviso), { width: W - 20 }) + 16
        if (doc.y + h > doc.page.height - 70) doc.addPage()
        const y = doc.y
        doc.rect(M, y, W, h).fillAndStroke(COR.avisoFundo, COR.aviso)
        doc.fillColor(COR.aviso).font('Helvetica-Bold').fontSize(9).text(limpar(c.aviso), M + 10, y + 8, { width: W - 20, align: 'justify' })
        doc.y = y + h + 4
        doc.x = M
      }
    }
    doc.moveDown(0.6)
  }

  // Rodapé e marca d'água em todas as páginas.
  const faixa = doc.bufferedPageRange()
  const rodape = limpar([
    meta.numero ? `Contrato nº ${meta.numero}` : null,
    meta.templateNome ? `${meta.templateNome} v${meta.templateVersao ?? '?'}` : null,
    `conferência ${documento.hash.slice(0, 12)}`,
  ].filter(Boolean).join(' · '))
  for (let i = faixa.start; i < faixa.start + faixa.count; i++) {
    doc.switchToPage(i)
    if (meta.rascunho) {
      doc.save().rotate(-35, { origin: [doc.page.width / 2, doc.page.height / 2] })
        .font('Helvetica-Bold').fontSize(80).fillColor('#ef4444').fillOpacity(0.12)
        .text('RASCUNHO', 0, doc.page.height / 2 - 40, { width: doc.page.width, align: 'center', lineBreak: false })
        .restore().fillOpacity(1)
    }
    const bm = doc.page.margins.bottom
    doc.page.margins.bottom = 0
    doc.font('Helvetica').fontSize(7.5).fillColor(COR.suave)
      .text(`${rodape} · página ${i - faixa.start + 1} de ${faixa.count}`, M, doc.page.height - 40, { width: W, align: 'center', lineBreak: false })
    doc.page.margins.bottom = bm
  }
  doc.end()
  return fim
}
