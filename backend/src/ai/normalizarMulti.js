/**
 * normalizarMulti.js — P0-INV-01A
 *
 * CAUSA RAIZ (confirmada em INV-CAT-02): o `normalizar()` legado colapsa as
 * variantes de um datasheet em UM único `dados.modelo` + `primeira` variante,
 * e o modal só faz 1 POST. Resultado: 1 PDF de série (MID15/20/25KTL3-X) vira
 * 1 equipamento.
 *
 * `normalizarMulti()` transforma o resultado bruto do provider (que JÁ traz
 * `variantes[]` com `modelo_variante` + campos técnicos) em N itens no schema
 * interno — UM por modelo distinto — preservando os dados técnicos de cada um.
 *
 * PURO: sem I/O, sem dependências externas. Importável por backend e testes.
 */

import { criarSchemaInterno } from './schema.js'
import { normalizarBateria } from './normalizarBateria.js'
import { avaliarFrequencia } from '@fortesolar/fv-shared/engenharia/rede-ca'

/**
 * Frequência a gravar: se a ficha atende 60 Hz (lista "50/60", ou faixa que
 * contém 60), grava 60 — a rede brasileira. Senão, o que veio. Exportada p/ check.
 */
export function frequenciaParaRede(frequencia, faixa) {
  if (frequencia === null || frequencia === undefined || frequencia === '') return frequencia
  const r = avaliarFrequencia({ frequencia_hz: frequencia, faixa_frequencia_hz: faixa ?? null }, 60)
  if (r.status === 'ok') return 60
  return frequencia
}
/**
 * Faixa de frequência lida no lugar da faixa de tensão (Kehua SPI-B X2, SolaX
 * X3-ULT: "45~55Hz/55~65Hz" em `faixa_tensao_rede`). Texto com "Hz", ou só com
 * números entre 40 e 70, é frequência: vai para `faixa_frequencia_hz` e sai da
 * tensão. Exportada p/ check.
 */
export function separarFaixasDaRede(faixaTensao, faixaFrequencia) {
  const t = faixaTensao === null || faixaTensao === undefined ? '' : String(faixaTensao).trim()
  const nums = (t.match(/\d+(?:[.,]\d+)?/g) ?? []).map((x) => Number(x.replace(',', '.')))
  const ehFrequencia = t !== '' && (/hz/i.test(t) || (nums.length > 0 && nums.every((n) => n >= 40 && n <= 70)))
  if (!ehFrequencia) return { faixaTensao, faixaFrequencia }
  const vazia = faixaFrequencia === null || faixaFrequencia === undefined || faixaFrequencia === ''
  return { faixaTensao: null, faixaFrequencia: vazia ? t : faixaFrequencia }
}
import { derivarTopologia, normalizarEntradasPorMppt, gruposDeMpptsDetalhe } from '../equipamentos/inversores/index.js'

/**
 * Mapeia os campos técnicos de uma variante (vocabulário do prompt/IA) para o
 * vocabulário de `especificacoes` usado pelo catálogo (o mesmo que Inversores.jsx
 * renderiza). Só inclui chaves com valor presente.
 */
export function mapearEspecificacoes(v = {}) {
  const esp = {}
  const set = (k, val) => { if (val !== null && val !== undefined && val !== '') esp[k] = val }

  // AC
  // P0-INV-02-MAPPER-FIX: cada campo aceita o nome do CLAUDE e o nome do GEMINI.
  // O Gemini (datasheetGeminiUnificado) sufixa unidades: *_v, *_a, *_pct, _dc_v,
  // _dc_a, _mm, _c, fases_ac. Sem estes aliases, ~13 campos técnicos eram perdidos
  // quando o Gemini vencia. Ordem: claude/curto → variações antigas → gemini.
  set('potencia_kw',           v.potencia_nominal_kw ?? v.potenciaKW ?? v.potencia_kw)
  set('potencia_maxima_kw',    v.potencia_maxima_kw)
  set('potencia_aparente_kva', v.potencia_aparente_kva)
  set('tensao_ac',             v.tensao_ac_nominal ?? v.tensao_ac ?? v.tensao_ac_nominal_v)
  const faixas = separarFaixasDaRede(v.faixa_tensao_rede, v.faixa_frequencia_hz)
  set('faixa_tensao_rede',     faixas.faixaTensao)
  set('fases',                 v.fases ?? v.faseAC ?? v.fases_ac)
  set('tipo_conexao_rede',     v.tipo_conexao_rede)
  // 2026-12-20: ficha "50/60 Hz" lida como 50 — a rede brasileira é 60 Hz.
  set('frequencia_hz',         frequenciaParaRede(v.frequencia_hz, faixas.faixaFrequencia))
  set('faixa_frequencia_hz',   faixas.faixaFrequencia)
  set('corrente_ac_saida',     v.corrente_ac_saida ?? v.correnteACSaida ?? v.corrente_ac_saida_a)
  set('fator_potencia',        v.fator_potencia)
  set('thdi',                  v.thdi ?? v.thdi_pct)
  // DC / MPPT
  set('n_mppts',               v.n_mppts ?? v.nMppts)
  set('strings_por_mppt',      v.strings_por_mppt)
  set('entradas',              v.entradas ?? v.total_entradas_cc)
  set('modulos_por_entrada',   v.modulos_por_entrada)
  set('potencia_max_entrada_cc', v.potencia_max_entrada_cc ?? v.potencia_max_entrada_dc_w ?? v.potencia_max_entrada_dc_kwp)
  set('tensao_max_entrada',    v.tensao_max_entrada ?? v.tensao_max_entrada_dc_v)
  set('tensao_partida',        v.tensao_partida ?? v.tensao_partida_v)
  set('tensao_partida_max',    v.tensao_partida_max)
  set('potencia_modulo_min_w', v.potencia_modulo_min_w)
  set('potencia_modulo_max_w', v.potencia_modulo_max_w)
  set('tensao_nominal_cc',     v.tensao_nominal_cc ?? v.tensao_nominal_dc_v)
  set('tensao_mppt_min',       v.tensao_mppt_min ?? v.tensaoMpptMin ?? v.tensao_mppt_min_v)
  set('tensao_mppt_max',       v.tensao_mppt_max ?? v.tensaoMpptMax ?? v.tensao_mppt_max_v)
  set('faixa_operacao_cc',     v.faixa_operacao_cc)
  set('corrente_max_entrada',  v.corrente_max_entrada ?? v.corrente_max_entrada_dc_a)
  set('corrente_max_por_mppt', v.corrente_max_por_mppt ?? v.corrente_max_por_mppt_a)
  set('corrente_isc_max',      v.corrente_isc_max ?? v.corrente_isc_max_a)
  // Grupos de MPPT (2026-12-14): a leitura "uma linha por MPPT" vira grupos; incoerente → descartada.
  const gm = gruposDeMpptsDetalhe(v.mppts_detalhe, v.n_mppts ?? v.nMppts)
  if (gm) esp.grupos_mppt = gm
  // Eficiência
  set('eficiencia_maxima',     v.eficiencia_maxima ?? v.eficiencia ?? v.eficiencia_maxima_pct)
  set('eficiencia_europeia',   v.eficiencia_europeia ?? v.eficiencia_europeia_pct)
  set('eficiencia_cec',        v.eficiencia_cec ?? v.eficiencia_cec_pct)
  set('eficiencia_mppt',       v.eficiencia_mppt ?? v.eficiencia_mppt_pct)
  // Proteções
  set('grau_protecao_ip',        v.grau_protecao_ip)
  set('protecao_antiilhamento',  v.protecao_antiilhamento)
  set('protecao_sobretensao_dc', v.protecao_sobretensao_dc)
  set('protecao_sobretensao_ac', v.protecao_sobretensao_ac)
  // Físico / geral
  set('temperatura_operacao',  v.temperatura_operacao ?? v.temperatura_operacao_c)
  set('tipo_refrigeracao',     v.tipo_refrigeracao)
  set('comunicacao',           v.comunicacao)
  set('max_por_cabo_tronco',   v.max_por_cabo_tronco)
  set('peso_kg',               v.peso_kg)
  set('dimensoes',             v.dimensoes ?? v.dimensoes_mm)
  set('garantia_anos',         v.garantia_anos)
  set('certificacoes',         v.certificacoes)   // P0-CAT-09 (parser determinístico)
  set('subtipo',               v.subtipo)
  return esp
}

function _limpar(s) {
  if (s == null) return null
  const t = String(s).trim()
  return t === '' ? null : t
}

const _int = (v) => {
  const n = Number(v)
  return v !== null && v !== undefined && v !== '' && Number.isInteger(n) && n > 0 ? n : null
}

/**
 * Lado CC do MICRO: o wizard mede capacidade por `entradas × modulos_por_entrada`
 * e, sem os dois, diz "cadastro incompleto". A leitura antiga só trazia MPPTs.
 *
 * - Com `entradas` divisível pelos MPPTs, elas se repartem por igual
 *   (BDM-2500: 6 entradas em 3 MPPTs → 2/2/2).
 * - Sem `entradas`, soma-se o que cada MPPT declara.
 * - Um módulo por entrada só é inferido quando dois em série não caberiam: entrada
 *   de até 65 V com módulo de 72/144 células ou similar. Vai marcado como inferido.
 *
 * Nada é sobrescrito: o que o documento declara vence. Devolve os campos inferidos.
 */
export function completarEntradasDoMicro(esp) {
  const inferidos = {}
  const nMppt = _int(esp.n_mppts)
  const total = _int(esp.entradas)
  if (total !== null) {
    const soma = Array.isArray(esp.entradas_por_mppt)
      ? esp.entradas_por_mppt.reduce((a, b) => a + (_int(b) ?? 0), 0) : null
    if (soma !== total && nMppt !== null && total % nMppt === 0) {
      esp.entradas_por_mppt = Array(nMppt).fill(total / nMppt)
      inferidos.entradas_por_mppt = 'inferido_alta'
    }
  } else if (Array.isArray(esp.entradas_por_mppt) && esp.entradas_por_mppt.length === nMppt) {
    const soma = esp.entradas_por_mppt.reduce((a, b) => a + (_int(b) ?? 0), 0)
    if (soma > 0) {
      esp.entradas = soma
      inferidos.entradas = 'inferido_media'
    }
  }
  const vmax = _num(esp.tensao_max_entrada)
  if (_int(esp.modulos_por_entrada) === null && vmax !== null && vmax > 0 && vmax <= 65) {
    esp.modulos_por_entrada = 1
    inferidos.modulos_por_entrada = 'inferido_alta'
  }
  return inferidos
}

const SUFIXO_TENSAO = /\s*[([]?\s*(\d{3})\s*V(?:ca|ac)?\s*[)\]]?\s*$/i
const _num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null }

/**
 * Mesmo equipamento listado uma vez por tensão de rede ("HMS-2250DW-4T (208V)",
 * "(220V)"…) é UM cadastro. Só une quando o nome difere apenas na tensão e a
 * potência e os MPPTs são iguais. A corrente CA fica a MAIOR (menor tensão), que
 * é a que dimensiona cabo e disjuntor.
 */
export function unificarTensoes(itens) {
  const grupos = new Map()
  for (const it of itens) {
    const m = SUFIXO_TENSAO.exec(it.modelo || '')
    const base = m ? it.modelo.slice(0, m.index).trim() : null
    const e = it.especificacoes || {}
    const chave = base ? `${(it.fabricante || '').toLowerCase()}::${base.toLowerCase()}::${e.potencia_kw ?? ''}::${e.n_mppts ?? ''}` : it
    if (!grupos.has(chave)) grupos.set(chave, { base, membros: [] })
    grupos.get(chave).membros.push({ it, tensao: m ? m[1] : null })
  }
  return [...grupos.values()].map(({ base, membros }) => {
    if (!base || membros.length < 2) return membros[0].it
    const especificacoes = {}
    for (const { it } of membros) {
      for (const [k, v] of Object.entries(it.especificacoes || {})) {
        if (especificacoes[k] === undefined || especificacoes[k] === null) especificacoes[k] = v
      }
    }
    const tensoes = [...new Set(membros.map((x) => x.tensao))].sort()
    especificacoes.tensao_ac = tensoes.join('/')
    const correntes = membros.map((x) => _num(x.it.especificacoes?.corrente_ac_saida)).filter((n) => n !== null && n > 0)
    if (correntes.length) especificacoes.corrente_ac_saida = Math.max(...correntes)
    return { ...membros[0].it, modelo: base, especificacoes }
  })
}

/**
 * Converte o resultado bruto em N itens do schema interno (1 por modelo distinto).
 *
 * @param {Object} raw { fabricante, modelo, tipo, subtipo, variantes:[...] }
 * @returns {Array<{fabricante,modelo,tipo,especificacoes,_meta}>}
 */
const _primeiro = (o, nomes) => {
  for (const n of nomes) { const v = o?.[n]; if (v !== null && v !== undefined && v !== '') return v }
  return null
}

/** Vocabulário do módulo (prompt Gemini/Claude) → `especificacoes` do catálogo. */
const MODULO_VARIANTE = {
  potencia_wp: ['potencia_wp', 'potencia_w', 'potenciaW', 'pmax_w', 'pmax'],
  voc: ['voc', 'voc_v'],
  vmp: ['vmp', 'vmpp', 'vmpp_v', 'vmp_v'],
  isc: ['isc', 'isc_a'],
  imp: ['imp', 'impp', 'impp_a', 'imp_a'],
  eficiencia: ['eficiencia', 'eficiencia_pct'],
}
const MODULO_FAMILIA = {
  coef_temp_pmax: ['coef_temp_pmax', 'coef_temp_pmax_pct_c'],
  coef_temp_voc: ['coef_temp_voc', 'coef_temp_voc_pct_c'],
  coef_temp_isc: ['coef_temp_isc', 'coef_temp_isc_pct_c'],
  noct: ['noct', 'noct_c', 'temp_noct'],
  tensao_max_sistema: ['tensao_max_sistema', 'tensao_max_sistema_v'],
  fusivel_serie_max: ['fusivel_serie_max', 'fusivel_serie_max_a'],
  num_celulas: ['num_celulas', 'numero_celulas', 'celulas'],
  tipo_celula: ['tipo_celula'],
  peso_kg: ['peso_kg'],
  dimensoes: ['dimensoes', 'dimensoes_mm'],
  garantia_produto_anos: ['garantia_produto_anos'],
  garantia_performance_anos: ['garantia_performance_anos'],
}

function _mapear(origem, mapa) {
  const esp = {}
  for (const [k, nomes] of Object.entries(mapa)) {
    const v = _primeiro(origem, nomes)
    if (v !== null) esp[k] = v
  }
  return esp
}

/**
 * Ficha de módulo → 1 item por potência. O que vem no cabeçalho (coeficientes,
 * NOCT, mecânica) vale para todas; o que a variante declara vence o cabeçalho.
 * Com mais de uma potência, o modelo ganha o sufixo "<P>W" para distinguir.
 */
export function normalizarModulo(raw = {}) {
  const fabricante = _limpar(raw.fabricante)
  const modelo = _limpar(raw.modelo)
  const cabecalho = { ...(raw.cabecalho || {}) }
  const familia = { ..._mapear(cabecalho, MODULO_FAMILIA), ..._mapear(cabecalho, MODULO_VARIANTE) }
  const variantes = (Array.isArray(raw.variantes) ? raw.variantes : []).filter((v) => v && typeof v === 'object')
  if (!variantes.length) {
    return [criarSchemaInterno({ fabricante, modelo, tipo: 'modulo', especificacoes: familia, _meta: { multi: false } })]
  }
  const vistos = new Set()
  const itens = []
  // Nome "próprio" só vale se distinguir a potência. A IA às vezes repete o nome da
  // família em todas as colunas (Trina NEG21C.20: 6 potências, mesmo nome) — sem
  // isso, 5 das 6 potências eram descartadas como repetidas.
  const nomesProprios = variantes.map((v) => (_limpar(v.modelo_variante) || _limpar(v.modelo) || '').toLowerCase())
  const repetido = (n) => n && nomesProprios.filter((x) => x === n.toLowerCase()).length > 1
  for (const v of variantes) {
    const especificacoes = { ...familia, ..._mapear(v, MODULO_FAMILIA), ..._mapear(v, MODULO_VARIANTE) }
    const p = Number(especificacoes.potencia_wp)
    const declarado = _limpar(v.modelo_variante) || _limpar(v.modelo)
    const proprio = repetido(declarado) ? null : declarado
    const nome = proprio || (variantes.length > 1 && Number.isFinite(p) && p > 0 ? `${modelo ?? ''} ${p}W`.trim() : modelo)
    if (!nome || vistos.has(nome.toLowerCase())) continue
    vistos.add(nome.toLowerCase())
    itens.push(criarSchemaInterno({ fabricante, modelo: nome, tipo: 'modulo', especificacoes, _meta: { multi: variantes.length > 1 } }))
  }
  return itens
}

export function normalizarMulti(raw = {}) {
  const fabricante = _limpar(raw.fabricante)
  const tipo = _limpar(raw.tipo) || 'inversor'
  const variantes = Array.isArray(raw.variantes) ? raw.variantes : []

  // Módulo: a ficha é de FAMÍLIA — uma variante por potência, e os coeficientes
  // de temperatura/NOCT valem para todas (vêm no cabeçalho). 1 item por potência.
  if (tipo === 'modulo') return normalizarModulo({ ...raw, fabricante })

  if (tipo === 'bateria') return normalizarBateria({ ...raw, fabricante })

  // Outro não-inversor: 1 equipamento (variantes = potências, não modelos).
  if (tipo !== 'inversor') {
    return [criarSchemaInterno({
      fabricante, modelo: _limpar(raw.modelo), tipo,
      especificacoes: variantes[0] ? mapearEspecificacoes(variantes[0]) : {},
      _meta: { multi: false },
    })]
  }

  // Inversor: 1 item por modelo distinto (dedup intra-PDF por fabricante+modelo).
  const itens = []
  const vistos = new Set()
  for (const v of variantes) {
    const modelo = _limpar(v.modelo_variante) || _limpar(v.modelo) || _limpar(raw.modelo)
    if (!modelo) continue
    const chave = `${(fabricante || '').toLowerCase()}::${modelo.toLowerCase()}`
    if (vistos.has(chave)) continue
    vistos.add(chave)
    const especificacoes = mapearEspecificacoes({ subtipo: raw.subtipo, ...v })
    // P1-INV-TOPOLOGY-01: persiste o lado CC canônico (derivado de strings/contexto).
    const ctx = { fabricante, modelo, subtipo: raw.subtipo }
    const entradas = normalizarEntradasPorMppt(especificacoes)
    if (entradas) especificacoes.entradas_por_mppt = entradas
    especificacoes.tipo_topologia = derivarTopologia(especificacoes, ctx)
    const inferidos = especificacoes.tipo_topologia === 'MICRO' ? completarEntradasDoMicro(especificacoes) : {}
    itens.push(criarSchemaInterno({
      fabricante,
      modelo,
      tipo,
      especificacoes,
      // P1-INV-MATRIX-01: proveniência por campo (encontrado|inferido) p/ Assistida.
      _meta: { multi: true, modelo_variante: !!v.modelo_variante, status: (v._status || Object.keys(inferidos).length) ? { ...inferidos, ...(v._status || {}) } : null },
    }))
  }

  // Fallback: nenhuma variante com modelo → usa o modelo de topo (1 item).
  if (itens.length === 0 && _limpar(raw.modelo)) {
    itens.push(criarSchemaInterno({
      fabricante, modelo: _limpar(raw.modelo), tipo,
      especificacoes: variantes[0] ? mapearEspecificacoes(variantes[0]) : {},
      _meta: { multi: false },
    }))
  }

  return unificarTensoes(itens)
}
