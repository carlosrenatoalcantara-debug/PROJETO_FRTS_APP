/**
 * unifilarOtimizadorSVG.js — unifilar da topologia com OTIMIZADOR (2026-12-22).
 *
 * Desenha o modelo de `montarModeloOtimizador`: cada string como módulos com
 * otimizador → entrada CC do inversor (tensão fixada por ele) → disjuntor CA →
 * quadro → medidor → rede. Reaproveita os símbolos de `unifilarSVG.js` (os
 * mesmos módulos, disjuntor, quadro, medidor, rede e aterramento); o desenho de
 * string comum não muda.
 *
 * Puro: string entra, string sai.
 */
import { esc, svgPainel, svgDjAC, svgQuadroAC, svgMedidor, svgRede, svgAterramento, svgLinhaCabo } from './unifilarSVG.js'

const COR = {
  texto: '#1f2937', cinza: '#6b7280', otimizador: '#7c3aed', inversor: '#1d4ed8', string: '#374151',
  cabo: '#b45309', quadroAC: '#0f766e', rede: '#15803d', sep: '#cbd5e1', fundo: '#f5f3ff',
}
const br = (n, c = 2) => (n === null || n === undefined || !Number.isFinite(Number(n)) ? '—' : String(+Number(n).toFixed(c)).replace('.', ','))

function svgOtimizador(x, y, modelo) {
  return `
  <rect x="${x}" y="${y}" width="30" height="20" fill="#ede9fe" stroke="${COR.otimizador}" stroke-width="1.2" rx="2"/>
  <text x="${x + 15}" y="${y + 13}" text-anchor="middle" font-size="6" font-weight="bold" fill="${COR.otimizador}">${esc(String(modelo).slice(0, 6))}</text>`
}

/**
 * @param {object} modelo     retorno de `montarModeloOtimizador`
 * @param {object} [ctx]      { painel, inversor, nome, nomeCliente, distribuidora, protecaoCC }
 */
export function gerarUnifilarOtimizadorSVG(modelo, ctx = {}) {
  if (modelo?.topologia !== 'otimizador' || !Array.isArray(modelo?.unidades)) throw new Error('MODELO_OTIMIZADOR_INVALIDO')
  const { painel = {}, inversor = {}, nome = 'Projeto FV', nomeCliente = 'Cliente', distribuidora = 'COSERN', protecaoCC = 'integrada' } = ctx
  const { sistema, modulos, otimizador: ot, unidades, resumo, cabos, protecoes, fasesLabel, iac } = modelo
  const inv = modelo.inversor
  const W = 1460; const HEADER = 175; const STR_H = 92; const GAP = 30; const FOOTER = 250
  const alturas = unidades.map((u) => Math.max(u.strings.length * STR_H + 30, 120))
  const dcH = alturas.reduce((a, b) => a + b, 0) + GAP * Math.max(unidades.length - 1, 0)
  const H = Math.max(820, HEADER + dcH + FOOTER)
  const xInv = 700; const xDJ = 905; const xQuadro = 1010; const xMedidor = 1150; const xRede = 1320
  const yAC = Math.round(HEADER + 15 + dcH / 2)
  const tensao = resumo.tensaoString ? `${br(resumo.tensaoString, 0)} V fixa` : 'fixada pelo inversor'
  const lig = `${ot.ligacao}/1`

  let s = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Arial,Helvetica,sans-serif">
  <rect width="${W}" height="${H}" fill="#f8fafc"/>
  <rect x="0" y="0" width="${W}" height="${HEADER - 20}" fill="#1e3a5f"/>
  <text x="${W / 2}" y="36" text-anchor="middle" font-size="19" font-weight="bold" fill="white">DIAGRAMA UNIFILAR — SISTEMA FOTOVOLTAICO COM OTIMIZADORES</text>
  <text x="${W / 2}" y="57" text-anchor="middle" font-size="12" fill="#94a3b8">${esc(nome)} · Cliente: ${esc(nomeCliente)}</text>
  <rect x="20" y="70" width="${W - 40}" height="68" fill="white" stroke="#cbd5e1" stroke-width="1" rx="4"/>
  <text x="40" y="89" font-size="9.5" font-weight="bold" fill="${COR.texto}">MÓDULO: ${esc(painel.marca ?? '')} ${esc(painel.modelo ?? '')}</text>
  <text x="40" y="106" font-size="8.5" fill="${COR.cinza}">Pmpp: ${br(modulos.pmpp, 0)}W · Voc: ${br(modulos.voc)}V · Isc: ${br(modulos.isc)}A · ${resumo.numPaineis} un</text>
  <text x="40" y="122" font-size="8.5" fill="${COR.cinza}">Temp. projeto: Tmin=${modelo.temperatura.tmin}°C / Tmax=${modelo.temperatura.tmax}°C (${modelo.temperatura.uf})</text>
  <text x="410" y="89" font-size="9.5" font-weight="bold" fill="${COR.texto}">OTIMIZADOR: ${esc(ot.marca ?? '')} ${esc(ot.modelo)} · ligação ${lig}</text>
  <text x="410" y="106" font-size="8.5" fill="${COR.cinza}">${ot.quantidade} un · ${br(ot.potencia_w, 0)}W · Isaída máx: ${br(ot.corrente_max_saida)}A · Voc entrada (frio): ${br(ot.voc_entrada_frio, 1)}V</text>
  <text x="410" y="122" font-size="8.5" fill="${COR.cinza}">Inversor: ${esc(inversor.marca ?? '')} ${esc(inversor.modelo ?? '')} × ${inv.quantidade}${inv.unidades > 1 ? ` (${inv.unidades} unidades cada)` : ''}</text>
  <text x="840" y="89" font-size="9.5" font-weight="bold" fill="${COR.texto}">SISTEMA: ${br(sistema.potenciaCC)} kWp · ${br(sistema.potenciaCA)} kW · ${resumo.numStrings} string${resumo.numStrings > 1 ? 's' : ''}</text>
  <text x="840" y="106" font-size="8.5" fill="${COR.cinza}">Tensão da string: ${tensao} · Ib string: ${br(resumo.correnteString)}A</text>
  <text x="840" y="122" font-size="8.5" fill="${COR.cinza}">Cabo CC: ${cabos.dc.secao}mm² · Cabo CA: ${cabos.ac.secao}mm² · ${fasesLabel} · ${esc(distribuidora)}</text>
  <text x="300" y="${HEADER - 4}" text-anchor="middle" font-size="8.5" font-weight="bold" fill="${COR.cinza}">GERAÇÃO CC (MÓDULO + OTIMIZADOR)</text>
  <text x="${xInv}" y="${HEADER - 4}" text-anchor="middle" font-size="8.5" font-weight="bold" fill="${COR.inversor}">CONVERSÃO</text>
  <text x="${xMedidor}" y="${HEADER - 4}" text-anchor="middle" font-size="8.5" font-weight="bold" fill="${COR.rede}">MEDIÇÃO / REDE</text>
`
  // ── Strings por unidade do inversor ────────────────────────────────────────
  let y = HEADER + 15
  const entradas = []
  unidades.forEach((un, ui) => {
    const h = alturas[ui]
    const rot = inv.unidades > 1 ? `INVERSOR ${un.inversor} · UNIDADE ${un.unidade}` : `INVERSOR ${un.inversor}`
    s += `
  <rect x="16" y="${y - 4}" width="${xInv - 110}" height="${h}" fill="${COR.fundo}" stroke="${COR.otimizador}" stroke-width="0.8" stroke-opacity="0.4" rx="4"/>
  <text x="22" y="${y + 10}" font-size="9" font-weight="bold" fill="${COR.otimizador}">${rot}</text>
  <text x="200" y="${y + 10}" font-size="7.5" fill="${COR.cinza}">Limite por string: ${br(un.limite?.w, 0)} W (${un.limite?.origem === 'permitida' ? 'permitida' : 'base'})</text>`
    const ys = []
    un.strings.forEach((st, si) => {
      const yS = y + 22 + si * STR_H
      const mostrar = Math.min(st.modulos, 4)
      for (let p = 0; p < mostrar; p++) {
        s += svgPainel(30 + p * 62, yS, si * 100 + p + 1, painel.marca || 'FV', modulos.pmpp)
        if (p % ot.ligacao === ot.ligacao - 1 || p === mostrar - 1) s += svgOtimizador(38 + p * 62, yS + 70, ot.modelo)
      }
      if (st.modulos > 4) s += `<text x="${30 + 4 * 62 + 4}" y="${yS + 38}" font-size="11" font-weight="bold" fill="${COR.cinza}">+${st.modulos - 4}</text>`
      s += `<text x="330" y="${yS + 30}" font-size="8" fill="${COR.texto}">String ${si + 1}: ${st.modulos} módulos · ${st.otimizadores} × ${esc(ot.modelo)} (${lig})</text>`
      s += `<text x="330" y="${yS + 43}" font-size="7.5" fill="${COR.cinza}">${br(st.potencia_w, 0)} W STC · ${tensao}</text>`
      const yLinha = yS + 60
      s += `<line x1="300" y1="${yLinha}" x2="${xInv - 120}" y2="${yLinha}" stroke="${COR.string}" stroke-width="2"/>`
      ys.push(yLinha)
    })
    const yC = Math.round((ys[0] + ys[ys.length - 1]) / 2)
    if (ys.length > 1) s += `<line x1="${xInv - 120}" y1="${ys[0]}" x2="${xInv - 120}" y2="${ys[ys.length - 1]}" stroke="${COR.string}" stroke-width="2"/>`
    s += svgLinhaCabo(xInv - 120, yC, xInv - 70, yC, cabos.dc.secao, COR.cabo)
    entradas.push(yC)
    y += h + GAP
  })

  // ── Inversor(es) ──────────────────────────────────────────────────────────
  const yTop = HEADER + 15; const yBot = HEADER + 15 + dcH
  s += `
  <rect x="${xInv - 70}" y="${yTop}" width="140" height="${Math.max(yBot - yTop, 90)}" fill="#eff6ff" stroke="${COR.inversor}" stroke-width="2" rx="5"/>
  <text x="${xInv}" y="${yAC - 30}" text-anchor="middle" font-size="10" font-weight="bold" fill="${COR.inversor}">${esc(inversor.marca ?? 'Inversor')}</text>
  <text x="${xInv}" y="${yAC - 15}" text-anchor="middle" font-size="8" fill="${COR.texto}">${esc(inversor.modelo ?? '')}${inv.quantidade > 1 ? ` × ${inv.quantidade}` : ''}</text>
  <text x="${xInv}" y="${yAC + 5}" text-anchor="middle" font-size="15" font-weight="bold" fill="${COR.inversor}">${br(sistema.potenciaCA)}kW</text>
  <text x="${xInv}" y="${yAC + 21}" text-anchor="middle" font-size="8" fill="${COR.texto}">String: ${tensao}</text>
  <text x="${xInv}" y="${yAC + 35}" text-anchor="middle" font-size="7.5" fill="${COR.cinza}">${protecaoCC === 'string_box' ? 'Proteção CC em string box' : 'Proteção CC integrada'}</text>`
  for (const ye of entradas) s += `<circle cx="${xInv - 70}" cy="${ye}" r="5" fill="${COR.otimizador}" stroke="white" stroke-width="1"/>`

  // ── Lado CA ───────────────────────────────────────────────────────────────
  s += svgLinhaCabo(xInv + 70, yAC, xDJ - 19, yAC, cabos.ac.secao, COR.quadroAC)
  s += `<text x="${xInv + 80}" y="${yAC - 14}" font-size="7.5" fill="${COR.cinza}">${inv.quantidade > 1 ? `por inversor: ` : ''}${br(iac)}A</text>`
  s += svgDjAC(xDJ, yAC, protecoes.djACamp, sistema.fasesAC)
  if (inv.quantidade > 1) s += `<text x="${xDJ}" y="${yAC + 40}" text-anchor="middle" font-size="7.5" fill="${COR.cinza}">× ${inv.quantidade} (1 por inversor)</text>`
  s += `<line x1="${xDJ + 19}" y1="${yAC}" x2="${xQuadro - 43}" y2="${yAC}" stroke="${COR.quadroAC}" stroke-width="2.5"/>`
  s += svgQuadroAC(xQuadro, yAC, cabos.ac.secao, fasesLabel)
  s += `<line x1="${xQuadro + 43}" y1="${yAC}" x2="${xMedidor - 30}" y2="${yAC}" stroke="${COR.rede}" stroke-width="2.5"/>`
  s += svgMedidor(xMedidor, yAC, fasesLabel)
  s += `<line x1="${xMedidor + 30}" y1="${yAC}" x2="${xRede - 48}" y2="${yAC}" stroke="${COR.rede}" stroke-width="2.5"/>`
  s += svgRede(xRede, yAC, distribuidora, fasesLabel)
  s += `<line x1="${xMedidor}" y1="${yAC + 30}" x2="${xMedidor}" y2="${yAC + 90}" stroke="#78350f" stroke-width="2" stroke-dasharray="5,3"/>`
  s += svgAterramento(xMedidor, yAC + 90)

  // ── Memorial resumido ─────────────────────────────────────────────────────
  const yT = H - FOOTER + 20
  const fonte = (modelo.regra?.fontes ?? []).filter(Boolean).map((f) => f.documento).join(' · ')
  const fus = protecoes.fusivelString
  const linhas = [
    ['OTIMIZADOR × MÓDULO', [
      `${esc(ot.modelo)} ${lig}: ${br(modulos.pmpp * ot.ligacao, 0)} W de ${br(ot.potencia_w, 0)} W`,
      `Voc entrada (frio): ${br(ot.voc_entrada_frio, 1)} V`,
      `Isc módulo: ${br(modulos.isc)} A`]],
    ['REGRA DE STRING (ficha)', [
      `${modelo.regra.min_otimizadores}–${modelo.regra.max_otimizadores} otimizadores / ${modelo.regra.min_modulos}–${modelo.regra.max_modulos} módulos`,
      `Potência base por string: ${br(modelo.regra.potencia_max_string_w, 0)} W`,
      `Fonte: ${esc(fonte)}`]],
    ['PROTEÇÃO CC', [
      `Ib da string: 1,25 × ${br(ot.corrente_max_saida)} = ${br(resumo.correnteString)} A`,
      `Cabo solar ${cabos.dc.secao} mm² · DPS Uc ≥ ${br(protecoes.dps.ucMin, 0)} V`,
      fus ? `Fusível gPV ${fus.corrente_a ?? '—'} A por string` : 'Fusível de string dispensado']],
    ['PROTEÇÃO CA (NBR 5410)', [
      `Disjuntor ${br(protecoes.djACamp, 0)} A ${modelo.disjLabel}${inv.quantidade > 1 ? ` × ${inv.quantidade}` : ''}`,
      `Cabo CA ${cabos.ac.secao} mm² · ${fasesLabel}`,
      `Corrente da ficha: ${br(iac)} A`]],
  ]
  s += `
  <rect x="20" y="${yT}" width="${W - 40}" height="${FOOTER - 28}" fill="white" stroke="#e2e8f0" stroke-width="1" rx="4"/>
  <rect x="20" y="${yT}" width="${W - 40}" height="26" fill="#1e3a5f" rx="4"/>
  <text x="${W / 2}" y="${yT + 17}" text-anchor="middle" font-size="10.5" font-weight="bold" fill="white">MEMORIAL RESUMIDO — FICHAS SOLAREDGE / NBR 16690:2019 / NBR 5410:2004</text>`
  linhas.forEach(([titulo, itens], i) => {
    const x = 48 + i * 350
    s += `<text x="${x}" y="${yT + 45}" font-size="9.5" font-weight="bold" fill="${COR.texto}">${titulo}</text>`
    itens.forEach((t, j) => { s += `<text x="${x}" y="${yT + 62 + j * 15}" font-size="8.5" fill="${COR.cinza}">${t}</text>` })
  })
  s += `
  <text x="${W / 2}" y="${H - 8}" text-anchor="middle" font-size="8" fill="${COR.cinza}">Sistema ${br(sistema.potenciaCC)} kWp com otimizadores · strings conforme a ficha do fabricante · Forte Solar</text>
</svg>`
  return s
}
