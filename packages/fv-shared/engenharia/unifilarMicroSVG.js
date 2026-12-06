/**
 * unifilarMicroSVG.js — unifilar de MICROINVERSORES — FV-DOM-031C.
 *
 * ── Por que um desenho próprio ───────────────────────────────────────────────
 * `unifilarSVG.js` desenha `MPPT → strings → módulos`: colunas por MPPT, caixa
 * de junção quando há mais de uma string, e um inversor central. Num sistema com
 * microinversores nada disso existe. A auditoria da FV-DOM-031B mediu o que
 * acontecia: `arranjoMPPTs` vinha nulo, o modelo elétrico caía no fallback e
 * inventava MPPTs e strings que o projeto não tem.
 *
 * Este motor desenha o que a decisão 5 definiu:
 *
 *   módulos → entradas CC → microinversor → barramento CA → proteção → rede
 *
 * ── O que é REUSADO ──────────────────────────────────────────────────────────
 * Os símbolos de módulo, disjuntor CA, quadro, medidor, rede, aterramento e
 * cabo vêm de `unifilarSVG.js` — mesmas funções, mesma paleta, mesmo traço. O
 * lado CA de um sistema micro é igual ao de um sistema string, e desenhá-lo de
 * novo criaria duas verdades sobre o mesmo trecho.
 *
 * ── Sem defaults ─────────────────────────────────────────────────────────────
 * O que o modelo não trouxer aparece como "—" e é declarado em `lacunas`.
 * Nenhum número é inventado para completar o desenho.
 *
 * Puro: sem DOM, sem I/O.
 */
import {
  esc, svgPainel, svgDjAC, svgQuadroAC, svgRede, svgAterramento, svgLinhaCabo,
} from './unifilarSVG.js'

const COR = {
  fundo: '#ffffff', borda: '#0f172a', texto: '#0f172a', cinza: '#64748b',
  cc: '#dc2626', ca: '#2563eb', micro: '#d97706', painel: '#1e293b',
  destaque: '#f8fafc',
}

/**
 * Linha de cabo. `svgLinhaCabo` SEMPRE rotula a bitola; sem bitola declarada ele
 * escreveria "nullmm²". Aqui, sem bitola, sai a linha limpa — ausência não vira
 * texto inventado nem lixo na tela.
 */
function linha(x1, y1, x2, y2, cor, bitola = null) {
  if (bitola !== null && bitola !== undefined && bitola !== '') {
    return svgLinhaCabo(x1, y1, x2, y2, bitola, cor)
  }
  return `
  <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${cor}" stroke-width="2.5"/>`
}

const n = (v, sufixo = '', casas = 1) =>
  v === null || v === undefined || !Number.isFinite(Number(v))
    ? '—' : `${Number(v).toFixed(casas).replace(/\.0+$/, '')}${sufixo}`

/** Caixa de um microinversor, com as entradas que ele efetivamente usa. */
function svgMicro(x, y, indice, modulosNoMicro, entradasUsadas, rotulo) {
  const larg = 92
  const alt = 40
  const usadas = Array.isArray(entradasUsadas) ? entradasUsadas : []
  const pontos = usadas.map((mods, i) => {
    const yy = y + 8 + i * ((alt - 16) / Math.max(usadas.length - 1, 1) || 0)
    const cheia = mods > 0
    return `<circle cx="${x - 4}" cy="${yy}" r="2.6" fill="${cheia ? COR.cc : '#ffffff'}" stroke="${COR.cc}" stroke-width="0.9"/>` +
      `<text x="${x - 10}" y="${yy + 2.6}" font-size="5.5" text-anchor="end" fill="${COR.cinza}">${mods}</text>`
  }).join('')
  return `
  <g>
    ${pontos}
    <rect x="${x}" y="${y}" width="${larg}" height="${alt}" rx="3"
          fill="${COR.destaque}" stroke="${COR.micro}" stroke-width="1.3"/>
    <text x="${x + larg / 2}" y="${y + 15}" font-size="8" font-weight="600"
          text-anchor="middle" fill="${COR.texto}">MI-${indice}</text>
    <text x="${x + larg / 2}" y="${y + 26}" font-size="6.5" text-anchor="middle" fill="${COR.cinza}">${esc(rotulo)}</text>
    <text x="${x + larg / 2}" y="${y + 35}" font-size="6.5" text-anchor="middle" fill="${COR.cinza}">${modulosNoMicro} mód · ${usadas.length} entr.</text>
  </g>`
}

/**
 * Medidor do desenho de micro: o símbolo compartilhado (`svgMedidor`) aperta
 * três linhas de texto no círculo interno e elas se sobrepõem. Aqui o texto
 * cabe no círculo e "bidirecional" fica abaixo dele. O de string não muda.
 */
function medidor(x, y, faseLabel) {
  return `
  <circle cx="${x}" cy="${y}" r="30" fill="white" stroke="#16a34a" stroke-width="2"/>
  <circle cx="${x}" cy="${y}" r="24" fill="none" stroke="#16a34a" stroke-width="1"/>
  <text x="${x}" y="${y - 2}" text-anchor="middle" font-size="7.5" font-weight="bold" fill="#16a34a">MEDIDOR</text>
  <text x="${x}" y="${y + 9}" text-anchor="middle" font-size="6.5" fill="#16a34a">${esc(faseLabel)}</text>
  <text x="${x}" y="${y + 42}" text-anchor="middle" font-size="6.5" fill="${COR.cinza}">BIDIRECIONAL</text>`
}

/** Corrente com vírgula: 20,46 A. */
const amp = (v) => (v === null || v === undefined || !Number.isFinite(Number(v))
  ? '—' : `${Number(v).toFixed(2).replace(/\.?0+$/, '').replace('.', ',')} A`)

/**
 * Gera o unifilar de um sistema com microinversores.
 *
 * Lado CA (2026-12-01): cada RAMAL gravado na topologia sai com o seu disjuntor
 * e o seu cabo; os ramais se juntam e seguem num circuito único, com o
 * disjuntor geral do padrão de entrada. Os símbolos de `unifilarSVG.js` são
 * CENTRADOS em (x, y) — o desenho anterior os tratava como canto e sobrepunha
 * rótulo de cabo, quadro e medidor.
 *
 * @param {Object} modelo   saída de `montarModeloMicro`
 * @param {Object} [ctx]    { cliente, distribuidora, estrutura }
 * @returns {string} SVG
 */
export function gerarUnifilarMicroSVG(modelo, ctx = {}) {
  if (!modelo || modelo.topologia !== 'micro') {
    throw new Error('gerarUnifilarMicroSVG: modelo de microinversores ausente')
  }

  const { sistema, modelos, modulo, temperatura } = modelo
  // Um retângulo por micro, na ordem dos modelos — a lista é o que `micros[]`
  // persistiu, não uma reordenação nossa.
  const unidades = []
  modelos.forEach((m, mi) => {
    (m.distribuicao ?? []).forEach((mods, k) => {
      unidades.push({
        modelo: mi, numero: k + 1,
        rotulo: [m.marca, m.modelo].filter(Boolean).join(' ') || '—',
        modulos: mods,
        entradas: (m.entradas_usadas ?? [])[k] ?? [],
      })
    })
  })

  // ── Grupos = ramais gravados; sem eles, um grupo só (a lacuna é declarada) ──
  const ramais = Array.isArray(modelo.ramais) && modelo.ramais.length > 0 ? modelo.ramais : null
  const usados = new Set()
  const grupos = ramais
    ? ramais.map((r) => {
      const us = unidades.filter((u) => u.modelo === r.modelo && r.micros.includes(u.numero) && !usados.has(u))
      us.forEach((u) => usados.add(u))
      return { ramal: r, unidades: us }
    }).filter((g) => g.unidades.length > 0)
    : []
  const soltas = unidades.filter((u) => !usados.has(u))
  if (soltas.length > 0) grupos.push({ ramal: null, unidades: soltas })
  const comJuncao = grupos.length >= 2

  const PASSO = 96
  const GAP = 34
  const X_MOD = 60
  const X_MICRO = 250
  const X_BUS = 410
  const X_DJR = 480     // disjuntor do ramal (centro)
  const X_JUN = 610     // junção dos ramais
  const X_DJG = 670     // disjuntor geral — padrão de entrada (centro)
  const X_QUADRO = 800
  const X_MEDIDOR = 930
  const X_REDE = 1060
  const larguraTotal = 1140
  const Y0 = 130

  // Posições verticais: micros de um ramal juntos, espaço entre ramais.
  let y = Y0
  for (const g of grupos) {
    g.ys = g.unidades.map(() => { const yy = y; y += PASSO; return yy })
    g.yMeio = (g.ys[0] + g.ys[g.ys.length - 1]) / 2 + 20
    y += GAP
  }
  const yFimBlocos = Math.max(y - GAP, Y0 + 100)
  const yCA = comJuncao
    ? (grupos[0].yMeio + grupos[grupos.length - 1].yMeio) / 2
    : (grupos[0]?.yMeio ?? Y0 + 20)

  const dps = modelo.protecoes?.dps_cc?.modelo ?? null
  const geral = modelo.circuito_geral ?? null
  const caboG = modelo.cabos?.ca?.secao ?? (geral?.cabo_mm2 == null ? null : String(geral.cabo_mm2))
  const disjG = modelo.cabos?.ca?.disj ?? geral?.disjuntor_a ?? null

  const desenhoGrupos = grupos.map((g, gi) => {
    const blocos = g.unidades.map((u, i) => {
      const yy = g.ys[i]
      const indice = unidades.indexOf(u) + 1
      return `
    ${svgPainel(X_MOD, yy, indice, modulo.marca ?? '—', modulo.potenciaW === null ? '—' : modulo.potenciaW)}
    <text x="${X_MOD + 23}" y="${yy + 80}" font-size="7.5" text-anchor="middle" fill="${COR.cinza}">× ${u.modulos}</text>`
        + linha(X_MOD + 46, yy + 20, X_MICRO - 16, yy + 20, COR.cc)
        + svgMicro(X_MICRO, yy, indice, u.modulos, u.entradas, u.rotulo)
        + linha(X_MICRO + 92, yy + 20, X_BUS, yy + 20, COR.ca)
    }).join('')
    const barra = `
  <line x1="${X_BUS}" y1="${g.ys[0] + 20}" x2="${X_BUS}" y2="${g.ys[g.ys.length - 1] + 20}" stroke="${COR.ca}" stroke-width="2.4"/>
  <text x="${X_BUS + 6}" y="${g.ys[0] + 12}" font-size="7" fill="${COR.ca}">barramento CA</text>`
    if (!comJuncao) return blocos + barra
    // Ramal: barra → disjuntor do ramal → cabo do ramal → junção.
    const r = g.ramal
    const titulo = r
      ? `Ramal ${gi + 1}${r.fase ? ` · ${esc(r.fase)}` : ''} · ${r.micros.length} micro(s) · ${amp(r.corrente_a)}`
      : 'Sem ramal gravado'
    return blocos + barra + `
  <text x="${X_BUS + 6}" y="${g.yMeio - 34}" font-size="7.5" font-weight="600" fill="${COR.ca}">${titulo}</text>
  ${linha(X_BUS, g.yMeio, r?.disjuntor_a ? X_DJR - 19 : X_JUN, g.yMeio, COR.ca)}
  ${r?.disjuntor_a ? svgDjAC(X_DJR, g.yMeio, r.disjuntor_a, 1) : ''}
  ${r?.disjuntor_a ? linha(X_DJR + 19, g.yMeio, X_JUN, g.yMeio, COR.ca, r.cabo_mm2 ?? null) : ''}`
  }).join('')

  const juncao = comJuncao ? `
  <line x1="${X_JUN}" y1="${grupos[0].yMeio}" x2="${X_JUN}" y2="${grupos[grupos.length - 1].yMeio}" stroke="${COR.ca}" stroke-width="2.6"/>
  <text x="${X_JUN + 6}" y="${grupos[0].yMeio - 10}" font-size="7.5" fill="${COR.ca}">junção dos ramais</text>` : ''

  const xSaida = comJuncao ? X_JUN : X_BUS
  const ladoCA = `
  ${linha(xSaida, yCA, disjG ? X_DJG - 19 : X_QUADRO - 43, yCA, COR.ca, comJuncao ? null : caboG)}
  <text x="${X_DJG}" y="${yCA - 34}" font-size="7.5" font-weight="600" text-anchor="middle" fill="${COR.ca}">Geral · ${amp(geral?.corrente_a ?? sistema.iac)}</text>
  ${disjG ? svgDjAC(X_DJG, yCA, disjG, sistema.fasesAC) : ''}
  <text x="${X_DJG}" y="${yCA + 38}" font-size="6.5" text-anchor="middle" fill="${COR.cinza}">padrão de entrada</text>
  ${disjG ? linha(X_DJG + 19, yCA, X_QUADRO - 43, yCA, COR.ca, caboG) : ''}
  ${svgQuadroAC(X_QUADRO, yCA, caboG ?? '—', sistema.fasesLabel)}
  ${linha(X_QUADRO + 43, yCA, X_MEDIDOR - 30, yCA, COR.ca)}
  ${medidor(X_MEDIDOR, yCA, sistema.fasesLabel)}
  ${linha(X_MEDIDOR + 30, yCA, X_REDE - 48, yCA, COR.ca)}
  ${svgRede(X_REDE, yCA, ctx.distribuidora ?? '—', sistema.fasesLabel)}
  ${svgAterramento(X_QUADRO, yCA + 40)}`

  // ── Memorial: uma linha por fato, empilhadas — nada sobreposto ────────────
  const m0 = modelos[0] ?? {}
  const linhasMem = [
    `Módulo: ${esc(modulo.marca ?? '—')} ${esc(modulo.modelo ?? '')} · ${n(modulo.potenciaW, ' Wp', 0)} · Voc ${n(modulo.voc, ' V')} · Isc ${n(modulo.isc, ' A')}`,
    `Temperaturas de projeto: ${n(temperatura.tmin, ' °C', 0)} / ${n(temperatura.tmax, ' °C', 0)}`,
    `Por entrada CC: ${n(m0.modulos_por_entrada, ' módulo(s)', 0)} · Voc a frio ${n(m0.voc_entrada_frio, ' V')} · Vmpp a quente ${n(m0.vmpp_entrada_quente, ' V')} · Isc de projeto ${n(m0.isc_entrada, ' A')}${modelo.cabos?.dc ? ` · cabo CC módulo → micro ${esc(modelo.cabos.dc.secao)} mm² fotovoltaico (mín. 4 mm², NBR 16690)` : ''}`,
    ...modelos.map((m, i) => `Micro ${i + 1}: ${esc([m.marca, m.modelo].filter(Boolean).join(' ') || '—')} · ${n(m.quantidade, ' un.', 0)} × ${n(m.entradas_por_micro, ' entradas', 0)} · distribuição ${(m.distribuicao ?? []).join('/') || '—'}`),
    ...(ramais ?? []).map((r, i) => `Ramal ${i + 1}${r.fase ? ` (${esc(r.fase)})` : ''}: ${r.micros.length} micro(s) · ${amp(r.corrente_a)} · disjuntor ${r.disjuntor_a ?? '—'} A · cabo ${r.cabo_mm2 ?? '—'} mm²`),
    `Circuito geral${comJuncao ? ' (após a junção)' : ''}: ${amp(geral?.corrente_a ?? sistema.iac)} · disjuntor ${disjG ?? '—'} A · cabo ${caboG ?? '—'} mm² — NBR 5410 B1, corrente + 5 % ≤ disjuntor ≤ cabo${dps ? ` · DPS CC: ${esc(dps)}` : ''}`,
    ...(modelo.ramais_gravados === false
      ? ['Ramais não gravados na topologia: todos os micros num circuito só. Salve os arranjos na etapa de microinversores para dividir.']
      : []),
    `Estrutura: ${esc(ctx.estrutura ?? '—')}`,
  ]
  const yMem = Math.max(yFimBlocos, yCA + 100) + 40
  const lac = modelo.lacunas ?? []
  const altura = Math.max(yMem + 22 + linhasMem.length * 13 + (lac.length ? 30 : 0) + 20, 470)

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${larguraTotal} ${altura}" width="${larguraTotal}" height="${altura}" font-family="Inter, Arial, sans-serif">
  <rect width="${larguraTotal}" height="${altura}" fill="${COR.fundo}"/>

  <text x="40" y="42" font-size="15" font-weight="700" fill="${COR.texto}">DIAGRAMA UNIFILAR — MICROINVERSORES</text>
  <text x="40" y="60" font-size="9" fill="${COR.cinza}">${esc(ctx.cliente ?? '—')}</text>
  <text x="40" y="74" font-size="8.5" fill="${COR.cinza}">Topologia: microinversor → entradas CC → módulos (sem MPPT, sem strings)</text>
  <text x="780" y="60" font-size="9" fill="${COR.texto}">${n(sistema.potenciaCC, ' kWp', 2)} CC · ${n(sistema.potenciaCA, ' kW', 2)} CA</text>
  <text x="780" y="74" font-size="8.5" fill="${COR.cinza}">${sistema.numModulos} módulos · ${sistema.numMicros} microinversores${ramais ? ` · ${ramais.length} ramal(is)` : ''}</text>
  <text x="780" y="88" font-size="8.5" fill="${COR.cinza}">${sistema.fasesLabel} · ${n(sistema.tensaoAC, ' V', 0)}</text>

  ${desenhoGrupos}
  ${juncao}
  ${ladoCA}

  <text x="40" y="${yMem}" font-size="9" font-weight="700" fill="${COR.texto}">MEMORIAL TÉCNICO</text>
  ${linhasMem.map((t, i) => `
  <text x="40" y="${yMem + 16 + i * 13}" font-size="7.5" fill="${COR.cinza}">${t}</text>`).join('')}
  ${lac.length > 0 ? `
  <text x="40" y="${yMem + 16 + linhasMem.length * 13 + 8}" font-size="7.5" fill="#b45309">${lac.length} dado(s) não declarado(s): ${esc(lac.join(', '))}</text>` : ''}
</svg>`
}

export default gerarUnifilarMicroSVG
