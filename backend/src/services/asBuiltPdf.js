/**
 * asBuiltPdf.js — desenha o As-Built a partir do registro congelado (2026-12-14).
 * Só equipamentos COMISSIONADOS (inversores/micros, com série, datalogger e a medição do
 * comissionamento). Não decide nada: o mesmo registro gera o mesmo PDF. Fotos não entram
 * aqui: vão direto para a pasta do projeto no OneDrive.
 */
import PDFDocument from 'pdfkit'

const COR = { texto: '#1f2937', suave: '#6b7280', titulo: '#0f172a', borda: '#cbd5e1', vazio: '#92400e' }
const M = 50
const limpar = (s) => String(s ?? '').replace(/[‐‑‒]/g, '-').replace(/[“”]/g, '"').replace(/[‘’]/g, "'")
const dataBr = (d) => (d ? new Date(d).toLocaleDateString('pt-BR', { timeZone: 'America/Fortaleza' }) : '—')
const num = (v) => (v === null || v === undefined || v === '' ? '—' : String(v).replace('.', ','))

const ROTULO_MEDICAO = { voc_v: 'Voc (V)', isc_a: 'Isc (A)', vac_v: 'Vac (V)', iac_a: 'Iac (A)', potencia_kw: 'Potência (kW)', potencia_w: 'Potência (W)' }

/**
 * @param {{ projetoNome:string, revisao:number, emitidoEm:Date, emitidoPor?:string|null, hash:string,
 *           conversores: object[] }} d
 * @returns {Promise<Buffer>}
 */
export function renderizarAsBuiltPdf({ projetoNome, revisao, emitidoEm, emitidoPor = null, hash, conversores = [] }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: M, info: { Title: `As-Built rev ${revisao}`, CreationDate: new Date(emitidoEm) } })
    const partes = []
    doc.on('data', (c) => partes.push(c))
    doc.on('end', () => resolve(Buffer.concat(partes)))
    doc.on('error', reject)
    const W = doc.page.width - M * 2

    doc.font('Helvetica-Bold').fontSize(16).fillColor(COR.titulo).text(limpar(`As-Built - ${projetoNome}`), M, M)
    doc.font('Helvetica').fontSize(9).fillColor(COR.suave)
      .text(limpar(`Revisão ${revisao} · emitido em ${dataBr(emitidoEm)}${emitidoPor ? ` por ${emitidoPor}` : ''}`))
    doc.moveDown(0.8)
    doc.font('Helvetica-Bold').fontSize(11).fillColor(COR.titulo).text('Equipamentos comissionados')
    doc.moveDown(0.4)

    if (!conversores.length) {
      doc.font('Helvetica').fontSize(10).fillColor(COR.vazio).text('Nenhum equipamento comissionado neste registro.')
    }
    for (const a of conversores) {
      if (doc.y > doc.page.height - 170) doc.addPage()
      const topo = doc.y
      doc.font('Helvetica-Bold').fontSize(10).fillColor(COR.texto)
        .text(limpar(`${a.codigo ? `${a.codigo} · ` : ''}${a.fabricante ?? ''} ${a.modelo ?? ''}`.trim()), M, topo, { width: W })
      const linha = (rot, val) => {
        doc.font('Helvetica').fontSize(9).fillColor(COR.suave).text(rot, M + 8, doc.y, { continued: true, width: W - 8 })
        doc.fillColor(COR.texto).text(limpar(`  ${val}`))
      }
      linha('Tipo: ', a.tipo ?? '—')
      linha('Número de série: ', a.numero_serie ?? '—')
      linha('Datalogger (ID): ', a.logger_id ?? '—')
      linha('Comissionado em: ', `${dataBr(a.data_comissionamento)}${a.comissionado_por ? ` por ${a.comissionado_por}` : ''}`)
      const med = a.medicao && typeof a.medicao === 'object' ? a.medicao : {}
      const ms = Object.entries(ROTULO_MEDICAO).filter(([k]) => med[k] !== undefined && med[k] !== null).map(([k, r]) => `${r}: ${num(med[k])}`)
      if (ms.length) linha('Medição: ', ms.join(' · '))
      if (med.observacao) linha('Observação: ', med.observacao)
      doc.moveDown(0.3)
      doc.moveTo(M, doc.y).lineTo(M + W, doc.y).strokeColor(COR.borda).lineWidth(0.5).stroke()
      doc.moveDown(0.5)
    }
    doc.font('Helvetica').fontSize(7.5).fillColor(COR.suave)
      .text(limpar(`Registro congelado · hash ${String(hash ?? '').slice(0, 12)}`), M, doc.page.height - M - 10, { width: W, align: 'right' })
    doc.end()
  })
}
