/**
 * propostaGrupoPdf.js — FV-ORC-001 (b)
 *
 * Desenha a proposta técnico-comercial de grupo a partir do modelo PURO de
 * `dominio/proposta/documentoProposta.js`. Aqui não se decide nada: cada valor
 * já chega pronto, e o que falta chega como `null` (mostrado "—").
 *
 * pdfkit, A4, Helvetica (WinAnsi: × · – ² ÷ são seguros).
 */
import PDFDocument from 'pdfkit'
import { readFileSync, existsSync } from 'fs'
import { fileURLToPath } from 'url'
import path from 'path'
import { FOTO } from './fotoDoLocalService.js'

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const LOGO_PADRAO = path.resolve(AQUI, '../assets/proposta/logo-forte-solar.png')

const COR = {
  navy: '#17365d', teal: '#2f8f74', texto: '#1f2937', suave: '#5b6878',
  linha: '#c9d3df', zebra: '#e9f0f7', azul: '#3d7fb5', laranja: '#e0912f',
  vermelho: '#d4554b', okBg: '#eaf6f0', okBorda: '#2f8f74', alertaBg: '#fdf4e6',
  alertaBorda: '#d98b2b', falhaBg: '#fbeaea', falhaBorda: '#c0392b', cinzaBarra: '#a9b8c8',
}
const M = 50
const W = 595.28 - 2 * M

const brl = (v) => (v === null || v === undefined ? '—'
  : `R$ ${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
const n0 = (v) => (v === null || v === undefined ? '—' : Math.round(v).toLocaleString('pt-BR'))
const n2 = (v) => (v === null || v === undefined ? '—' : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
const tarifa = (v) => (v === null || v === undefined ? '—' : `R$ ${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 5, maximumFractionDigits: 5 })}`)

/** Logo: o da empresa (branding.logo, dataURL PNG/JPEG) ou o padrão. */
function lerLogo(logo) {
  if (typeof logo === 'string') {
    const m = logo.match(/^data:image\/(png|jpe?g);base64,(.+)$/i)
    if (m) { try { return Buffer.from(m[2], 'base64') } catch { /* cai no padrão */ } }
  }
  return existsSync(LOGO_PADRAO) ? readFileSync(LOGO_PADRAO) : null
}

export function renderizarPropostaGrupo(d, { fotoLocal = null } = {}) {
  const doc = new PDFDocument({ size: 'A4', margins: { top: 80, bottom: 60, left: M, right: M }, bufferPages: true })
  const logo = lerLogo(d.emissor.logo)
  const cabecalho = `PROPOSTA TÉCNICO-COMERCIAL | ${[d.capa.cliente, d.capa.unidade].filter(Boolean).join(' · ').toUpperCase()}`

  // ── primitivas ──────────────────────────────────────────────────────────
  const limite = () => doc.page.height - doc.page.margins.bottom
  const garantir = (h) => { if (doc.y + h > limite()) novaPagina() }
  function novaPagina() {
    doc.addPage()
    doc.rect(0, 0, doc.page.width, 46).fill(COR.navy)
    if (logo) {
      doc.roundedRect(M - 6, 6, 128, 34, 3).fill('#ffffff')
      try { doc.image(logo, M, 9, { height: 28 }) } catch { /* imagem inválida: segue sem */ }
    }
    doc.fillColor('#ffffff').font('Helvetica').fontSize(7.5)
      .text(cabecalho, M + 140, 19, { width: W - 140, align: 'right', lineBreak: false })
    doc.x = M; doc.y = 66
  }
  const h1 = (t, sub) => {
    doc.fillColor(COR.navy).font('Helvetica-Bold').fontSize(18).text(t, M, doc.y, { width: W })
    if (sub) doc.moveDown(0.2).fillColor(COR.suave).font('Helvetica').fontSize(9.5).text(sub, { width: W })
    doc.moveDown(0.6)
  }
  const h2 = (t) => {
    garantir(40)
    doc.moveDown(0.4).fillColor(COR.teal).font('Helvetica-Bold').fontSize(12).text(t, M, doc.y, { width: W })
    doc.moveDown(0.35)
  }
  const p = (t, { cor = COR.texto, tam = 9.5, ...o } = {}) => {
    if (!t) return
    doc.fillColor(cor).font('Helvetica').fontSize(tam).text(t, M, doc.y, { width: W, lineGap: 1.5, ...o })
    doc.moveDown(0.4)
  }

  /** Tabela chave → valor (diagnóstico, kit). */
  function tabelaKV(linhas) {
    const c1 = 140
    for (const [i, [k, v]] of linhas.entries()) {
      doc.font('Helvetica').fontSize(9.5)
      const h = Math.max(24, doc.heightOfString(v ?? '—', { width: W - c1 - 16 }) + 12)
      garantir(h)
      const y = doc.y
      doc.rect(M, y, c1, h).fill(COR.zebra)
      if (i % 2 === 0) doc.rect(M + c1, y, W - c1, h).fill(COR.zebra)
      doc.rect(M, y, W, h).lineWidth(0.5).stroke(COR.linha)
      doc.moveTo(M + c1, y).lineTo(M + c1, y + h).stroke(COR.linha)
      doc.fillColor(COR.navy).font('Helvetica-Bold').fontSize(9).text(k, M + 8, y + 7, { width: c1 - 14 })
      doc.fillColor(COR.texto).font('Helvetica').fontSize(9.5).text(v ?? '—', M + c1 + 8, y + 7, { width: W - c1 - 16 })
      doc.y = y + h
    }
    doc.x = M
    doc.moveDown(0.5)
  }

  /** Tabela com cabeçalho navy. `alinhar`: 'left' | 'center' por coluna. */
  function tabela(cab, linhas, larguras, { alinhar = [], negritoPrimeira = true } = {}) {
    const ws = larguras.map((f) => f * W)
    const desenharCab = () => {
      doc.font('Helvetica-Bold').fontSize(8.5)
      const h = Math.max(...cab.map((c, i) => doc.heightOfString(c, { width: ws[i] - 10 }))) + 14
      const y = doc.y
      doc.rect(M, y, W, h).fill(COR.navy)
      let x = M
      cab.forEach((c, i) => { doc.fillColor('#ffffff').text(c, x + 5, y + 7, { width: ws[i] - 10, align: 'center' }); x += ws[i] })
      doc.y = y + h
    }
    garantir(60)
    desenharCab()
    linhas.forEach((l, r) => {
      doc.font('Helvetica').fontSize(9)
      const h = Math.max(...l.map((c, i) => doc.heightOfString(String(c ?? '—'), { width: ws[i] - 10 }))) + 14
      if (doc.y + h > limite()) { novaPagina(); desenharCab() }
      const y = doc.y
      if (r % 2 === 0) doc.rect(M, y, W, h).fill(COR.zebra)
      doc.rect(M, y, W, h).lineWidth(0.5).stroke(COR.linha)
      let x = M
      l.forEach((c, i) => {
        const bold = (negritoPrimeira && i === 0) || (i === l.length - 1 && cab.length > 2 && /total/i.test(cab.at(-1)))
        doc.fillColor(i === 0 ? COR.navy : COR.texto).font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9)
          .text(String(c ?? '—'), x + 5, y + 7, { width: ws[i] - 10, align: alinhar[i] ?? (i === 0 ? 'left' : 'center') })
        x += ws[i]
      })
      doc.y = y + h
    })
    doc.x = M
    doc.moveDown(0.5)
  }

  function caixa(status, titulo, texto) {
    const [bg, borda] = status === 'ok' ? [COR.okBg, COR.okBorda]
      : status === 'falha' ? [COR.falhaBg, COR.falhaBorda] : [COR.alertaBg, COR.alertaBorda]
    doc.font('Helvetica').fontSize(8.8)
    const h = doc.heightOfString(texto, { width: W - 24 }) + (titulo ? 30 : 18)
    garantir(h + 6)
    const y = doc.y
    doc.rect(M, y, W, h).fill(bg)
    doc.rect(M, y, W, h).lineWidth(0.8).stroke(borda)
    let ty = y + 9
    if (titulo) {
      doc.fillColor(borda).font('Helvetica-Bold').fontSize(8.5).text(titulo.toUpperCase(), M + 12, ty, { width: W - 24 })
      ty = doc.y + 3
    }
    doc.fillColor(COR.texto).font('Helvetica').fontSize(8.8).text(texto, M + 12, ty, { width: W - 24 })
    doc.y = y + h; doc.x = M
    doc.moveDown(0.6)
  }

  /** Foto aérea do local, com os créditos que já vêm na imagem. */
  function fotoAerea(img) {
    const h = W * (FOTO.altura / FOTO.largura)
    garantir(h + 22)
    const y = doc.y
    try { doc.image(img, M, y, { width: W, height: h }) } catch { return }   // imagem inválida: segue sem
    doc.rect(M, y, W, h).lineWidth(0.5).stroke(COR.linha)
    doc.fillColor(COR.suave).font('Helvetica').fontSize(8)
      .text('Local da instalação: imagem aérea de referência (Google Maps).', M, y + h + 4, { width: W })
    doc.x = M
    doc.moveDown(0.3)
  }

  /** Barra horizontal de geração com linhas de referência. */
  function barraGeracao(barra) {
    const maxRef = Math.max(barra.geracao_kwh, ...barra.referencias.map((r) => r.kwh))
    const passo = 10 ** Math.floor(Math.log10(maxRef || 1))
    const escala = Math.ceil((maxRef * 1.08) / passo) * passo
    garantir(62)
    const y = doc.y + 4
    const hb = 18
    doc.fillColor(COR.navy).font('Helvetica-Bold').fontSize(9.5)
      .text(`${n0(barra.geracao_kwh)} kWh/mês`, M, y - 2, { width: W, align: 'right' })
    const yb = y + 14
    doc.rect(M, yb, W, hb).fill(COR.zebra)
    doc.rect(M, yb, W * (barra.geracao_kwh / escala), hb).fill(COR.azul)
    for (const [k, r] of barra.referencias.entries()) {
      const x = M + W * (r.kwh / escala)
      doc.moveTo(x, yb - 3).lineTo(x, yb + hb + 3).lineWidth(1).stroke(r.rotulo === 'Média' ? COR.navy : COR.vermelho)
      doc.fillColor(COR.suave).font('Helvetica').fontSize(6.8)
        .text(`${r.rotulo} ${n0(r.kwh)}`, x - 40, yb + hb + 4 + (k % 2) * 9, { width: 80, align: 'center', lineBreak: false })
    }
    doc.fillColor(COR.suave).fontSize(7).text('0', M, yb + hb + 24, { lineBreak: false })
      .text(n0(escala), M + W - 60, yb + hb + 24, { width: 60, align: 'right', lineBreak: false })
    doc.y = yb + hb + 38; doc.x = M
  }

  /** Histórico de 12 meses: média tracejada, dois últimos em destaque. */
  function graficoHistorico(hist) {
    if (!hist || hist.length === 0) return
    const H = 150
    garantir(H + 56)
    const media = hist.reduce((a, h) => a + h.kwh, 0) / hist.length
    doc.fillColor(COR.navy).font('Helvetica-Bold').fontSize(8)
      .text(`Consumo faturado · ${hist[0].mes} a ${hist.at(-1).mes} · linha tracejada: média de ${n0(media)} kWh/mês`, M, doc.y, { width: W })
    const y0 = doc.y + 12
    const max = Math.max(...hist.map((h) => h.kwh), media)
    const passo = 10 ** Math.floor(Math.log10(max || 1))
    const escala = Math.ceil((max * 1.12) / passo) * passo
    const gx = M + 34; const gw = W - 34; const base = y0 + H
    doc.font('Helvetica').fontSize(7).fillColor(COR.suave)
    for (let k = 0; k <= 4; k++) {
      const v = (escala / 4) * k; const yy = base - (H * v) / escala
      doc.moveTo(gx, yy).lineTo(gx + gw, yy).lineWidth(0.3).stroke(COR.linha)
      doc.fillColor(COR.suave).text(n0(v), M - 6, yy - 4, { width: 36, align: 'right', lineBreak: false })
    }
    const slot = gw / hist.length; const bw = slot * 0.56
    hist.forEach((h, i) => {
      const bh = (H * h.kwh) / escala
      const x = gx + i * slot + (slot - bw) / 2
      const cor = i === hist.length - 1 ? COR.vermelho : i === hist.length - 2 ? COR.laranja : COR.cinzaBarra
      doc.rect(x, base - bh, bw, bh).fill(cor)
      doc.fillColor(COR.texto).font('Helvetica-Bold').fontSize(6.8)
        .text(n0(h.kwh), x - 8, base - bh - 10, { width: bw + 16, align: 'center', lineBreak: false })
      doc.fillColor(COR.suave).font('Helvetica').fontSize(6.8)
        .text(h.mes, x - 8, base + 4, { width: bw + 16, align: 'center', lineBreak: false })
    })
    const ym = base - (H * media) / escala
    doc.moveTo(gx, ym).lineTo(gx + gw, ym).dash(4, { space: 3 }).lineWidth(1).stroke(COR.navy).undash()
    doc.y = base + 20; doc.x = M
  }

  /** Diagrama simplificado: blocos MPPT/ramal em grade. */
  function diagrama(a) {
    const faixa = (t, bg, cor = '#ffffff', tam = 9) => {
      doc.font('Helvetica-Bold').fontSize(tam)
      const h = doc.heightOfString(t, { width: W - 16 }) + 12
      garantir(h + 2)
      const y = doc.y
      doc.rect(M, y, W, h).fill(bg)
      doc.fillColor(cor).text(t, M + 8, y + 6, { width: W - 16, align: 'center' })
      doc.y = y + h + 3; doc.x = M
    }
    const inv = a.inversores.map((i) => `${i.quantidade ?? 1} × ${[i.marca, i.modelo].filter(Boolean).join(' ')}${i.potencia_kw ? ` · ${n2(i.potencia_kw)} kW CA` : ''}`).join(' + ')
    faixa(`CAMPO FV · ${a.total_modulos} MÓDULOS${a.potencia_cc_kwp !== null ? ` · ${n2(a.potencia_cc_kwp)} kWp CC` : ''}`, COR.navy)
    faixa(inv, COR.zebra, COR.navy, 8)
    if (a.topologia !== 'micro' && a.por_inversor > 1) {
      p(`Distribuição de cada inversor (repetida nos ${a.por_inversor} inversores):`, { cor: COR.suave, tam: 8.5 })
    }
    const porLinha = Math.min(4, a.blocos.length)
    const gap = 8
    const bw = (W - gap * (porLinha - 1)) / porLinha
    for (let i = 0; i < a.blocos.length; i += porLinha) {
      const linha = a.blocos.slice(i, i + porLinha)
      const corpo = (b) => (a.topologia === 'micro'
        ? [`${b.micros} micro${b.micros > 1 ? 's' : ''}${b.modelo ? ` · ${b.modelo}` : ''}`, b.fase ? `Fase ${b.fase}` : null].filter(Boolean)
        : b.strings.map((s, k) => `S${k + 1}: ${s} módulos`))
      const altura = Math.max(...linha.map((b) => corpo(b).length)) * 11 + 46
      garantir(altura + gap)
      const y = doc.y
      linha.forEach((b, k) => {
        const x = M + k * (bw + gap)
        doc.rect(x, y, bw, altura).fill(COR.zebra)
        doc.rect(x, y, bw, altura).lineWidth(0.5).stroke(COR.linha)
        doc.fillColor(COR.navy).font('Helvetica-Bold').fontSize(9).text(b.rotulo, x + 4, y + 7, { width: bw - 8, align: 'center' })
        doc.fillColor(COR.texto).font('Helvetica').fontSize(8.3)
        corpo(b).forEach((t, j) => doc.text(t, x + 4, y + 22 + j * 11, { width: bw - 8, align: 'center', lineBreak: false }))
        doc.fillColor(COR.navy).font('Helvetica-Bold').fontSize(8.8)
          .text(`${b.modulos} módulos`, x + 4, y + altura - 16, { width: bw - 8, align: 'center' })
      })
      doc.y = y + altura + gap; doc.x = M
    }
  }

  // ── 1 · Capa ──────────────────────────────────────────────────────────────
  if (logo) { try { doc.image(logo, M, 60, { width: 260 }) } catch { /* segue */ } }
  doc.y = 250
  doc.fillColor(COR.navy).font('Helvetica-Bold').fontSize(26).text('PROPOSTA TÉCNICO-COMERCIAL', M, doc.y, { width: W })
  doc.moveDown(0.3).fillColor(COR.suave).font('Helvetica').fontSize(12).text('Sistema de geração de energia solar fotovoltaica')
  doc.moveDown(1.5)
  tabela(['CLIENTE', 'UNIDADE', 'DATA'], [[d.capa.cliente ?? '—', d.capa.unidade ?? '—', d.capa.data]], [1 / 3, 1 / 3, 1 / 3],
    { alinhar: ['center', 'center', 'center'] })
  doc.moveDown(0.8)
  p(d.capa.resumo)
  doc.moveDown(0.8)
  doc.moveTo(M, doc.y).lineTo(M + W, doc.y).lineWidth(2).stroke(COR.teal)
  doc.moveDown(1)
  doc.fillColor(COR.teal).font('Helvetica-Bold').fontSize(13)
    .text(`${d.emissor.nome.toUpperCase()} · Engenharia, integração e energia`, M, doc.y, { width: W })
  doc.moveDown(0.3)
  for (const l of [
    [d.emissor.razao_social, d.emissor.cnpj ? `CNPJ ${d.emissor.cnpj}` : null].filter(Boolean).join(' · '),
    d.emissor.endereco,
    d.emissor.telefone ? `Telefone: ${d.emissor.telefone}` : null,
    d.emissor.email ? `E-mail: ${d.emissor.email}` : null,
  ].filter(Boolean)) p(l, { tam: 10 })
  if (d.capa.entrega) { doc.moveDown(0.8); p(`Entrega dos kits e local de instalação: ${d.capa.entrega}.`) }

  // ── 2 · Diagnóstico ───────────────────────────────────────────────────────
  const dg = d.diagnostico
  let secao = 1
  if (dg) {
    novaPagina()
    h1(`${secao}. Diagnóstico da unidade consumidora`, dg.distribuidora ? `Dados extraídos da fatura ${dg.distribuidora}.` : 'Dados extraídos da fatura de energia.')
    const t = dg.tarifas
    const consumoTxt = t?.tipo === 'postos'
      ? `${t.linhas.map((l) => `${n0(l.consumo_kwh)} kWh ${l.posto}`).join(' + ')}${t.consumo_total_kwh !== null ? ` = ${n0(t.consumo_total_kwh)} kWh` : ''}`
      : (dg.consumo_kwh !== null ? `${n0(dg.consumo_kwh)} kWh` : null)
    tabelaKV([
      ['Titular', dg.titular], ['Unidade', dg.unidade], ['Classe / fornecimento', dg.classe],
      ['Total da fatura', dg.total_r !== null ? brl(dg.total_r) : null],
      [dg.historico.length > 0 ? 'Consumo do período' : 'Consumo médio declarado', consumoTxt ? `${consumoTxt}${dg.historico.length > 0 ? '' : '/mês'}` : null],
    ].filter(([, v]) => v !== null && v !== undefined && v !== ''))   // linha sem dado não vai ao cliente
    if (fotoLocal) fotoAerea(fotoLocal)
    if (dg.historico.length > 0) {
      h2('Histórico anual de consumo faturado')
      graficoHistorico(dg.historico)
      const media = dg.historico.reduce((a, h) => a + h.kwh, 0) / dg.historico.length
      const ult = dg.historico.slice(-2)
      const pct = (k) => `${k >= media ? '+' : ''}${n2(((k - media) / media) * 100).replace(/,00$/, '')}%`
      p(`Média de ${dg.historico.length} meses: ${n0(media)} kWh/mês. ${ult.map((u) => `${u.mes}: ${n0(u.kwh)} kWh (${pct(u.kwh)})`).join('; ')}. `
        + 'O dimensionamento-base considera a média; os meses recentes são referência de alerta de maior demanda.')
    }
    if (t) {
      h2('Custo unitário de energia (com tributos)')
      if (t.tipo === 'postos') {
        tabela(['PERÍODO', 'CONSUMO', 'TUSD/kWh', 'TE/kWh', 'TOTAL/kWh'],
          t.linhas.map((l) => [l.posto, `${n0(l.consumo_kwh)} kWh`, tarifa(l.tusd), tarifa(l.te), tarifa(l.total)]),
          [0.28, 0.18, 0.18, 0.18, 0.18])
        p('Cada horário tem tarifa própria; o retorno do investimento considera o consumo de cada posto.', { cor: COR.suave, tam: 8.5 })
      } else {
        tabela(['TARIFA', 'TOTAL/kWh (TUSD + TE)'], [['Tarifa convencional', tarifa(t.valor_kwh)]], [0.5, 0.5])
      }
    }
    secao++
  }

  // ── 3 · Opções ────────────────────────────────────────────────────────────
  for (const o of d.opcoes) {
    novaPagina()
    h1(o.titulo, o.rotulo)
    tabelaKV([
      ['Módulos FV', o.kit.modulos], ['Potência CC', o.kit.potencia_cc], ['Inversores', o.kit.inversores],
      ...(o.kit.otimizadores ? [['Otimizadores', o.kit.otimizadores]] : []),
      ['Geração estimada', o.kit.geracao_kwh !== null ? `${n0(o.kit.geracao_kwh)} kWh/mês · geração prevista da nova usina` : null],
    ])
    p(o.comentario)
    const a = o.arranjo
    if (a.nivel === 'detalhado' && a.blocos) {
      h2(`Diagrama elétrico simplificado · arranjo preliminar por ${a.topologia === 'micro' ? 'microinversor' : 'MPPT'}`)
      diagrama(a)
    } else {
      h2('Arranjo preliminar')
    }
    const titulos = { ok: 'Dentro dos limites do fabricante', alerta: 'Arranjo a confirmar', falha: 'Fora dos limites — revisar', nao_avaliada: 'Validação elétrica pendente' }
    caixa(a.validacao.status === 'nao_avaliada' ? 'alerta' : a.validacao.status, titulos[a.validacao.status], `${a.resumo} ${a.validacao.texto}`)
    if (o.investimento) {
      h2(`Investimento · ${o.rotulo ?? o.titulo}`)
      const i = o.investimento
      if (i.estrutura_r !== null) {
        tabela(['KIT / EQUIPAMENTOS (À VISTA)', 'ESTRUTURA', 'INTEGRAÇÃO FORTE SOLAR', 'TOTAL INSTALADO'],
          [[brl(i.kit_r), brl(i.estrutura_r), brl(i.forte_r), brl(i.total_r)]], [0.25, 0.25, 0.25, 0.25],
          { alinhar: ['center', 'center', 'center', 'center'] })
      } else {
        tabela(['KIT / EQUIPAMENTOS (À VISTA)', 'INTEGRAÇÃO FORTE SOLAR', 'TOTAL INSTALADO'],
          [[brl(i.kit_r), brl(i.forte_r), brl(i.total_r)]], [1 / 3, 1 / 3, 1 / 3],
          { alinhar: ['center', 'center', 'center'] })
      }
    }
    if (o.barra) {
      h2('Geração mensal estimada frente à necessidade')
      barraGeracao(o.barra)
    }
  }
  secao++

  // ── 4 · Comparativo ───────────────────────────────────────────────────────
  const c = d.comparativo
  if (c) {
    novaPagina()
    const refs = c.referencias
    h1(`${secao}. Comparativo das alternativas`,
      `Geração estimada da nova usina por alternativa. Referências de consumo: média ${n0(c.media_kwh)}${refs.length ? `, ${refs.map((r) => `${r.rotulo} ${n0(r.kwh)}`).join(' e ')}` : ''} kWh/mês.`)
    const maxV = Math.max(...c.linhas.map((l) => l.geracao_kwh ?? 0), c.media_kwh ?? 0, ...refs.map((r) => r.kwh))
    if (maxV > 0) {
      const passo = 10 ** Math.floor(Math.log10(maxV)); const escala = Math.ceil((maxV * 1.1) / passo) * passo
      const lx = M + 150; const lw = W - 150 - 50
      const y0 = doc.y
      c.linhas.forEach((l, k) => {
        const y = y0 + k * 30
        doc.fillColor(COR.navy).font('Helvetica-Bold').fontSize(9).text(`${l.numero} · ${l.rotulo}`, M, y + 5, { width: 145, lineBreak: false, ellipsis: true })
        if (l.geracao_kwh !== null) {
          doc.rect(lx, y, lw * (l.geracao_kwh / escala), 18).fill(COR.azul)
          doc.fillColor(COR.navy).font('Helvetica-Bold').fontSize(8.5).text(n0(l.geracao_kwh), lx + lw * (l.geracao_kwh / escala) + 4, y + 5, { lineBreak: false })
        }
      })
      const yf = y0 + c.linhas.length * 30
      const marcas = [{ rotulo: 'Média', kwh: c.media_kwh, cor: COR.navy }, ...refs.map((r) => ({ ...r, cor: COR.vermelho }))].filter((r) => r.kwh)
      for (const [k, r] of marcas.entries()) {
        const x = lx + lw * (r.kwh / escala)
        doc.moveTo(x, y0 - 4).lineTo(x, yf - 8).lineWidth(0.8).stroke(r.cor)
        doc.fillColor(COR.suave).font('Helvetica').fontSize(6.8).text(`${r.rotulo} ${n0(r.kwh)}`, x - 40, yf - 4 + (k % 2) * 9, { width: 80, align: 'center', lineBreak: false })
      }
      doc.y = yf + 24; doc.x = M
    }
    h2('Energia gerada e déficit até os picos (kWh/mês)')
    tabela(['ALTERNATIVA', 'GERAÇÃO NOVA', 'COBERTURA DA MÉDIA', ...refs.map((r) => `FALTA ${String(r.rotulo).toUpperCase()}`)],
      c.linhas.map((l) => [`${l.numero} · ${l.rotulo}`, n0(l.geracao_kwh), l.cobertura_pct !== null ? `${Math.round(l.cobertura_pct)}%` : '—', ...l.faltas.map(n0)]),
      [0.34, 0.22, 0.22, ...refs.map(() => 0.22 / Math.max(refs.length, 1))].map((x, _, arr) => x / arr.reduce((s, v) => s + v, 0)))
    h2('Comparativo financeiro das propostas')
    const cab = c.com_estrutura ? ['ALTERNATIVA', 'KIT À VISTA', 'ESTRUTURA', 'INTEGRAÇÃO', 'TOTAL'] : ['ALTERNATIVA', 'KIT À VISTA', 'INTEGRAÇÃO', 'TOTAL']
    tabela(cab, c.linhas.map((l) => {
      const i = l.investimento
      const base = [`${l.numero} · ${l.rotulo}`, brl(i?.kit_r)]
      if (c.com_estrutura) base.push(i?.estrutura_r != null ? brl(i.estrutura_r) : '—')
      return [...base, brl(i?.forte_r), brl(i?.total_r)]
    }), c.com_estrutura ? [0.28, 0.18, 0.18, 0.18, 0.18] : [0.34, 0.22, 0.22, 0.22])
    p('Os diagramas são preliminares e não substituem o projeto executivo.', { cor: COR.suave, tam: 8.5 })
    secao++
  }

  /**
   * Seções de texto ocupando a página: escolhe o MAIOR corpo (12 → 9,5 pt)
   * cujo conjunto cabe no espaço livre, descontada a `reserva` (ex.: aceite).
   * Texto longo editado em Configurações cai para 9,5 pt e segue para a
   * página seguinte normalmente.
   */
  function blocoDeTextos(secoes, reserva = 0) {
    const medir = (t) => secoes.reduce((acc, s) => {
      doc.font('Helvetica-Bold').fontSize(t + 2.5)
      const ht = doc.heightOfString(s.titulo, { width: W })
      doc.font('Helvetica').fontSize(t)
      const hc = doc.heightOfString(s.texto, { width: W, lineGap: t * 0.4 })
      return acc + ht + t * 0.6 + hc + t * 1.6
    }, 0)
    const livre = limite() - doc.y - reserva
    let t = 9.5
    for (let c = 12; c >= 9.5; c -= 0.25) { if (medir(c) <= livre) { t = c; break } }
    for (const s of secoes) {
      garantir(t * 5)
      doc.fillColor(COR.teal).font('Helvetica-Bold').fontSize(t + 2.5).text(s.titulo, M, doc.y, { width: W })
      doc.y += t * 0.6
      doc.fillColor(COR.texto).font('Helvetica').fontSize(t).text(s.texto, M, doc.y, { width: W, lineGap: t * 0.4 })
      doc.y += t * 1.6
    }
  }

  // ── 5 · Condições comerciais ──────────────────────────────────────────────
  novaPagina()
  h1(`${secao}. Condições comerciais, escopo e garantias`)
  blocoDeTextos(d.textos.filter((t) => t.grupo === 'condicoes'))
  secao++

  // ── 6 · Monitoramento + aceite ────────────────────────────────────────────
  novaPagina()
  h1(`${secao}. Monitoramento, conectividade e manutenção`)
  blocoDeTextos(d.textos.filter((t) => t.grupo === 'monitoramento'), 210)
  garantir(170)
  h2('ACEITE DA PROPOSTA')
  p(`Cliente: ${d.aceite.cliente ?? '_______________________________'}`, { tam: 11 })
  doc.moveDown(2)
  p('Assinatura: ______________________________________________________', { tam: 11 })
  doc.moveDown(1)
  p('Data: _____ / _____ / _______', { tam: 11 })
  if (d.aceite.alternativas.length > 1) {
    doc.moveDown(1.2)
    p(`Alternativa escolhida:   ${d.aceite.alternativas.map((a) => `(   ) ${a}`).join('     ')}`, { tam: 11 })
  }

  // ── Rodapé em todas as páginas ────────────────────────────────────────────
  const faixa = doc.bufferedPageRange()
  const rod = [d.emissor.razao_social ?? d.emissor.nome, d.emissor.cnpj ? `CNPJ ${d.emissor.cnpj}` : null].filter(Boolean).join(' · ')
  for (let i = 0; i < faixa.count; i++) {
    doc.switchToPage(faixa.start + i)
    const mb = doc.page.margins.bottom
    doc.page.margins.bottom = 0
    const y = doc.page.height - 40
    doc.moveTo(M, y - 6).lineTo(M + W, y - 6).lineWidth(0.5).stroke(COR.linha)
    doc.fillColor(COR.suave).font('Helvetica').fontSize(7)
      .text(rod, M, y, { width: W - 60, lineBreak: false })
      .text(`Página ${i + 1}`, M + W - 60, y, { width: 60, align: 'right', lineBreak: false })
    doc.page.margins.bottom = mb
  }
  return doc
}

/** Documento → Buffer. */
export function pdfParaBuffer(doc) {
  return new Promise((resolve, reject) => {
    const partes = []
    doc.on('data', (b) => partes.push(b))
    doc.on('end', () => resolve(Buffer.concat(partes)))
    doc.on('error', reject)
    doc.end()
  })
}

export async function gerarPropostaGrupoPdf(documento, extras = {}) {
  return pdfParaBuffer(renderizarPropostaGrupo(documento, extras))
}

export default gerarPropostaGrupoPdf
