/**
 * arranjoDaOpcao.js — FV-ORC-001 (a)
 *
 * O que a proposta precisa dizer ao cliente sobre o arranjo de UMA opção:
 * o(s) inversor(es) comportam aquela quantidade de placas dentro dos limites
 * do fabricante. Puro — sem Mongoose, sem I/O, sem PDF.
 *
 * Dois níveis, e a escolha entre eles é honesta, não cosmética:
 *
 *   detalhado  → os blocos (MPPT → strings, ou ramal → micros) vêm da topologia
 *                GRAVADA e fecham com o total de placas do projeto. Só aí o
 *                diagrama simplificado é desenhado.
 *   resumo     → sempre presente. "Arranjo com N inversor(es) de X kW e Y placas
 *                — Z% de utilização da capacidade do inversor." Quando a
 *                topologia gravada não fecha (multi-inversor string, topologia
 *                não salva), o PDF mostra só isto — nunca um diagrama inventado.
 *
 * Fontes (nenhuma é recalculada aqui):
 *   placas/potência CC   → calcularTotaisProjeto (arranjos[])
 *   inversores/qtd       → composicaoDoProjeto (micros[] manda na quantidade)
 *   MPPT/strings         → engenharia_eletrica.arranjo.mppts[] (fonte do Core)
 *   validação string     → engenharia_eletrica.compatibilidade.compativel
 *   micros/ramais        → arranjos[].configuracao_eletrica.micros[]
 *   CC/CA                → classificarOversizing (fv-shared, canônico)
 */
import { calcularTotaisProjeto, composicaoDoProjeto, normalizarArranjos } from '../../services/arranjosService.js'
import { classificarOversizing, STATUS_OVERSIZING } from '@fortesolar/fv-shared/engenharia/classificacao-oversizing'

const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const br = (n, casas = 2) => Number(n).toFixed(casas).replace('.', ',')

export const NIVEL = Object.freeze({ DETALHADO: 'detalhado', RESUMO: 'resumo' })
export const VALIDACAO = Object.freeze({ OK: 'ok', ALERTA: 'alerta', FALHA: 'falha', NAO_AVALIADA: 'nao_avaliada' })

/** Blocos MPPT → strings a partir de `engenharia_eletrica.arranjo.mppts[]`. */
export function blocosString(mppts) {
  if (!Array.isArray(mppts) || mppts.length === 0) return null
  const blocos = []
  for (const [i, m] of mppts.entries()) {
    let strings = []
    // Topologia real por entrada, quando existe; senão a contagem resumida.
    const porEntrada = (m?.entradas ?? []).flatMap((e) => (e?.strings ?? []).map((s) => num(s?.modulos)))
    if (porEntrada.length > 0) strings = porEntrada
    else {
      const n = num(m?.strings_paralelo)
      const mps = num(m?.modulos_por_string)
      if (n !== null && mps !== null) strings = Array.from({ length: n }, () => mps)
    }
    strings = strings.filter((x) => x !== null && x > 0)
    if (strings.length === 0) continue
    blocos.push({
      rotulo: `MPPT ${num(m?.mppt) ?? i + 1}`,
      strings,
      modulos: strings.reduce((a, b) => a + b, 0),
    })
  }
  return blocos.length > 0 ? blocos : null
}

/**
 * Ramais de micro a partir de `configuracao_eletrica.micros[]`. Cada ramal
 * guarda ÍNDICES (1..N) em `distribuicao`; sem ramais gravados, cada modelo
 * vira um bloco único.
 */
export function blocosMicro(micros) {
  if (!Array.isArray(micros) || micros.length === 0) return null
  const blocos = []
  let falha = null
  for (const m of micros) {
    const dist = (m?.distribuicao ?? []).map(num)
    const cap = num(m?.entradas_por_micro) !== null && num(m?.modulos_por_entrada) !== null
      ? num(m.entradas_por_micro) * num(m.modulos_por_entrada) : null
    if (dist.length === 0 || dist.some((x) => x === null)) return { blocos: null, falha: null }
    if (cap !== null && dist.some((x) => x > cap)) {
      falha = `${m?.modelo ?? 'Micro'}: um micro recebe mais placas que suas ${cap} entradas.`
    }
    const ramais = Array.isArray(m?.arranjos) && m.arranjos.length > 0 ? m.arranjos : null
    if (ramais) {
      for (const r of ramais) {
        const idx = (r?.micros ?? []).map(num).filter((x) => x !== null && x >= 1 && x <= dist.length)
        if (idx.length === 0) continue
        blocos.push({
          rotulo: `Ramal ${blocos.length + 1}`, fase: r?.fase ?? null, modelo: m?.modelo ?? null,
          micros: idx.length, modulos: idx.reduce((a, k) => a + dist[k - 1], 0),
        })
      }
    } else {
      blocos.push({
        rotulo: m?.modelo ?? `Grupo ${blocos.length + 1}`, fase: null, modelo: m?.modelo ?? null,
        micros: dist.length, modulos: dist.reduce((a, b) => a + b, 0),
      })
    }
  }
  return { blocos: blocos.length > 0 ? blocos : null, falha }
}

function frasesInversores(inversores) {
  return inversores.map((i) => {
    const q = num(i.quantidade) ?? 1
    const kw = num(i.potencia_kw)
    const nome = [i.marca, i.modelo].filter(Boolean).join(' ')
    return `${q} × ${nome || 'inversor'}${kw !== null ? ` (${br(kw)} kW)` : ''}`
  }).join(' + ')
}

/**
 * @param {object} projeto  ProjetoFV lean.
 * @returns {{
 *   topologia: string|null, nivel: 'detalhado'|'resumo',
 *   total_modulos: number, potencia_cc_kwp: number|null, potencia_ca_kw: number|null,
 *   utilizacao_pct: number|null, oversizing: {status, fator}|null,
 *   inversores: Array, blocos: Array|null,
 *   validacao: {status, texto}, resumo: string
 * }}
 */
/** Sem os arranjos existentes/congelados — se sobrar algum arranjo novo. */
export function soONovo(projeto) {
  const lista = Array.isArray(projeto?.arranjos) ? projeto.arranjos : []
  const novos = lista.filter((a) => !(a?.tipo === 'existente' || a?.somente_leitura === true))
  return novos.length && novos.length < lista.length ? { ...projeto, arranjos: novos } : projeto
}

export function arranjoDaOpcao(projetoInteiro) {
  // Ampliação: proposta e contrato descrevem o que é VENDIDO — o sistema
  // existente fica de fora (a homologação soma os dois por conta própria).
  const projeto = soONovo(projetoInteiro)
  const totais = calcularTotaisProjeto(projeto)
  const comp = composicaoDoProjeto(projeto)
  const arranjos = normalizarArranjos(projeto)
  const topologia = comp.topologia
  const totalModulos = totais.n_modulos_total || comp.total_modulos || 0
  const cc = num(totais.potencia_total_kwp)

  // CA pela composição: em micro, `micros[].quantidade` corrige a quantidade.
  let ca = 0
  for (const i of comp.inversores) {
    const kw = num(i.potencia_kw)
    if (kw === null) { ca = null; break }
    ca += kw * (num(i.quantidade) ?? 1)
  }
  if (ca !== null) ca = ca > 0 ? Number(ca.toFixed(3)) : null

  const o = classificarOversizing({ potenciaCcKwp: cc, potenciaCaKw: ca })
  const utilizacao = o.fator !== null ? Math.round(o.fator * 100) : null

  let blocos = null
  let porInversor = 1
  let validacao = { status: VALIDACAO.NAO_AVALIADA, texto: 'Compatibilidade elétrica ainda não validada no projeto.' }

  if (topologia === 'otimizador') {
    // MPPTs gravados antes da troca de topologia não descrevem este sistema:
    // nem diagrama, nem "ok" herdado da validação de string comum.
    validacao = { status: VALIDACAO.NAO_AVALIADA, texto: 'A distribuição das strings com otimizadores é definida no projeto executivo.' }
  } else if (topologia === 'micro') {
    const micros = arranjos.flatMap((a) => a?.configuracao_eletrica?.micros ?? [])
    const r = blocosMicro(micros)
    if (r?.blocos) {
      const soma = r.blocos.reduce((a, b) => a + b.modulos, 0)
      if (soma === totalModulos) blocos = r.blocos
      if (r.falha) validacao = { status: VALIDACAO.FALHA, texto: r.falha }
      else if (soma === totalModulos) {
        validacao = { status: VALIDACAO.OK, texto: `Todas as ${totalModulos} placas ligadas às entradas dos microinversores, dentro do limite de entradas do fabricante.` }
      } else {
        validacao = { status: VALIDACAO.ALERTA, texto: `A distribuição gravada soma ${soma} placas; o kit tem ${totalModulos}.` }
      }
    }
  } else {
    const ee = projeto?.engenharia_eletrica
    const b = blocosString(ee?.arranjo?.mppts)
    const soma = b ? b.reduce((a, x) => a + x.modulos, 0) : null
    // Diagrama só quando a topologia gravada descreve o kit INTEIRO: um
    // inversor, ou N inversores do MESMO modelo com a mesma topologia cada.
    const unicoModelo = comp.inversores.length === 1
    const qtd = unicoModelo ? (num(comp.inversores[0].quantidade) ?? 1) : null
    if (b && qtd !== null && soma * qtd === totalModulos) {
      blocos = b
      porInversor = qtd
    }
    const fecha = blocos !== null
    const c = ee?.compatibilidade?.compativel
    if (c === true && (fecha || !b)) {
      validacao = { status: VALIDACAO.OK, texto: 'Tensão, faixa de MPPT e corrente das strings dentro dos limites do fabricante.' }
    } else if (c === false) {
      validacao = { status: VALIDACAO.FALHA, texto: 'A última validação elétrica do projeto apontou incompatibilidade.' }
    } else if (b && !fecha) {
      validacao = { status: VALIDACAO.ALERTA, texto: `A topologia gravada soma ${soma} placas; o kit tem ${totalModulos}.` }
    }
  }

  // CC/CA acima do teto do sistema prevalece sobre qualquer "ok".
  if (o.status === STATUS_OVERSIZING.INCOMPATIVEL) {
    validacao = { status: VALIDACAO.FALHA, texto: o.motivo }
  }

  const invTxt = comp.inversores.length > 0 ? frasesInversores(comp.inversores) : 'inversor não definido'
  const util = utilizacao !== null ? ` — ${utilizacao}% de utilização da capacidade do inversor` : ''
  const resumo = `Arranjo com ${invTxt} e ${totalModulos} placa${totalModulos === 1 ? '' : 's'}`
    + `${cc !== null ? ` (${br(cc)} kWp)` : ''}${util}.`

  return {
    topologia,
    nivel: blocos ? NIVEL.DETALHADO : NIVEL.RESUMO,
    total_modulos: totalModulos,
    potencia_cc_kwp: cc,
    potencia_ca_kw: ca,
    utilizacao_pct: utilizacao,
    oversizing: o.fator !== null ? { status: o.status, fator: o.fator } : null,
    inversores: comp.inversores,
    otimizadores: comp.otimizadores,
    blocos,
    // String: os blocos descrevem UM inversor, repetido `por_inversor` vezes.
    por_inversor: porInversor,
    validacao,
    resumo,
  }
}

export default arranjoDaOpcao
