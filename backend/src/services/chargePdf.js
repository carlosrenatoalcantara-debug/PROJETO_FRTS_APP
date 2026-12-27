/**
 * chargePdf.js — Forte Charge: relatório do CLIENTE (condomínio) e INTERNO.
 * Só desenha o registro recebido. O do cliente nunca mostra receita, taxas,
 * comissão, imposto ou resultado.
 */
import PDFDocument from 'pdfkit'
import { existsSync, readFileSync } from 'fs'
import { fileURLToPath } from 'url'
import path from 'path'
import { arred } from '../dominio/charge/util.js'

const LOGO_PADRAO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../assets/proposta/logo-forte-solar.png')
const COR = { verde: '#3f8272', escuro: '#1f3d39', texto: '#1f2937', suave: '#5b6878', linha: '#b9cbc6', fundo: '#eef6f3', total: '#fdf8e4', alerta: '#92400e' }
const M = 40
const limpar = (s) => String(s ?? '').replace(/[‐‑‒]/g, '-').replace(/[“”]/g, '"').replace(/[‘’]/g, "'")
const casas = (v, n) => Number(v).toLocaleString('pt-BR', { minimumFractionDigits: n, maximumFractionDigits: n })
const brl = (v) => (v === null || v === undefined ? '-' : `${v < 0 ? '- ' : ''}R$ ${casas(Math.abs(v), 2)}`)
const kwh = (v, n = 2) => (v === null || v === undefined ? '-' : casas(v, n))
const pct = (v) => `${Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`
const dataHora = (d) => (d ? new Date(d).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', '') : 'não informado')
const dia = (iso) => (iso ? String(iso).split('-').reverse().join('/') : '-')
const NOMES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
const mesPorExtenso = (mes) => `${NOMES[Number(mes.slice(5)) - 1]} de ${mes.slice(0, 4)}`
const telefone = (v) => { const m = String(v ?? '').match(/^\+?55(\d{2})(\d{4,5})(\d{4})$/); return m ? `(${m[1]}) ${m[2]}-${m[3]}` : (v || 'não informado') }

/** " - multas ... R$ x + créditos ... R$ y": cada parcela que muda a base do kWh. */
const parcelas = (k) => [
  [k.encargos ?? k.excluido, 'multas, juros e parcelamentos'], [k.outros ?? 0, 'outros itens fora do cálculo'],
  [-(k.creditos_pagos ?? 0), 'pago à parte pelos créditos de energia solar'],
].filter(([v]) => v).map(([v, r]) => ` ${v > 0 ? '-' : '+'} ${r} ${brl(Math.abs(v))}`).join('')

function lerLogo(logo) {
  const m = typeof logo === 'string' && logo.match(/^data:image\/(png|jpe?g);base64,(.+)$/i)
  if (m) return Buffer.from(m[2], 'base64')
  return existsSync(LOGO_PADRAO) ? readFileSync(LOGO_PADRAO) : null
}

export function renderizarRelatorioCharge(d, { tipo = 'cliente', emissor = {} } = {}) {
  return new Promise((resolve, reject) => {
    const interno = tipo === 'interno'
    const doc = new PDFDocument({ size: 'A4', layout: interno ? 'landscape' : 'portrait', bufferPages: true,
      margins: { top: M, bottom: 50, left: M, right: M },
      info: { Title: `Forte Charge - ${limpar(d.local.nome)} - ${d.mes}`, CreationDate: new Date(d.emitido_em) } })
    const partes = []
    doc.on('data', (c) => partes.push(c)); doc.on('end', () => resolve(Buffer.concat(partes))); doc.on('error', reject)
    try { desenhar(doc, d, interno, emissor); doc.end() } catch (e) { reject(e) }
  })
}

function desenhar(doc, d, interno, emissor) {
  const W = doc.page.width - 2 * M
  const limite = () => doc.page.height - 60
  const c = d.calculo; const t = c.totais
  const carregadores = c.carregadores ?? []   // fechamento antigo não tem a lista
  const varios = carregadores.length > 1

  const logo = lerLogo(emissor.logo)
  if (logo) { try { doc.image(logo, M, M - 8, { fit: [110, 36] }) } catch { /* logo inválida: segue sem */ } }
  doc.font('Helvetica-Bold').fontSize(9).fillColor(COR.texto).text(limpar(emissor.nome), M + 125, M, { width: W - 255 })
  doc.font('Helvetica').fontSize(8).fillColor(COR.verde).text('Organização responsável', M + 125, doc.y + 1)
  doc.fillColor(COR.suave).text(interno ? 'USO INTERNO' : 'Horário de Fortaleza (UTC-3)', M + W - 130, M, { width: 130, align: 'right' })
  doc.text(d.revisao ? `Revisão ${d.revisao} · ${dataHora(d.emitido_em)}` : `Emitido em ${dataHora(d.emitido_em)}`, M + W - 160, M + 12, { width: 160, align: 'right' })
  doc.moveTo(M, M + 34).lineTo(M + W, M + 34).strokeColor(COR.verde).lineWidth(1).stroke()

  doc.font('Helvetica-Bold').fontSize(15).fillColor(COR.escuro)
    .text(interno ? 'Resultado das recargas' : 'Histórico de cargas', M, M + 44)
  doc.font('Helvetica').fontSize(10).fillColor(COR.texto).text(limpar(`${d.local.nome} · ${mesPorExtenso(d.mes)}${d.periodo ? ` · recargas iniciadas de ${dia(d.periodo.de)} a ${dia(d.periodo.ate)}` : ''}`), M, doc.y + 2, { width: W })
  doc.fontSize(8.5).fillColor(COR.suave).text(limpar([d.local.endereco, `UC ${d.local.uc}`, varios ? carregadores.map((k) => k.nome).join(', ') : `Estação ${carregadores[0]?.estacao ?? d.local.estacao}`].filter(Boolean).join(' · ')), M, doc.y + 3, { width: W })
  if (d.previa) {
    doc.moveDown(0.5).font('Helvetica-Bold').fontSize(9).fillColor(COR.alerta)
      .text(d.fatura ? 'PRÉVIA. O mês ainda não foi fechado.' : 'PRÉVIA SEM A CONTA DE LUZ. Não usar para pagamento.', M, doc.y, { width: W })
  }
  doc.moveDown(0.8)

  /** Tabela com cabeçalho repetido a cada página. */
  function tabela(colunas, linhas, total) {
    const largura = colunas.reduce((s, k) => s + k.w, 0)
    const cols = colunas.map((k) => ({ ...k, w: k.w / largura * W }))
    const linha = (valores, { negrito = false, fundo = null, cor = COR.texto } = {}) => {
      doc.font(negrito ? 'Helvetica-Bold' : 'Helvetica').fontSize(8)
      const h = Math.max(...valores.map((v, i) => doc.heightOfString(limpar(v), { width: cols[i].w - 10 }))) + 8
      if (doc.y + h > limite()) { doc.addPage(); doc.y = M; if (!negrito) cabecalho() }
      const y = doc.y; let x = M
      doc.font(negrito ? 'Helvetica-Bold' : 'Helvetica').fontSize(8)
      if (fundo) doc.rect(M, y, W, h).fill(fundo)
      valores.forEach((v, i) => { doc.fillColor(cor).text(limpar(v), x + 5, y + 4, { width: cols[i].w - 10, align: cols[i].dir ? 'right' : 'left' }); x += cols[i].w })
      doc.moveTo(M, y + h).lineTo(M + W, y + h).strokeColor(COR.linha).lineWidth(0.4).stroke()
      doc.y = y + h
    }
    const cabecalho = () => linha(cols.map((k) => k.t), { negrito: true, fundo: COR.verde, cor: '#ffffff' })
    cabecalho()
    linhas.forEach((l, i) => linha(l, { fundo: i % 2 ? COR.fundo : null }))
    if (total) linha(total, { negrito: true, fundo: COR.total })
  }

  const recargas = d.recargas.filter((r) => r.kwh > 0)
  const vazias = d.recargas.length - recargas.length

  const plural = (n) => `${n} ${n === 1 ? 'recarga' : 'recargas'}`
  const secao = (s) => { if (doc.y > limite() - 60) { doc.addPage(); doc.y = M } doc.moveDown(0.8).font('Helvetica-Bold').fontSize(11).fillColor(COR.escuro).text(limpar(s), M, doc.y, { width: W }).moveDown(0.3) }

  if (!interno) {
    const historico = (lista, total) => tabela(
      [{ t: 'Cliente', w: 150 }, { t: 'Contato', w: 85 }, { t: 'Início', w: 85 }, { t: 'Fim', w: 85 }, { t: 'kWh', w: 50, dir: true }],
      lista.map((r) => [r.cliente_nome, telefone(r.contato), dataHora(r.inicio), dataHora(r.fim), kwh(r.kwh)]), total)
    if (!varios) historico(recargas, [`Total do mês: ${plural(recargas.length)}`, '', '', '', kwh(t.kwh, 3)])
    else {
      const doCarregador = (k) => recargas.filter((r) => r.carregador === k.nome)
      for (const k of carregadores) {
        const lista = doCarregador(k)
        secao(k.nome)
        if (lista.length) historico(lista, [`Total: ${plural(lista.length)}`, '', '', '', kwh(k.kwh, 3)])
        else doc.font('Helvetica').fontSize(9).fillColor(COR.texto).text('Sem recargas neste mês.', M, doc.y, { width: W })
      }
      secao('Resumo por carregador')
      tabela([{ t: 'Carregador', w: 200 }, { t: 'Recargas', w: 70, dir: true }, { t: 'kWh', w: 80, dir: true }, { t: 'Restituição', w: 90, dir: true }],
        carregadores.map((k) => [k.nome, String(doCarregador(k).length), kwh(k.kwh, 3), brl(k.restituicao)]), ['Total do mês', String(recargas.length), kwh(t.kwh, 3), brl(c.restituicao)])
      if (c.tarifa && carregadores.some((k) => arred(k.kwh * c.tarifa.valor_kwh) !== k.restituicao)) doc.fontSize(7.5).fillColor(COR.suave).font('Helvetica').text('A diferença de centavos do arredondamento fica no carregador de maior consumo.', M, doc.y + 3, { width: W })
    }
    memoria()
    doc.moveDown(0.8).font('Helvetica').fontSize(7.5).fillColor(COR.suave)
      .text('Contém dados pessoais dos usuários. Use somente para conferir as recargas deste condomínio.', M, doc.y, { width: W })
  } else {
    const n = c.tarifa?.valor_kwh ?? null
    tabela([{ t: 'Conta do mês', w: 420 }, { t: 'Valor', w: 120, dir: true }], [
      [`Recargas pagas pelos motoristas (${t.recargas} recargas, ${kwh(t.kwh, 3)} kWh)`, brl(t.bruto)],
      ...(t.cupons ? [['Cupons e ajustes', brl(-t.cupons)]] : []),
      ['Taxa do Clube Charger', brl(-t.taxa)],
      ['Comissão do gestor', brl(-t.gestao)],
      ['Repasse recebido', brl(t.repasse)],
      [`Energia a restituir ao condomínio (${kwh(t.kwh, 3)} kWh × ${n ? `R$ ${casas(n, 6)}` : 'conta pendente'})`, brl(c.restituicao === null ? null : -c.restituicao)],
      [`Simples Nacional (${c.aliquota_pct === null ? 'sem alíquota' : pct(c.aliquota_pct)} sobre o repasse)`, brl(c.simples === null ? null : -c.simples)],
    ], ['Resultado', brl(c.resultado)])

    if (varios) {
      secao('Por carregador')
      tabela([{ t: 'Carregador', w: 180 }, { t: 'Recargas', w: 55, dir: true }, { t: 'kWh', w: 65, dir: true }, { t: 'Valor', w: 75, dir: true }, { t: 'Taxa', w: 70, dir: true }, { t: 'Gestor', w: 70, dir: true }, { t: 'Repasse', w: 75, dir: true }, { t: 'Energia', w: 75, dir: true }],
        carregadores.map((k) => [k.nome, String(k.recargas), kwh(k.kwh, 3), ...[k.bruto, k.taxa, k.gestao, k.repasse, k.restituicao].map(brl)]),
        ['Total', String(t.recargas), kwh(t.kwh, 3), ...[t.bruto, t.taxa, t.gestao, t.repasse, c.restituicao].map(brl)])
    }

    secao('Detalhe por recarga')
    const rateio = (r) => { const e = n === null ? null : arred(r.kwh * n); const s = c.aliquota_pct === null ? null : arred(r.repasse * c.aliquota_pct / 100); return [e, s, e === null || s === null ? null : arred(r.repasse - e - s)] }
    tabela([{ t: 'Nº', w: 45 }, { t: 'Início', w: 82 }, { t: 'Cliente', w: 130 }, ...(varios ? [{ t: 'Carregador', w: 70 }] : []), { t: 'kWh', w: 42, dir: true }, { t: 'Recarga', w: 58, dir: true }, { t: 'Taxa', w: 50, dir: true },
      { t: 'Gestor', w: 50, dir: true }, { t: 'Repasse', w: 58, dir: true }, { t: 'Energia', w: 58, dir: true }, { t: 'Simples', w: 50, dir: true }, { t: 'Resultado', w: 58, dir: true }],
    d.recargas.map((r) => { const [e, s, res] = rateio(r); return [r.sessao_id, dataHora(r.inicio), r.cliente_nome, ...(varios ? [r.carregador] : []), kwh(r.kwh), ...[r.bruto, r.taxa, r.gestao, r.repasse, e, s, res].map(brl)] }),
    ['Total', '', '', ...(varios ? [''] : []), kwh(t.kwh, 3), ...[t.bruto, t.taxa, t.gestao, t.repasse, c.restituicao, c.simples, c.resultado].map(brl)])
    doc.moveDown(0.3).font('Helvetica').fontSize(7.5).fillColor(COR.suave)
      .text(`Totais: ${t.origem}. As linhas são arredondadas, por isso a soma delas pode diferir em centavos do total.`, M, doc.y, { width: W })

    if (d.fatura) {
      secao(`Conta de luz ${d.fatura.referencia.split('-').reverse().join('/')} · ${d.fatura.distribuidora}`)
      tabela([{ t: 'Item', w: 300 }, { t: 'Valor', w: 90, dir: true }, { t: 'No cálculo do kWh', w: 110 }],
        d.fatura.itens.map((i) => [i.descricao, brl(i.valor), i.fora_do_calculo ? 'Não entra' : 'Entra']), ['Total da conta', brl(d.fatura.total), ''])
    }
    memoria()
    if (d.pendencias?.length) {
      secao('Avisos no fechamento')
      doc.font('Helvetica').fontSize(8.5).fillColor(COR.texto)
      for (const p of d.pendencias) doc.text(limpar(`- ${p.texto}`), M, doc.y, { width: W })
      if (d.aceite) doc.moveDown(0.3).text(limpar(`Justificativa: ${d.aceite}`), M, doc.y, { width: W })
    }
  }
  if (vazias && interno) doc.moveDown(0.3).font('Helvetica').fontSize(8).fillColor(COR.suave).text(`${vazias} sessão(ões) sem energia não aparecem no relatório do condomínio.`, M)

  function memoria() {
    if (doc.y > limite() - 150) { doc.addPage(); doc.y = M }
    const f = d.fatura; const k = c.tarifa
    doc.moveDown(1).font('Helvetica-Bold').fontSize(11).fillColor(COR.escuro).text('Memória de cálculo', M).moveDown(0.3)
    doc.font('Helvetica').fontSize(9).fillColor(COR.texto)
    if (!k) { doc.text('A conta de luz ainda não foi confirmada, por isso não há valor a restituir.', M, doc.y, { width: W }); return }
    const linhas = [
      `Conta de luz (última disponível): ${f.distribuidora}, UC ${f.uc}, referência ${f.referencia.split('-').reverse().join('/')}${f.leitura_anterior ? `, leitura de ${dia(f.leitura_anterior)} a ${dia(f.leitura_atual)}` : ''}.`,
      k.base !== k.total ? `Total da conta ${brl(k.total)}${parcelas(k)} = ${brl(k.base)}.` : `Total da conta: ${brl(k.total)}.`,
      `Valor do kWh: ${brl(k.base)} ÷ ${k.kwh_faturado.toLocaleString('pt-BR')} kWh = R$ ${casas(k.valor_kwh, 6)}.`,
      `Restituição: ${kwh(t.kwh, 3)} kWh × R$ ${casas(k.valor_kwh, 6)} = ${brl(c.restituicao)}.`,
    ]
    for (const l of linhas) doc.text(limpar(l), M, doc.y + 2, { width: W })
    if (interno) return
    if (Math.abs(t.kwh - t.kwh_linhas) > 0.0005) doc.fontSize(7.5).fillColor(COR.suave).text(`O total de ${kwh(t.kwh, 3)} kWh é o informado pela plataforma; as linhas acima são arredondadas em duas casas.`, M, doc.y + 3, { width: W })
    const y = doc.y + 8
    doc.roundedRect(M, y, W, 36, 3).fill(COR.verde)
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(10).text('Valor a restituir ao condomínio', M + 12, y + 13, { width: W - 150, lineBreak: false })
    doc.fontSize(15).text(brl(c.restituicao), M + W - 152, y + 10, { width: 140, align: 'right', lineBreak: false })
    doc.x = M; doc.y = y + 40
  }

  const paginas = doc.bufferedPageRange()
  for (let i = 0; i < paginas.count; i++) {
    doc.switchToPage(i)
    const guardada = doc.page.margins.bottom; doc.page.margins.bottom = 0
    doc.font('Helvetica').fontSize(7.5).fillColor(COR.suave)
      .text(limpar(`${d.local.nome} · ${mesPorExtenso(d.mes)}${d.hash ? ` · registro ${d.hash.slice(0, 12)}` : ''}`), M, doc.page.height - 32, { width: W - 80, lineBreak: false })
      .text(`Página ${i + 1} de ${paginas.count}`, M + W - 80, doc.page.height - 32, { width: 80, align: 'right', lineBreak: false })
    doc.page.margins.bottom = guardada
  }
}
