/**
 * otimizadores.js — engenharia da topologia com OTIMIZADOR de potência
 * (SolarEdge) — 2026-12-22, parte 2 (decisões D1–D5 do usuário).
 *
 * Com otimizador, a string NÃO é uma série de módulos ligada direto ao MPPT:
 * cada módulo (ou par, na ligação 2/1) entra num otimizador, e as saídas dos
 * otimizadores formam a string, numa tensão FIXADA pelo inversor. Por isso a
 * regra de Voc da string não se aplica; valem:
 *   1. a placa cabe no otimizador (potência, Isc e Voc no frio na entrada);
 *   2. as regras de string do fabricante (`regrasOtimizadorFabricante.js`):
 *      comprimento mínimo/máximo, potência por string, mistura, 1/1 ou 2/1;
 *   3. a potência STC do inversor (máxima da ficha; mínima da ficha do otimizador).
 *
 * Corrente de projeto da string (D4): a corrente MÁXIMA DE SAÍDA do otimizador
 * (ficha) faz o papel do Isc da string, com o mesmo fator 1,25 — escolha
 * conservadora, a NBR 16690 não trata otimizador. Fusível de string: mesma
 * regra do string comum, com essa corrente.
 *
 * DPS CC: pela tensão MÁXIMA DE ENTRADA do inversor (Uc ≥ 1,2 × Vmáx), porque a
 * tensão da string é a do inversor, não a soma dos Voc.
 *
 * Estrito: dado de ficha faltando → `{ incompleto, faltando }`; regra que não
 * fecha → `{ impedimento }`. Nada é suposto. Puro: sem I/O.
 */
import {
  temperaturasDeProjeto, coefParaFracao, fatorTermico, temperaturaCelula, NOCT_PADRAO_C,
  FATOR_ISC_NBR16690, caboSolarCC, fusivelDeString, selecionarDPS, selecionarCabo, condutoresCarregados,
} from './engenhariaNormativa.js'
import { protecaoCoordenada } from './correnteMicro.js'
import { temperaturaCaboJuntoModulo } from './dimensionamentoCondutorCC.js'
import { regraDeString, limitePotenciaString } from './regrasOtimizadorFabricante.js'

export const MOTIVO_OTIMIZADOR = Object.freeze({
  SEM_REGRA: 'OTIMIZADOR_SEM_REGRA',
  FORA_DA_REGRA: 'OTIMIZADOR_FORA_DA_REGRA',
})

const pos = (v) => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : null
}
const numero = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const br = (n, casas = 2) => (n === null || n === undefined ? '—' : String(+Number(n).toFixed(casas)).replace('.', ','))
const rotuloDe = (x) => [x?.marca ?? x?.fabricante, x?.modelo].filter(Boolean).join(' ') || null

/** Fatia `total` em `partes` quase iguais, maiores primeiro. */
function fatiar(total, partes) {
  const base = Math.floor(total / partes)
  const sobra = total % partes
  return Array.from({ length: partes }, (_, i) => base + (i < sobra ? 1 : 0))
}

/**
 * Distribui os módulos de UMA unidade do inversor em strings — a menor
 * quantidade de strings que cumpre a regra da ficha.
 *
 * Os MÓDULOS se dividem por igual; cada string leva ⌈módulos ÷ ligação⌉
 * otimizadores. Na ligação 2/1, string com nº ímpar de módulos tem UM
 * otimizador com uma placa só — o que a ficha permite ("apenas um otimizador
 * da string conectado a um único módulo"). Por isso o total de otimizadores
 * pode passar de ⌈total ÷ 2⌉ em até uma unidade por string.
 *
 * @param {object} p
 * @param {number} p.modulos        módulos nesta unidade
 * @param {number} p.ligacao        1 ou 2 (módulos por otimizador)
 * @param {number} p.potenciaModuloW
 * @param {object} p.regra          de `regraDeString`
 * @param {number} p.maxStrings     pares de entrada da unidade
 * @returns {{ ok: boolean, strings: Array, erros: string[], limite: object|null }}
 */
export function distribuirStrings({ modulos, ligacao, potenciaModuloW, regra, maxStrings }) {
  const m = Math.trunc(Number(modulos))
  if (!(m > 0)) return { ok: false, strings: [], erros: ['nenhum módulo nesta unidade'], limite: null }
  const porString = Math.min(regra.max_modulos, regra.max_otimizadores * ligacao)
  const kMin = Math.max(1, Math.ceil(m / porString))
  const tentativas = []
  for (let k = kMin; k <= Math.max(kMin, maxStrings); k++) {
    const t = _avaliarK(k, { m, ligacao, potenciaModuloW, regra, maxStrings })
    if (t.ok) return t
    tentativas.push(t)
    // Mais strings só encurtam: abaixo do mínimo, parar.
    if (t.curta) break
  }
  // Nenhuma quantidade fecha: diz o que falhou em cada uma.
  return {
    ...tentativas[0],
    erros: tentativas.length === 1 ? tentativas[0].erros
      : tentativas.map((t) => `com ${t.strings.length} string(s): ${t.erros.join(', ')}`),
  }
}

function _avaliarK(k, { m, ligacao, potenciaModuloW, regra, maxStrings }) {
  const strings = fatiar(m, k).map((modulos) => ({
    otimizadores: Math.ceil(modulos / ligacao), modulos, potencia_w: +(modulos * potenciaModuloW).toFixed(1),
  }))
  const ots = strings.map((s) => s.otimizadores)
  const erros = []
  if (k > maxStrings) erros.push(`${k} strings, a unidade aceita ${maxStrings}`)
  const pot = strings.map((s) => s.potencia_w)
  const diferencaW = +(Math.max(...pot) - Math.min(...pot)).toFixed(1)
  const limite = limitePotenciaString(regra, k, diferencaW)
  // Uma frase por string; strings iguais com o mesmo problema viram uma só.
  const porString = new Map()
  let curta = false
  for (const s of strings) {
    const p = []
    if (s.otimizadores < regra.min_otimizadores || s.modulos < regra.min_modulos) {
      curta = true
      p.push(`mínimo ${regra.min_otimizadores} otimizadores e ${regra.min_modulos} módulos`)
    }
    if (s.otimizadores > regra.max_otimizadores || s.modulos > regra.max_modulos) p.push(`máximo ${regra.max_otimizadores} otimizadores e ${regra.max_modulos} módulos`)
    if (s.potencia_w > limite.w) p.push(`${br(s.potencia_w, 0)} W, máximo ${br(limite.w, 0)} W por string`)
    if (!p.length) continue
    const chave = `${s.modulos} módulos/${s.otimizadores} otimizadores: ${p.join(', ')}`
    porString.set(chave, (porString.get(chave) ?? 0) + 1)
  }
  for (const [chave, q] of porString) erros.push(`${q > 1 ? `${q} strings de ` : 'string de '}${chave}`)
  const dOt = Math.max(...ots) - Math.min(...ots)
  if (regra.diferenca_max_otimizadores !== null && dOt > regra.diferenca_max_otimizadores) {
    erros.push(`diferença de ${dOt} otimizadores entre strings, máximo ${regra.diferenca_max_otimizadores}`)
  }
  return { ok: erros.length === 0, curta, strings, erros, limite: { ...limite, diferenca_w: diferencaW, strings: k } }
}

/** Campos de ficha que o motor exige, por equipamento. */
function _faltando({ painel, inversor, otimizador }) {
  const f = []
  // Coeficiente do Voc é negativo: basta ser número diferente de zero.
  const coef = numero(painel?.coef_temp_voc)
  const mod = [
    ...(pos(painel?.potenciaW ?? painel?.potencia_w) ? [] : ['potencia_w']),
    ...(pos(painel?.voc) ? [] : ['voc']),
    ...(pos(painel?.isc) ? [] : ['isc']),
    ...(coef !== null && coef !== 0 ? [] : ['coef_temp_voc']),
  ]
  if (mod.length) f.push({ equipamento: 'modulo', equipamento_id: painel?.equipamento_id ?? null, rotulo: rotuloDe(painel), campos: mod })
  const inv = [
    ...(pos(inversor?.potenciaKW) ? [] : ['potencia_kw']),
    ...(pos(inversor?.correnteAcMax) ? [] : ['corrente_ac_saida']),
    ...(pos(inversor?.tensaoMaxEntrada) ? [] : ['tensao_max_entrada']),
    ...(pos(inversor?.potenciaMaxCCkWp) ? [] : ['potencia_max_entrada_cc']),
  ]
  if (inv.length) f.push({ equipamento: 'inversor', equipamento_id: inversor?.equipamento_id ?? null, rotulo: rotuloDe(inversor), campos: inv })
  const ot = ['potencia_w', 'tensao_max_entrada', 'corrente_isc_max', 'corrente_max_saida', 'modulos_max'].filter((c) => pos(otimizador?.[c]) === null)
  if (ot.length) f.push({ equipamento: 'otimizador', equipamento_id: otimizador?.equipamento_id ?? null, rotulo: rotuloDe(otimizador), campos: ot })
  return f
}

const impedimento = (codigo, motivo, detalhe = null) => ({ impedimento: { codigo, motivo, detalhe } })

/**
 * Modelo elétrico de UM arranjo com otimizadores (todas as unidades e inversores).
 *
 * @param {object} p
 * @param {object} p.painel      { marca, modelo, potenciaW, voc, isc, coef_temp_voc, temp_noct, fusivel_serie_max, equipamento_id }
 * @param {number} p.totalModulos
 * @param {object} p.inversor    { marca, modelo, potenciaKW, correnteAcMax, tensaoMaxEntrada, potenciaMaxCCkWp, quantidade, equipamento_id }
 * @param {object} p.otimizador  { marca, modelo, ligacao, potencia_w, tensao_max_entrada, corrente_isc_max, corrente_max_saida, modulos_max, inversor_min_kw, equipamento_id }
 * @param {object} p.dadosConsumo { tipoLigacao, tensao }
 * @param {number} [p.redeV]     tensão fase-fase da rede (380 no trifásico local)
 * @returns {object} modelo | { incompleto, faltando, lacunas } | { impedimento }
 */
export function montarModeloOtimizador({
  painel = null, totalModulos = null, inversor = null, otimizador = null,
  dadosConsumo = {}, redeV = null, uf = null, temperaturas = null,
} = {}) {
  const faltando = _faltando({ painel, inversor, otimizador })
  if (faltando.length) {
    return { incompleto: true, faltando, lacunas: faltando.flatMap((x) => x.campos.map((c) => `${x.equipamento}.${c}`)) }
  }
  const n = Math.trunc(Number(totalModulos))
  if (!(n > 0)) return impedimento(MOTIVO_OTIMIZADOR.FORA_DA_REGRA, 'O arranjo não tem a quantidade de módulos.')
  const ligacao = Number(otimizador.ligacao) === 2 ? 2 : 1
  const qInv = Math.max(1, Math.trunc(Number(inversor.quantidade) || 1))

  // Fase e tensão CA — mesma leitura do motor de string.
  const tipoLig = String(dadosConsumo?.tipoLigacao || 'monofasico').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  const fasesAC = tipoLig.includes('trifas') ? 3 : tipoLig.includes('bifas') ? 2 : 1
  const tensaoAC = fasesAC === 3 ? 380 : (parseInt(dadosConsumo?.tensao) || 220)
  const rede = pos(redeV) ?? (fasesAC === 3 ? 380 : tensaoAC)

  const r = regraDeString({ otimizador, inversor, redeV: rede })
  if (!r.regra) return impedimento(MOTIVO_OTIMIZADOR.SEM_REGRA, r.motivo)
  const { regra, inversor: invRegra } = r
  const fontes = [regra.fonte, invRegra.fonte]

  // ── 1. A placa cabe no otimizador ───────────────────────────────────────────
  const tProj = temperaturasDeProjeto(uf, temperaturas)
  const { tmin, tmax } = tProj
  const pmod = pos(painel.potenciaW ?? painel.potencia_w)
  const voc = pos(painel.voc); const isc = pos(painel.isc)
  const coef = coefParaFracao(painel.coef_temp_voc)
  const noct = pos(painel.temp_noct) ?? NOCT_PADRAO_C
  const fFrio = Math.max(fatorTermico(coef, tmin), 0.8)
  const vocEntrada = +(voc * ligacao * fFrio).toFixed(1)
  const erros = []
  const verificacoes = []
  const v = (rotulo, o) => verificacoes.push({ rotulo, formula: null, calculo: null, valor: null, unidade: null, criterio: null, conforme: null, nota: null, ...o })

  const ligMax = Math.min(pos(otimizador.modulos_max), regra.ligacao_max)
  v('Ligação no otimizador', { valor: `${ligacao} módulo(s) por otimizador`, criterio: `≤ ${ligMax} (ficha)`, conforme: ligacao <= ligMax })
  if (ligacao > ligMax) erros.push(`o ${otimizador.modelo} aceita ${ligMax} módulo(s) por otimizador`)
  v('Potência na entrada do otimizador', { formula: 'P = n × Pmód', calculo: `${ligacao} × ${br(pmod, 0)}`, valor: br(pmod * ligacao, 0), unidade: 'W',
    criterio: `≤ ${br(otimizador.potencia_w, 0)} W (potência nominal CC do otimizador)`, conforme: pmod * ligacao <= otimizador.potencia_w })
  if (pmod * ligacao > otimizador.potencia_w) erros.push(`${br(pmod * ligacao, 0)} W na entrada, o ${otimizador.modelo} aceita ${br(otimizador.potencia_w, 0)} W`)
  v('Isc na entrada do otimizador', { valor: br(isc), unidade: 'A', criterio: `≤ ${br(otimizador.corrente_isc_max)} A (ficha)`, conforme: isc <= otimizador.corrente_isc_max,
    nota: ligacao === 2 ? 'Em série a corrente não soma.' : null })
  if (isc > otimizador.corrente_isc_max) erros.push(`Isc do módulo ${br(isc)} A, o ${otimizador.modelo} aceita ${br(otimizador.corrente_isc_max)} A`)
  v('Voc na entrada do otimizador (frio)', { formula: 'Voc,entrada = n × Voc × [1 + α × (Tmín − 25)]',
    calculo: `${ligacao} × ${br(voc)} × ${br(fFrio, 4)} (Tmín ${br(tmin, 0)} °C)`, valor: br(vocEntrada, 1), unidade: 'V',
    criterio: `≤ ${br(otimizador.tensao_max_entrada, 0)} V (tensão máx. absoluta de entrada)`, conforme: vocEntrada <= otimizador.tensao_max_entrada })
  if (vocEntrada > otimizador.tensao_max_entrada) erros.push(`Voc no frio ${br(vocEntrada, 1)} V na entrada, máximo ${br(otimizador.tensao_max_entrada, 0)} V`)
  const kwMin = pos(otimizador.inversor_min_kw)
  if (kwMin !== null) {
    v('Inversor mínimo do otimizador', { valor: `${br(inversor.potenciaKW)} kW`, criterio: `≥ ${br(kwMin)} kW (cadastro do otimizador)`, conforme: inversor.potenciaKW >= kwMin })
    if (inversor.potenciaKW < kwMin) erros.push(`o ${otimizador.modelo} exige inversor de ${br(kwMin)} kW ou mais`)
  }

  // ── 2. Strings, unidade por unidade ─────────────────────────────────────────
  const nUnidades = qInv * invRegra.unidades
  const unidades = fatiar(n, nUnidades).map((mods, u) => {
    const d = distribuirStrings({ modulos: mods, ligacao, potenciaModuloW: pmod, regra, maxStrings: invRegra.max_strings_por_unidade })
    return { inversor: Math.floor(u / invRegra.unidades) + 1, unidade: (u % invRegra.unidades) + 1, modulos: mods, ...d }
  })
  for (const un of unidades) {
    if (!un.ok) erros.push(`${invRegra.unidades > 1 ? `inversor ${un.inversor}, unidade ${un.unidade}` : `inversor ${un.inversor}`}: ${un.erros.join('; ')}`)
  }

  // ── 3. Potência STC por inversor ────────────────────────────────────────────
  const pMaxInvW = inversor.potenciaMaxCCkWp * 1000
  for (let i = 1; i <= qInv; i++) {
    const pInv = unidades.filter((x) => x.inversor === i).flatMap((x) => x.strings).reduce((s, x) => s + x.potencia_w, 0)
    if (pInv > pMaxInvW) erros.push(`inversor ${i}: ${br(pInv, 0)} W STC, máximo ${br(pMaxInvW, 0)} W (ficha do inversor)`)
    if (regra.potencia_min_stc_w && pInv < regra.potencia_min_stc_w) erros.push(`inversor ${i}: ${br(pInv, 0)} W STC, mínimo ${br(regra.potencia_min_stc_w, 0)} W (ficha do ${otimizador.modelo})`)
  }
  if (invRegra.unidades > 1) {
    const pUnMax = pMaxInvW / invRegra.unidades
    for (const un of unidades) {
      const p = un.strings.reduce((s, x) => s + x.potencia_w, 0)
      if (p > pUnMax) erros.push(`inversor ${un.inversor}, unidade ${un.unidade}: ${br(p, 0)} W STC, máximo ${br(pUnMax, 0)} W por unidade`)
    }
  }

  if (erros.length) {
    return impedimento(MOTIVO_OTIMIZADOR.FORA_DA_REGRA,
      `O arranjo não cumpre a ficha do otimizador/inversor: ${erros.join(' · ')}.`,
      { erros, unidades: unidades.map(({ inversor: i, unidade, strings }) => ({ inversor: i, unidade, strings })), fontes })
  }

  // ── 4. Correntes, cabo e proteções do lado CC (D4) ──────────────────────────
  const iOut = pos(otimizador.corrente_max_saida)
  const correnteString = +(FATOR_ISC_NBR16690 * iOut).toFixed(2)
  const fusiveis = unidades.map((un) => ({ ...fusivelDeString({ isc: iOut, stringsParalelo: un.strings.length, fusivelSerieMax: painel.fusivel_serie_max ?? null }), strings: un.strings.length }))
  const piorFusivel = fusiveis.reduce((a, f) => (f.exigido && (!a || f.strings > a.strings) ? f : a), null)
  const pendente = fusiveis.some((f) => f.exigido && f.corrente_a === null)
  const correnteCabo = Math.max(correnteString, ...fusiveis.map((f) => (f.exigido ? (f.corrente_a ?? +(1.5 * iOut).toFixed(2)) : 0)))
  const tempCabo = temperaturaCaboJuntoModulo(tmax, temperaturaCelula(tmax, noct))
  const solar = caboSolarCC(correnteCabo, tempCabo)
  const caboDC = solar ?? (() => { const { disj: _d, ...c } = selecionarCabo(correnteCabo, { tipo: 'cc' }); return c })()
  const dps = selecionarDPS(inversor.tensaoMaxEntrada)

  // ── 5. Lado CA (por inversor) — mesma regra do string ───────────────────────
  const iac = inversor.correnteAcMax
  const protAC = protecaoCoordenada(iac, { condutores: condutoresCarregados(fasesAC) })
  const caboAC = protAC.disjuntor_a === null ? selecionarCabo(iac, { tipo: 'ca' })
    : { secao: String(protAC.cabo_mm2), disj: String(protAC.disjuntor_a), imax: null }

  const strings = unidades.flatMap((un) => un.strings.map((s, i) => ({ inversor: un.inversor, unidade: un.unidade, string: i + 1, ...s })))
  const numPaineis = strings.reduce((s, x) => s + x.modulos, 0)
  const numOt = strings.reduce((s, x) => s + x.otimizadores, 0)
  const tensaoString = invRegra.tensao_string_v

  for (const un of unidades) {
    const rot = invRegra.unidades > 1 ? `Inversor ${un.inversor} · unidade ${un.unidade}` : `Inversor ${un.inversor}`
    v(`${rot}: strings`, { valor: un.strings.map((s) => `${s.otimizadores} ot. / ${s.modulos} mód. / ${br(s.potencia_w, 0)} W`).join(' · '),
      criterio: `${regra.min_otimizadores}–${regra.max_otimizadores} otimizadores e ${regra.min_modulos}–${regra.max_modulos} módulos por string; ≤ ${br(un.limite.w, 0)} W por string (${un.limite.origem === 'permitida' ? `potência permitida com ${un.limite.strings} string(s)` : 'potência máxima por string'})`,
      conforme: true, nota: regra.condicao_diferenca_w ? `Diferença de potência entre strings: ${br(un.limite.diferenca_w, 0)} W (condição da ficha: ≤ ${br(regra.condicao_diferenca_w, 0)} W).` : null })
  }
  v('Tensão da string', { valor: tensaoString ? br(tensaoString, 0) : 'fixada pelo inversor', unidade: tensaoString ? 'V' : null,
    nota: 'Com otimizadores a tensão da string é fixada pelo inversor; a regra de Voc da string comum não se aplica.' })
  v('Corrente de projeto da string', { formula: `${br(FATOR_ISC_NBR16690)} × corrente máx. de saída do otimizador`, calculo: `${br(FATOR_ISC_NBR16690)} × ${br(iOut)}`,
    valor: br(correnteString), unidade: 'A', nota: 'A corrente de saída do otimizador faz o papel do Isc da string (escolha conservadora; a NBR 16690 não trata otimizador).' })
  for (const [i, f] of fusiveis.entries()) {
    const un = unidades[i]
    v(`${invRegra.unidades > 1 ? `Inversor ${un.inversor} · unidade ${un.unidade}` : `Inversor ${un.inversor}`}: proteção de sobrecorrente`, {
      valor: f.exigido ? (f.corrente_a ? `fusível gPV ${f.corrente_a} A` : 'rever arranjo') : (f.exigido === false ? 'dispensada' : '—'),
      criterio: f.motivo, conforme: f.exigido && f.corrente_a === null ? false : null })
  }
  if (solar) {
    v('Cabo solar CC', { formula: 'Iz × fator de temperatura ≥ Ib', calculo: `${br(solar.imax, 0)} A × ${br(solar.fator)} (${br(solar.temperatura_c, 1)} °C) = ${br(solar.iz_corrigida, 1)} A`,
      valor: br(solar.secao), unidade: 'mm²', criterio: `≥ Ib ${br(correnteCabo)} A e mínimo 4 mm²`, conforme: pendente ? null : solar.iz_corrigida >= correnteCabo })
  }
  v('DPS CC', { formula: 'Uc ≥ 1,2 × tensão máx. de entrada do inversor', calculo: `1,2 × ${br(inversor.tensaoMaxEntrada, 0)} = ${br(dps.ucMin, 0)} V`, valor: `${dps.modelo} · ${dps.nivel}` })

  const fasesLabel = fasesAC === 1 ? `1Ø ${tensaoAC}V` : fasesAC === 2 ? `2Ø ${tensaoAC}V` : '3Ø 380V'
  return {
    topologia: 'otimizador',
    temperatura: { tmin, tmax, uf: uf ?? '—', origem: tProj.origem, fonte: tProj.fonte, tmin_origem: tProj.tmin_origem, tmax_origem: tProj.tmax_origem, historico: tProj.historico ?? null },
    sistema: { potenciaCC: +(numPaineis * pmod / 1000).toFixed(2), potenciaCA: +(inversor.potenciaKW * qInv).toFixed(2), fasesAC, tensaoAC, tipoLigacao: tipoLig },
    modulos: { voc, vmpp: pos(painel.vmpp), isc, pmpp: pmod, coefAbs: coef, noct, quantidade: numPaineis },
    inversor: { potencia: inversor.potenciaKW, quantidade: qInv, unidades: invRegra.unidades, tipo: 'otimizador', fasesAC,
      tensao_string_v: tensaoString, tensao_max_entrada_v: inversor.tensaoMaxEntrada, potencia_max_cc_kwp: inversor.potenciaMaxCCkWp },
    otimizador: { marca: otimizador.marca ?? null, modelo: otimizador.modelo, equipamento_id: otimizador.equipamento_id ?? null,
      ligacao, quantidade: numOt, potencia_w: otimizador.potencia_w, corrente_max_saida: iOut, voc_entrada_frio: vocEntrada },
    regra: { coluna: invRegra.coluna, min_otimizadores: regra.min_otimizadores, min_modulos: regra.min_modulos,
      max_otimizadores: regra.max_otimizadores, max_modulos: regra.max_modulos, potencia_max_string_w: regra.potencia_max_string_w,
      permitida: regra.permitida, fontes },
    unidades: unidades.map(({ inversor: i, unidade, strings: s, limite }) => ({ inversor: i, unidade, strings: s, limite })),
    strings,
    resumo: { numPaineis, numStrings: strings.length, numOtimizadores: numOt, tensaoString, correnteString },
    cabos: { dc: { ...caboDC, corrente_minima_a: correnteCabo, pendencias: pendente ? [{ faltando: ['fusível de string padrão'] }] : [] }, ac: caboAC, aterramento: '6' },
    protecoes: { djACamp: caboAC.disj, dps, fusivelString: piorFusivel ? { ...piorFusivel } : null,
      // Um por unidade do inversor (na ordem de `unidades`): a lista de material conta por eles.
      fusiveis: fusiveis.map((f) => ({ exigido: f.exigido, corrente_a: f.corrente_a ?? null, strings: f.strings })) },
    fasesLabel,
    disjLabel: fasesAC === 1 ? '1P' : fasesAC === 2 ? '2P' : '3P',
    iac,
    corrente_ac_origem: 'ficha',
    verificacoes,
    avisos: [
      ...(pos(painel.temp_noct) ? [] : [{ equipamento: 'modulo', equipamento_id: painel.equipamento_id ?? null, campo: 'temp_noct',
        mensagem: `NOCT do módulo não cadastrado — usado ${NOCT_PADRAO_C} °C de referência.` }]),
      // A composição conta ⌈placas ÷ ligação⌉; cada string ímpar na 2/1 pede um otimizador a mais.
      ...(pos(otimizador.quantidade_orcada) !== null && pos(otimizador.quantidade_orcada) !== numOt
        ? [{ equipamento: 'otimizador', equipamento_id: otimizador.equipamento_id ?? null, campo: 'quantidade',
          mensagem: `O orçamento tem ${otimizador.quantidade_orcada} otimizador(es); as strings pedem ${numOt}. Confira a quantidade no orçamento.` }]
        : []),
    ],
  }
}
