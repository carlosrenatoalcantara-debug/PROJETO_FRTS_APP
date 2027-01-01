/**
 * safira.js — regras puras da Safira (sem banco, sem rede).
 *
 * A Safira procura a ficha técnica de módulos, inversores e baterias com campo essencial
 * faltando, compara com o cadastro e monta propostas. Quem grava é o operador,
 * ao aprovar. Os valores vêm SEMPRE de um documento (PDF) lido pelo pipeline do
 * catálogo — nunca da resposta de uma IA.
 */
import {
  compararComFicha, lacunasDoEquipamento, SITUACAO, CAMPOS_COBERTOS_POR_GRUPOS, ehMicro,
} from '@fortesolar/fv-shared/equipamentos/comparacao-ficha'
import { obterCamposEditaveis } from '@fortesolar/fv-shared/ai/campos-equipamento'
import { foraDoSistemaDaRede } from '@fortesolar/fv-shared/engenharia/rede-ca'
import { gruposDoTexto, validarGruposMppt, conferirCorrenteTotal, SITUACAO_TOTAL, mpptsDosGrupos, gruposDoLegado, topologiaUsaGrupos, LIMITES_GRUPOS } from '../../equipamentos/inversores/index.js'
import { STATUS_PROPOSTA } from '../../models/Safira.js'
import { fabricanteAusente, chaveModelo, modeloLV } from '../equipamento/identidade.js'

export const TIPOS_SAFIRA = Object.freeze(['modulo', 'inversor', 'bateria'])
export const LIMITE_POR_RODADA = 15
/**
 * Sistema de tensão da região do catálogo (RN/COSERN: 220/380 V). Inversor que só
 * serve a outro sistema (trifásico 127/220) vai para o fim da fila (2026-12-31).
 * SAFIRA_SISTEMA_REDE troca ('127/220'); 'nenhum' desliga.
 */
export const SISTEMA_REDE_REGIAO = (() => {
  const v = String(process.env.SAFIRA_SISTEMA_REDE ?? '').trim()
  return v === 'nenhum' ? null : (v === '127/220' || v === '220/380' ? v : '220/380')
})()
export const REPESQUISA_DIAS = 30
export const ESPERA_ERRO_HORAS = 6

/**
 * O Gemini respondeu nesta busca? Antes de 2027-01-01 a mensagem listava o
 * Gemini mesmo quando ele falhava (cota/faturamento): essas contam como "não".
 */
export const INICIO_MARCA_SEM_RESPOSTA = Date.parse('2027-01-01T00:00:00Z')
export function geminiProcurou(u) {
  // A lista gravada na proposta vale mais que a mensagem (que às vezes nem cita quem procurou).
  const msg = Array.isArray(u?.buscadores) && u.buscadores.length ? u.buscadores.join(' + ') : String(u?.mensagem ?? '')
  if (!/gemini(?! \(sem resposta\))/i.test(msg)) return false
  const quando = Date.parse(u?.criada_em ?? '')
  return !(Number.isFinite(quando) && quando < INICIO_MARCA_SEM_RESPOSTA)
}

/**
 * Quanto esperar para pesquisar de novo depois da última proposta (ms).
 * Erro (busca fora do ar) volta em 6 h. "Sem ficha" de uma busca que NÃO passou
 * pelo Gemini (cota grátis esgotada ou sem chave na época, só a busca comum)
 * também volta em 6 h quando o Gemini está disponível agora (2026-12-31: os
 * equipamentos dos projetos ficaram 30 dias parados depois de buscas sem ele).
 * Cada tentativa seguida sem resultado dobra a espera (`u.tentativas`; erro até
 * 24 h, sem ficha até 30 dias): senão os mesmos ocupam todas as rodadas.
 */
export function esperaDaUltima(u, { geminiDisponivel = false } = {}) {
  const n = Number.isInteger(u?.tentativas) && u.tentativas > 1 ? Math.min(u.tentativas, 10) : 1
  const crescente = ESPERA_ERRO_HORAS * 3600000 * 2 ** (n - 1)
  if (u?.status === STATUS_PROPOSTA.ERRO) return Math.min(crescente, 24 * 3600000)
  if (u?.status === STATUS_PROPOSTA.SEM_FICHA && geminiDisponivel && !geminiProcurou(u)) return Math.min(crescente, REPESQUISA_DIAS * 86400000)
  return REPESQUISA_DIAS * 86400000
}

/** Propostas que ainda esperam alguém: não se pesquisa de novo por cima. */
const AGUARDANDO = new Set([STATUS_PROPOSTA.PENDENTE, STATUS_PROPOSTA.ESCOLHER_MODELO])

/** Campos de identidade (fora de `especificacoes`): vão para o formulário da concessionária. */
export const CAMPOS_IDENTIDADE = Object.freeze({ fabricante: 'Fabricante', modelo: 'Modelo' })

/** Campos do inversor que o motor lê como um número só. */
const CAMPOS_SO_NUMERO = Object.freeze(['potencia_kw', 'corrente_ac_saida', 'n_mppts', 'tensao_max_entrada',
  'tensao_mppt_min', 'tensao_mppt_max', 'corrente_max_por_mppt', 'corrente_isc_max', 'corrente_max_entrada'])
const num = (v) => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) && n !== 0 ? n : null }
const SEVERAS = new Set(['critico', 'alto'])

/**
 * Valores PREENCHIDOS que não fecham com a física (auditoria do AE + regras
 * próprias). Viram motivo para ir à ficha conferir — nunca são trocados sem ela.
 *   • inversor: potência máxima fora de 0,9–3× a nominal (ex.: 2000 "kW" em
 *     micro de 2 kW = W gravado como kW); Iac fora de 0,85–1,5× P/V;
 *   • módulo: Vmp ≥ Voc, Imp ≥ Isc, Vmp×Imp longe da potência, coef. Voc fora de −0,6…0;
 *   • bateria: V × Ah longe da capacidade, faixa de tensão invertida, potência acima do que V × A dá;
 *   • alertas críticos/altos do motor de qualidade do catálogo (campo apontado).
 * @returns {Array<{campo: string, motivo: string}>}
 */
export function valoresSuspeitos(eq) {
  const e = eq?.especificacoes || {}
  const out = []
  const add = (campo, motivo) => { if (!out.some((x) => x.campo === campo)) out.push({ campo, motivo }) }
  if (eq?.tipo === 'inversor') {
    // Texto onde o motor exige número ("32A/18A"): ele lê como vazio e bloqueia (2026-12-19).
    for (const k of CAMPOS_SO_NUMERO) {
      const v = e[k]
      if (typeof v === 'string' && v.trim() && !/^-?\d+(?:[.,]\d+)?$/.test(v.trim())) {
        add(k, `"${v}" está escrito como texto: o cálculo não lê. Informe o número (por MPPT diferente: "MPPTs (grupos)")`)
      }
    }
    const p = num(e.potencia_kw); const pmax = num(e.potencia_maxima_kw); const iac = num(e.corrente_ac_saida)
    if (p && pmax && (pmax > p * 3 || pmax < p * 0.9)) add('potencia_maxima_kw', `potência máxima ${pmax} kW não combina com a nominal ${p} kW`)
    if (p && iac) {
      const fases = num(e.fases) === 3 ? 3 : 1
      // Modelo "LV" trifásico é de rede 127/220 V: 220 já é a tensão de linha (Deye SUN-20K-G04P3-EU-CM2-LV, 52,5 A).
      const lv = fases === 3 && modeloLV(eq.modelo)
      let v = lv ? (num(e.tensao_ac) ?? 220) : num(e.tensao_ac) ?? (fases === 3 ? 380 : 220)
      // Trifásico "220" = fase-neutro da rede 220/380 (caso Huawei 50KTL-M0, 76 A): linha = 220·√3.
      if (fases === 3 && !lv && v < 300) v = Math.round(v * Math.sqrt(3))
      const esperada = (p * 1000) / (fases === 3 ? Math.sqrt(3) * v : v)
      const r = iac / esperada
      if (r < 0.85 || r > 1.5) add('corrente_ac_saida', `corrente CA ${iac} A; ${p} kW em ${v} V dá ~${esperada.toFixed(1)} A`)
    }
    // Modelo "LV" (2026-12-31, Deye SUN-20K-G02-LV): costuma ser a versão de rede 127/220 V
    // (ou de bateria de baixa tensão, no híbrido). Sem tensão de rede, ou com 380 V, a Safira
    // confere na ficha — senão o inversor passa no RN (220/380) sem ninguém ver.
    if (modeloLV(eq.modelo) && num(e.fases) !== 1) {
      const tensoes = String(e.tensao_ac ?? '').match(/\d+(?:[.,]\d+)?/g)?.map((x) => num(x)).filter((x) => x >= 100) ?? []
      if (!tensoes.length) add('tensao_ac', 'modelo "LV" costuma ser a versão de rede 127/220 V (ou de bateria de baixa tensão); o cadastro não diz a tensão de rede — confira na ficha')
      else if (tensoes.some((x) => x >= 342)) add('tensao_ac', `modelo "LV" com ${e.tensao_ac} V no cadastro: "LV" costuma ser a versão de rede 127/220 V — confira na ficha`)
    }
    const ent = listaEntradas(e.entradas_por_mppt)
    const n = num(e.n_mppts)
    if (ent && ent.some((x) => !Number.isInteger(x) || x < 1 || x > 8)) add('entradas_por_mppt', `entradas por MPPT ${ent.join('/')} fora do possível (1 a 8 por MPPT)`)
    else if (ent && n && ent.length > 1 && ent.length !== n) add('entradas_por_mppt', `${ent.length} valores de entradas para ${n} MPPT(s)`)
    // Corrente total × por MPPT (2026-12-13): o total fica entre o maior MPPT e a soma de todos.
    // "25/12.5" = MPPTs diferentes (soma 37,5); um valor só vale para cada MPPT (× nº de MPPTs).
    const porMppt = String(e.corrente_max_por_mppt ?? '').split(/[\/;,]/).map((x) => num(String(x).replace(',', '.'))).filter((x) => x > 0)
    const total = num(e.corrente_max_entrada)
    const nm = num(e.n_mppts) || num(e.entradas)
    const fmtA = (x) => String(Math.round(x * 10) / 10).replace('.', ',')
    // Com grupos de MPPT (2026-12-14) a soma é a real, MPPT a MPPT — sem supor MPPTs iguais.
    const vg = Array.isArray(e.grupos_mppt) ? validarGruposMppt(e.grupos_mppt) : null
    if (total && vg?.ok) {
      const c = conferirCorrenteTotal(vg.grupos, total)
      if (c.situacao === SITUACAO_TOTAL.MENOR_QUE_UM_MPPT) add('corrente_max_entrada', `corrente total ${fmtA(total)} A menor que a de um MPPT (${fmtA(c.maior)} A)`)
      else if (c.situacao === SITUACAO_TOTAL.IGUAL_A_UM_MPPT) add('corrente_max_entrada', `corrente total ${fmtA(total)} A igual à de um MPPT com ${num(e.n_mppts) ?? 'vários'} MPPTs — parece o valor por MPPT, não o total`)
      else if (c.situacao === SITUACAO_TOTAL.MAIOR_QUE_SOMA) add('corrente_max_entrada', `corrente total ${fmtA(total)} A maior que a soma dos MPPTs (${fmtA(c.soma)} A)`)
      for (const a of vg.avisos.filter((x) => /menor que a corrente/.test(x))) add('grupos_mppt', a)
    }
    // MPPT sem corrente/Isc próprio (grupos, 2026-12-14): o motor confere contra o do
    // maior MPPT — a Safira vai à ficha buscar o valor de cada um.
    if (vg?.ok) {
      const linhas = mpptsDosGrupos(vg.grupos)
      const semC = linhas.map((l, i) => (l.corrente_max == null ? i + 1 : null)).filter(Boolean)
      const semI = linhas.map((l, i) => (l.isc_max == null ? i + 1 : null)).filter(Boolean)
      const partes = [
        semC.length ? `corrente máx. do(s) MPPT ${semC.join(', ')}` : null,
        semI.length ? `Isc máx. do(s) MPPT ${semI.join(', ')}` : null,
      ].filter(Boolean)
      if (partes.length) add('grupos_mppt', `o cadastro não declara ${partes.join(' nem ')}`)
    }
    if (!vg?.ok && total && porMppt.length) {
      const maior = Math.max(...porMppt)
      const soma = porMppt.length > 1 ? porMppt.reduce((a, x) => a + x, 0) : (nm ? maior * nm : null)
      const fmt = (x) => String(Math.round(x * 10) / 10).replace('.', ',')
      if (total < maior * 0.99) add('corrente_max_entrada', `corrente total ${fmt(total)} A menor que a de um MPPT (${fmt(maior)} A)`)
      else if ((nm > 1 || porMppt.length > 1) && Math.abs(total - maior) < 0.01) add('corrente_max_entrada', `corrente total ${fmt(total)} A igual à de um MPPT com ${nm || porMppt.length} MPPTs — parece o valor por MPPT, não a soma`)
      else if (soma && total > soma * 1.01) add('corrente_max_entrada', `corrente total ${fmt(total)} A maior que a soma dos MPPTs (${porMppt.length > 1 ? porMppt.map(fmt).join(' + ') : `${fmt(maior)} × ${nm}`} = ${fmt(soma)} A)`)
    }
  }
  if (eq?.tipo === 'modulo') {
    const voc = num(e.voc); const vmp = num(e.vmp); const isc = num(e.isc); const imp = num(e.imp); const wp = num(e.potencia_wp)
    const coef = num(e.coef_temp_voc)
    if (voc && vmp && vmp >= voc) add('vmp', `Vmp ${vmp} V não pode ser ≥ Voc ${voc} V`)
    if (isc && imp && imp >= isc) add('imp', `Imp ${imp} A não pode ser ≥ Isc ${isc} A`)
    if (wp && vmp && imp && Math.abs(vmp * imp / wp - 1) > 0.1) add('potencia_wp', `Vmp × Imp = ${(vmp * imp).toFixed(0)} W, cadastro diz ${wp} Wp`)
    if (coef !== null && (coef > 0 || coef < -0.6)) add('coef_temp_voc', `coef. Voc ${coef} %/°C fora da faixa (−0,6…0)`)
  }
  if (eq?.tipo === 'bateria') for (const s of suspeitosDaBateria(e)) add(s.campo, s.motivo)
  for (const a of eq?.qualidade?.alertas ?? []) {
    // Só dado técnico; marca/modelo têm regra própria (camposDeIdentidade, padronização de marca).
    if (SEVERAS.has(a?.severidade) && a?.campo && !CAMPOS_IDENTIDADE[a.campo]) add(a.campo, a.mensagem || a.descricao || a.codigo || 'alerta do motor de qualidade')
  }
  return out
}

/** Valor do campo da bateria, com os nomes antigos do mesmo dado. */
const CAMPOS_BATERIA = new Map(obterCamposEditaveis('bateria').map((c) => [c.key, [c.key, ...(c.aliases ?? [])]]))
const daBateria = (e, k) => { for (const n of CAMPOS_BATERIA.get(k) ?? [k]) { const v = num(e?.[n]); if (v !== null) return v } return null }

/** V × Ah tem de dar a energia (folga de 7 %: há ficha que usa 48 V para 16 células de 3,2 V). */
const FOLGA_ENERGIA = 0.07

function suspeitosDaBateria(e) {
  const out = []
  const add = (campo, motivo) => out.push({ campo, motivo })
  const [kwh, util, ah, v, vmin, vmax, ic, id, pc, pd, dod] = ['capacidade_kwh', 'capacidade_util_kwh', 'capacidade_ah', 'tensao_nominal_v', 'tensao_min_v', 'tensao_max_v',
    'corrente_carga_max_a', 'corrente_descarga_max_a', 'potencia_carga_max_kw', 'potencia_descarga_max_kw', 'profundidade_descarga_pct'].map((k) => daBateria(e, k))
  const fmt = (x) => String(Math.round(x * 100) / 100).replace('.', ',')
  for (const [k, x] of Object.entries({ capacidade_kwh: kwh, tensao_nominal_v: v, corrente_carga_max_a: ic, corrente_descarga_max_a: id })) {
    if (x !== null && x < 0) add(k, `${fmt(x)} não pode ser negativo`)
  }
  if (kwh > 0 && v > 0 && ah > 0) {
    const conta = (v * ah) / 1000
    if (Math.abs(kwh / conta - 1) > FOLGA_ENERGIA) add('capacidade_kwh', `${fmt(v)} V × ${fmt(ah)} Ah = ${fmt(conta)} kWh, e está ${fmt(kwh)} kWh`)
  } else if (kwh > 5000) add('capacidade_kwh', `${fmt(kwh)} kWh é grande demais: parece o valor em Wh`)
  if (kwh > 0 && util > kwh * 1.01) add('capacidade_util_kwh', `energia utilizável ${fmt(util)} kWh maior que a total (${fmt(kwh)} kWh)`)
  if (vmin > 0 && vmax > 0 && vmin >= vmax) add('tensao_min_v', `tensão mínima ${fmt(vmin)} V não pode ser ≥ máxima ${fmt(vmax)} V`)
  else if (v > 0 && ((vmin > 0 && v < vmin) || (vmax > 0 && v > vmax))) add('tensao_nominal_v', `tensão nominal ${fmt(v)} V fora da faixa de operação (${fmt(vmin ?? 0)} a ${vmax === null ? '?' : fmt(vmax)} V)`)
  if (dod !== null && (dod < 20 || dod > 100)) add('profundidade_descarga_pct', `profundidade de descarga ${fmt(dod)} % fora do possível (20 a 100 %)`)
  // Potência não passa do que a maior tensão e a corrente máxima entregam.
  const teto = vmax ?? (v ? v * 1.2 : null)
  for (const [k, p, i] of [['potencia_carga_max_kw', pc, ic], ['potencia_descarga_max_kw', pd, id]]) {
    if (p > 0 && i > 0 && teto > 0 && p > (teto * i * 1.05) / 1000) add(k, `${fmt(p)} kW não cabe em ${fmt(i)} A a ${fmt(teto)} V (no máximo ${fmt((teto * i) / 1000)} kW)`)
  }
  return out
}

/** "2/3", [2,3], "2" → [2,3] / [2]; outra coisa → null. */
function listaEntradas(v) {
  if (v == null || v === '') return null
  const partes = Array.isArray(v) ? v : String(v).split(/[/,;\s]+/).filter(Boolean)
  const nums = partes.map((x) => Number(x))
  return nums.length && nums.every(Number.isFinite) ? nums : null
}

/** Dimensão do módulo legível ("2279x1134x30") — a homologação calcula a área com ela. */
const temDimensao = (eq) => /(\d{3,4})\s*[x×*]\s*(\d{3,4})/i.test(String(eq?.especificacoes?.dimensoes ?? ''))

/**
 * Correções que o PRÓPRIO cadastro prova, sem ficha nem IA (o operador aprova):
 *   • potência máxima gravada em W no campo de kW (Deye SUN2000G3: 2000 → 2);
 *   • entradas por MPPT coladas pelo leitor ("2 (MPPT1), 3 (MPPT2)" virou
 *     [2132, 2132] no Growatt MID 25KTL3-X) — refeitas do texto de strings.
 * @returns {Array<{key, atual, proposto, motivo}>}
 */
export function correcoesInternas(eq) {
  if (eq?.tipo !== 'inversor') return []
  const e = eq.especificacoes || {}
  const out = []
  const p = num(e.potencia_kw); const pmax = num(e.potencia_maxima_kw)
  if (p && pmax && pmax > p * 3 && pmax / 1000 >= p * 0.9 && pmax / 1000 <= p * 3) {
    out.push({ key: 'potencia_maxima_kw', atual: pmax, proposto: pmax / 1000, motivo: `${pmax} é a potência em W; em kW é ${pmax / 1000}` })
  }
  const ent = listaEntradas(e.entradas_por_mppt)
  const n = num(e.n_mppts)
  const ruim = ent && (ent.some((x) => !Number.isInteger(x) || x < 1 || x > 8) || (n && ent.length > 1 && ent.length !== n))
  if (ruim && n) {
    const txt = String(e.strings_por_mppt ?? '')
    const porMppt = [...txt.matchAll(/(\d)\s*\(\s*MPPT\s*\d+\s*\)/gi)].map((m) => Number(m[1]))
    const barras = /^\s*\d(\s*\/\s*\d)+\s*$/.test(txt) ? txt.split('/').map(Number) : []
    const certo = porMppt.length === n ? porMppt : barras.length === n ? barras : null
    if (certo) out.push({ key: 'entradas_por_mppt', atual: e.entradas_por_mppt, proposto: certo, motivo: `o próprio cadastro diz "${txt}" em strings por MPPT` })
  }
  return out
}

// ── Comparação com equipamentos parecidos (pares), 2026-12-14 ───────────────
// Módulos da MESMA potência têm Voc/Vmp/Isc/Imp próximos. Se os outros
// concordam entre si e este difere mais de 10 %, o valor fica em dúvida —
// exceto quando já foi confirmado pela ficha do fabricante.
export const CAMPOS_PARES = Object.freeze({ modulo: Object.freeze(['voc', 'vmp', 'isc', 'imp']) })
export const TOLERANCIA_PARES = 0.10
const FONTES_CONFIRMADAS = new Set(['safira', 'ficha_fabricante'])

const _mediana = (xs) => { const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }

/** Equipamentos parecidos com `eq` no catálogo (módulo: mesma potência). */
export function paresDe(eq, catalogo = [], potencia = null) {
  if (eq?.tipo !== 'modulo') return []
  const wp = num(potencia ?? eq?.especificacoes?.potencia_wp)
  if (!wp) return []
  const id = eq?._id != null ? String(eq._id) : null
  return catalogo.filter((o) => o && o.tipo === 'modulo' && o.ativo !== false
    && (id === null || String(o._id) !== id) && num(o.especificacoes?.potencia_wp) === wp)
}

/**
 * Valor comparado com os pares. Referência = maioria (≥ 2) dos pares que
 * concordam entre si dentro da tolerância — par discordante não é régua.
 * @returns {{ n, referencia, desvio, fora }|null}
 */
export function compararComPares(campo, valor, pares = []) {
  const v = num(valor)
  if (!v) return null
  const xs = pares.map((o) => num(o.especificacoes?.[campo])).filter((x) => x > 0)
  if (xs.length < 2) return null
  // Régua = a MAIORIA que concorda entre si (ex.: 2 de 3 próximos); sem maioria, sem régua.
  const perto = (a, b) => Math.abs(a - b) / b <= TOLERANCIA_PARES
  let grupo = []
  for (const x of xs) { const g = xs.filter((y) => perto(y, x)); if (g.length > grupo.length) grupo = g }
  if (grupo.length < 2 || grupo.length <= xs.length / 2) return null
  const ref = _mediana(grupo)
  const desvio = Math.abs(v - ref) / ref
  return { n: grupo.length, referencia: Math.round(ref * 1000) / 1000, desvio: Math.round(desvio * 1000) / 1000, fora: desvio > TOLERANCIA_PARES }
}

/** Campo já confirmado pela ficha do fabricante (aprovado pela Safira ou pelo painel da ficha). */
export function confirmadoPelaFicha(eq, campo) {
  if (FONTES_CONFIRMADAS.has(eq?.fonte_dados?.[campo]?.fonte)) return true
  const f = eq?.ficha_fabricante?.especificacoes?.[campo]
  return f != null && num(f) != null && num(f) === num(eq?.especificacoes?.[campo])
}

const _pct = (x) => `${Math.round(x * 100)} %`

/**
 * Campos da proposta com o valor PROPOSTO comparado aos pares: fora da
 * tolerância → `duvida` (texto). A potência vem da proposta ou do cadastro.
 */
export function duvidasDosPares(proposta, catalogo = []) {
  const campos = CAMPOS_PARES[proposta?.tipo]
  if (!campos || !Array.isArray(proposta?.campos)) return proposta?.campos ?? []
  const linhaWp = proposta.campos.find((c) => c.key === 'potencia_wp')
  const wp = num(linhaWp?.proposto) ?? num(linhaWp?.atual) ?? num(catalogo.find((o) => String(o._id) === String(proposta.equipamento_id))?.especificacoes?.potencia_wp)
  const pares = paresDe({ tipo: proposta.tipo, _id: proposta.equipamento_id ?? null }, catalogo, wp)
  const fora = new Map()
  for (const c of proposta.campos) {
    if (!campos.includes(c.key)) continue
    const r = compararComPares(c.key, c.proposto, pares)
    if (r?.fora) fora.set(c.key, `difere ${_pct(r.desvio)} de ${r.n} módulo(s) de ${wp} W (≈ ${r.referencia})`)
  }
  if (fora.size !== 1) return proposta.campos   // ≥ 2 juntos: outro formato de célula
  return proposta.campos.map((c) => (fora.has(c.key) ? { ...c, duvida: fora.get(c.key) } : c))
}

/** Valores do CADASTRO fora do que os pares dizem (vira pendência da Safira). */
export function foraDosPares(eq, catalogo = []) {
  const campos = CAMPOS_PARES[eq?.tipo]
  if (!campos) return []
  const pares = paresDe(eq, catalogo)
  const out = []
  for (const k of campos) {
    if (confirmadoPelaFicha(eq, k)) continue
    const c = compararComPares(k, eq.especificacoes?.[k], pares)
    if (c?.fora) out.push({ campo: k, motivo: `${k} ${num(eq.especificacoes[k])} difere ${_pct(c.desvio)} de ${c.n} módulo(s) de ${num(eq.especificacoes.potencia_wp)} W (≈ ${c.referencia})` })
  }
  return _soIsolados(out)
}

/**
 * Dois ou mais campos fora JUNTOS = outro formato de célula (ex. Risen 210 mm:
 * 545 W com Voc 38 V / Isc 18 A, contra 49 V / 14 A dos 182 mm) — não é erro.
 * Erro de digitação ou de leitura atinge um campo isolado.
 */
const _soIsolados = (lista) => (lista.length === 1 ? lista : [])

/** O que a Safira tem a fazer neste cadastro (dados faltando, valor suspeito, fabricante ausente). */
export function pendenciasDoCadastro(eq, { catalogo = null } = {}) {
  const base = lacunasDoEquipamento(eq.tipo, eq.especificacoes || {})
  // Dimensão do módulo: fora do motor estrito, mas a homologação precisa da área.
  if (eq.tipo === 'modulo' && !temDimensao(eq)) base.complementares = [...base.complementares, 'dimensoes']
  // Bateria com a faixa de operação declarada: há fabricante que não publica a nominal (GoodWe Lynx A).
  if (eq.tipo === 'bateria' && !['tensao_min_v', 'tensao_max_v'].some((k) => base.complementares.includes(k))) {
    base.complementares = base.complementares.filter((k) => k !== 'tensao_nominal_v')
  }
  const suspeitos = valoresSuspeitos(eq)
  if (catalogo) for (const s of foraDosPares(eq, catalogo)) if (!suspeitos.some((x) => x.campo === s.campo)) suspeitos.push(s)
  const lacunas = { ...base, suspeitos }
  return { lacunas, semFabricante: fabricanteAusente(eq.fabricante), correcoes: correcoesInternas(eq) }
}

/** Prioridade na fila: o que trava cálculo primeiro; módulo só sem NOCT por último. */
export function prioridade({ equipamento, lacunas, semFabricante, correcoes = [] }) {
  if (lacunas.obrigatorios.length) return 0
  if (correcoes.length || lacunas.suspeitos?.length || semFabricante) return 1
  if (equipamento.tipo !== 'modulo') return 2
  return lacunas.complementares.some((k) => k !== 'noct' && k !== 'fusivel_serie_max') ? 3 : 4
}
const temPendencia = ({ lacunas, semFabricante, correcoes = [] }) => semFabricante || lacunas.obrigatorios.length > 0
  || lacunas.complementares.length > 0 || (lacunas.suspeitos?.length ?? 0) > 0 || correcoes.length > 0

/**
 * Pedido explícito (botão no unifilar / homologação): diz por que cada um
 * NÃO vai ser pesquisado agora, para a tela explicar.
 */
export function motivoDeFora(eq, ultima) {
  if (!eq) return 'não está no catálogo'
  if (!TIPOS_SAFIRA.includes(eq.tipo)) return 'tipo de equipamento fora da Safira'
  if (!temPendencia(pendenciasDoCadastro(eq))) return 'cadastro completo e coerente'
  if (ultima && AGUARDANDO.has(ultima.status)) return 'já tem proposta aguardando aprovação'
  return null
}

/**
 * Ficha de SÉRIE já achada para um irmão (caso SAJ R5-*-S2, 06/12: a web achou
 * "R5 3K-8K-S2" para o 4K/7K/8K, com o 3K/3.6K/6K na lista de modelos, e esses
 * três ficaram "ficha não encontrada"). Variante "R5-3K-S2-15" cobre "R5-3K-S2".
 * @param {object} eq
 * @param {Array<{tipo, url, variantes: string[]}>} fichas  fichas lidas em propostas anteriores
 * @returns {string|null} url
 */
export function urlDaSerie(eq, fichas = []) {
  const k = chaveModelo(eq?.modelo)
  if (!k || k.length < 4) return null
  for (const f of fichas) {
    if (!f?.url || (f.tipo && f.tipo !== eq.tipo)) continue
    if ((f.variantes ?? []).some((v) => { const kv = chaveModelo(v); return kv === k || (kv.startsWith(k) && kv.length - k.length <= 3) })) return f.url
  }
  return null
}

/**
 * Escolhe quem pesquisar nesta rodada.
 * @param {Array} equipamentos             catálogo (lean)
 * @param {Map<string, {status, criada_em}>} ultimaProposta  última proposta por equipamento
 * @param {{ agora?: Date, limite?: number, ids?: string[] }} opcoes
 *   `ids` = pedido explícito do operador: ignora a espera de 30 dias (não a fila pendente).
 * @returns {Array<{ equipamento, lacunas }>} obrigatórios faltando primeiro
 */
export function escolherAlvos(equipamentos = [], ultimaProposta = new Map(), {
  agora = new Date(), limite = LIMITE_POR_RODADA, ids = null, fichasDeSerie = [],
  sistemaRede = SISTEMA_REDE_REGIAO, folgaNaCota = true, geminiDisponivel = false,
} = {}) {
  const pedidos = ids?.length ? new Set(ids.map(String)) : null
  const alvos = []
  for (const eq of equipamentos) {
    if (!eq || !TIPOS_SAFIRA.includes(eq.tipo) || eq.ativo === false) continue
    const id = String(eq._id)
    if (pedidos && !pedidos.has(id)) continue
    const pend = pendenciasDoCadastro(eq, { catalogo: equipamentos })
    if (!temPendencia(pend)) continue
    const { lacunas } = pend
    const ultima = ultimaProposta.get(id)
    if (ultima && AGUARDANDO.has(ultima.status)) continue
    const quando = ultima ? new Date(ultima.criada_em).getTime() : 0
    // Correção que o próprio cadastro prova não depende de busca: não espera.
    // Já proposta (e rejeitada ou sem efeito)? Não insiste — segue pela ficha.
    const correcoes = ultima?.origem === 'correcao_interna' ? [] : pend.correcoes
    // "Sem ficha" com a ficha da série já achada para um irmão também não espera.
    const furaFila = correcoes.length > 0 ||(ultima?.status === STATUS_PROPOSTA.SEM_FICHA && urlDaSerie(eq, fichasDeSerie))
    if (ultima && !pedidos && !furaFila) {
      // Erro (busca sem cota, fora do ar) volta em 6 h — antes voltava em toda rodada e
      // os mesmos 15 módulos ocupavam todas as rodadas (08/12: 15/15 erro, 4 vezes).
      if (agora.getTime() - quando < esperaDaUltima(ultima, { geminiDisponivel })) continue
    }
    // Inversor de um sistema que não existe na região (trifásico 127/220 no RN): por último,
    // e só enquanto sobra folga na cota grátis de busca. Pedido explícito não espera.
    const foraDaRegiao = eq.tipo === 'inversor' ? foraDoSistemaDaRede(eq.especificacoes ?? {}, sistemaRede) : null
    if (foraDaRegiao && !pedidos && !folgaNaCota) continue
    alvos.push({ equipamento: eq, lacunas, semFabricante: pend.semFabricante, correcoes, ...(foraDaRegiao ? { foraDaRegiao } : {}), _quando: quando })
  }
  // Os da região antes; depois o que trava cálculo; no mesmo nível, quem nunca foi pesquisado / há mais tempo.
  alvos.sort((a, b) => (a.foraDaRegiao ? 1 : 0) - (b.foraDaRegiao ? 1 : 0) || prioridade(a) - prioridade(b) || a._quando - b._quando)
  for (const a of alvos) delete a._quando
  // Pedido explícito vem de quem está com um projeto parado: não corta.
  if (pedidos) return alvos
  return alvos.slice(0, Math.max(0, limite))
}

/** As lacunas que a leitura da ficha cobre (valor novo) — para decidir ir à web. */
export function lacunasCobertas(lacunas, campos) {
  const novos = new Set(campos.filter((c) => c.situacao === SITUACAO.NOVO).map((c) => c.key))
  // Grupos de MPPT trazidos pela ficha cobrem nº de MPPT, strings, corrente e Isc.
  if (campos.some((c) => c.key === 'grupos_mppt')) for (const k of CAMPOS_COBERTOS_POR_GRUPOS) novos.add(k)
  return [...lacunas.obrigatorios, ...lacunas.complementares].filter((k) => novos.has(k))
}

/**
 * Monta a proposta a partir do resultado de `buscarFicha`.
 * @returns {object} campos prontos para SafiraProposta (sem ids de banco)
 */
export function montarProposta(equipamento, lacunas, resultado) {
  return comArvoreMppt(propostaDoCadastro(equipamento, lacunas, resultado), equipamento.especificacoes)
}

function propostaDoCadastro(equipamento, lacunas, resultado) {
  const base = {
    equipamento_id: equipamento._id, tipo: equipamento.tipo,
    fabricante: equipamento.fabricante ?? null, modelo: equipamento.modelo ?? null,
    lacunas, fonte: resultadoFonte(resultado), variantes: resultado?.variantes ?? [],
  }
  if (!resultado?.especificacoes) {
    return {
      ...base, status: STATUS_PROPOSTA.ESCOLHER_MODELO, campos: [], confere: 0,
      mensagem: resultado?.motivo ?? 'A ficha encontrada não identifica o modelo sem dúvida.',
    }
  }
  const linhas = compararComFicha(equipamento.tipo, equipamento.especificacoes || {}, resultado.especificacoes)
  const outras = resultado.ficha?.versoes_consideradas ?? []
  const suspeitos = new Map((lacunas?.suspeitos ?? []).map((x) => [x.campo, x.motivo]))
  const campos = linhas.filter((l) => l.situacao !== SITUACAO.CONFERE).map((l) => ({
    key: l.campo.key, label: l.campo.label, atual: l.atual, proposto: l.proposto, situacao: l.situacao,
    outra_versao_diz: outraVersao(outras, l.campo),
    // Valor do cadastro que a auditoria apontou: a ficha diverge → vem marcado para corrigir.
    suspeito: suspeitos.get(l.campo.key) ?? null,
  }))
  campos.unshift(...camposDeIdentidade(equipamento, resultado))
  const confere = linhas.length - campos.filter((c) => !CAMPOS_IDENTIDADE[c.key]).length
  return {
    ...base,
    status: campos.length ? STATUS_PROPOSTA.PENDENTE : STATUS_PROPOSTA.SEM_NOVIDADE,
    campos, confere,
    especificacoes_ficha: resultado.especificacoes,
    ficha: resultado.ficha ?? null,
    mensagem: [
      suspeitos.size ? `Auditoria: ${[...suspeitos.values()].join('; ')}.` : null,
      campos.length ? null
        : `A ficha confere ${confere} campo(s) e não traz ${[...lacunas.obrigatorios, ...lacunas.complementares].join(', ') || 'nada novo'}.`,
    ].filter(Boolean).join(' ') || null,
  }
}

/**
 * Inversor lido com os campos soltos (nº de MPPTs, strings, corrente, Isc) em vez da
 * tabela: junta tudo na árvore MPPT → strings, a mesma do cadastro (2027-01-01).
 * O que a leitura não diz fica em branco para a pessoa preencher; nunca é inventado.
 */
export function comArvoreMppt(p, espAtual = {}) {
  const solto = (c) => c.key === 'strings_por_mppt' || CAMPOS_COBERTOS_POR_GRUPOS.includes(c.key)
  const esp = p?.especificacoes_ficha
  if (p?.tipo !== 'inversor' || p.status !== STATUS_PROPOSTA.PENDENTE || !esp || p.fonte?.origem === 'correcao_interna') return p
  if (p.campos.some((c) => c.key === 'grupos_mppt') || !p.campos.some(solto) || (espAtual?.grupos_mppt ?? null) !== null) return p
  if (!topologiaUsaGrupos(esp, { fabricante: p.fabricante, modelo: p.modelo }) || ehMicro(esp) || ehMicro(espAtual ?? {})) return p
  const atual = gruposDoLegado(espAtual ?? {}).grupos
  const lidos = gruposDoLegado(esp).grupos
  if (atual && (!lidos || JSON.stringify(atual) === JSON.stringify(lidos))) return p
  // A ficha só completa um pedaço do que o cadastro já tem: segue campo a campo.
  if (!lidos && ['strings_por_mppt', ...CAMPOS_COBERTOS_POR_GRUPOS].some((k) => espAtual?.[k] != null)) return p
  const n = Number(esp.n_mppts)
  const proposto = lidos ?? (Number.isInteger(n) && n > 0 && n <= LIMITES_GRUPOS.MPPTS ? [{ mppts: n, strings_por_mppt: null, corrente_max_mppt: null, isc_max_mppt: null }] : [])
  const mostra = (v) => (v === null || v === undefined || v === '' ? 'nada' : `"${Array.isArray(v) ? v.join('/') : v}"`)
  const onde = p.campos.findIndex(solto)
  const campos = p.campos.filter((c) => !solto(c))
  campos.splice(onde, 0, { key: 'grupos_mppt', label: 'MPPTs (strings, corrente e Isc de cada um)', atual, proposto, situacao: atual ? SITUACAO.DIVERGE : SITUACAO.NOVO, outra_versao_diz: null, suspeito: null })
  return {
    ...p, campos,
    especificacoes_ficha: lidos ? { ...esp, grupos_mppt: lidos } : esp,
    alertas: lidos ? (p.alertas ?? []) : [...(p.alertas ?? []), `Preencha as strings de cada MPPT olhando a ficha. A leitura trouxe: MPPTs ${mostra(esp.n_mppts)}, strings ${mostra(esp.entradas_por_mppt ?? esp.strings_por_mppt)}, corrente ${mostra(esp.corrente_max_por_mppt)}, Isc ${mostra(esp.corrente_isc_max)}.`],
  }
}

/**
 * Marca e modelo como a ficha escreve — é o que o formulário da concessionária
 * pede. Fabricante só quando o cadastro não tem (placeholder). Modelo só quando
 * é a MESMA sequência de letras e números com outra grafia (espaço, hífen,
 * caixa): nome diferente pode ser outra potência/versão e não se troca sozinho.
 */
export function camposDeIdentidade(eq, r) {
  const out = []
  const fab = String(r?.fabricante_ficha ?? '').trim()
  if (fabricanteAusente(eq.fabricante) && fab && !fabricanteAusente(fab)) {
    out.push({ key: 'fabricante', label: CAMPOS_IDENTIDADE.fabricante, atual: eq.fabricante ?? null, proposto: fab, situacao: SITUACAO.NOVO, outra_versao_diz: null })
  }
  const mod = String(r?.modelo_ficha ?? '').trim()
  if (mod && mod !== String(eq.modelo ?? '').trim() && chaveModelo(mod) === chaveModelo(eq.modelo)) {
    out.push({ key: 'modelo', label: CAMPOS_IDENTIDADE.modelo, atual: eq.modelo ?? null, proposto: mod, situacao: SITUACAO.DIVERGE, outra_versao_diz: null })
  }
  return out
}

function outraVersao(versoes, campo) {
  const nomes = new Set([campo.key, ...(campo.aliases || [])])
  for (const v of versoes) {
    const d = (v.divergencias || []).find((x) => nomes.has(x.campo))
    if (d) return { valor: d.anterior, url: v.fonte?.url ?? null }
  }
  return null
}

function resultadoFonte(r) {
  if (!r) return null
  return {
    origem: r.origem ?? null, url: r.url ?? null, buscadores: r.buscadores ?? null,
    modelo_ficha: r.modelo_ficha ?? null, fabricante_ficha: r.fabricante_ficha ?? null,
  }
}

/**
 * Proposta com as correções que o próprio cadastro prova (sem busca). Vai pelo
 * mesmo caminho de aprovação: `especificacoes_ficha` leva só os valores corrigidos.
 */
export function propostaDeCorrecao(equipamento, lacunas, correcoes) {
  const ficha = Object.fromEntries(correcoes.map((c) => [c.key, c.proposto]))
  const linhas = compararComFicha(equipamento.tipo, equipamento.especificacoes || {}, ficha)
  const motivo = new Map(correcoes.map((c) => [c.key, c.motivo]))
  const campos = linhas.filter((l) => l.situacao !== SITUACAO.CONFERE && motivo.has(l.campo.key)).map((l) => ({
    key: l.campo.key, label: l.campo.label, atual: l.atual, proposto: l.proposto, situacao: l.situacao,
    outra_versao_diz: null, suspeito: motivo.get(l.campo.key),
  }))
  return {
    equipamento_id: equipamento._id, tipo: equipamento.tipo,
    fabricante: equipamento.fabricante ?? null, modelo: equipamento.modelo ?? null,
    lacunas, status: campos.length ? STATUS_PROPOSTA.PENDENTE : STATUS_PROPOSTA.SEM_NOVIDADE,
    campos, confere: 0, especificacoes_ficha: ficha,
    fonte: { origem: 'correcao_interna', url: null },
    mensagem: campos.length
      ? `Correção pelo próprio cadastro (sem ficha): ${campos.map((c) => c.suspeito).join('; ')}.`
      : 'A correção não passou na faixa física do campo; confira na ficha.',
  }
}

/** Proposta de falha (sem ficha / erro), com a mensagem que o operador lê. */
export function propostaDeFalha(equipamento, lacunas, status, mensagem, codigo = null) {
  return {
    codigo,   // por que falhou (LINK_INDISPONIVEL, LEITURA_INDISPONIVEL, ...) — base do placar
    equipamento_id: equipamento._id, tipo: equipamento.tipo,
    fabricante: equipamento.fabricante ?? null, modelo: equipamento.modelo ?? null,
    lacunas, status, campos: [], confere: 0, mensagem: String(mensagem ?? '').slice(0, 500),
  }
}

/**
 * Ficha enviada pelo operador — pontos que a leitura automática não resolve.
 * Caso real (AUXSOL ASN-7.5SL, 07/12): "32A/18A" e "40A/23A" = MPPTs com
 * correntes diferentes; o leitor gravou 32 A para todos e trocou MPPT × entradas.
 * @param {string} tipo
 * @param {object} esp   especificações lidas
 * @param {string} texto texto da ficha (camada do PDF ou OCR)
 * @returns {string[]}
 */
export function alertasDaFicha(tipo, esp = {}, texto = '') {
  const out = []
  if (tipo === 'inversor') {
    const pares = [...String(texto).matchAll(/(\d+(?:[.,]\d+)?)\s*A\s*\/\s*(\d+(?:[.,]\d+)?)\s*A\b/g)]
      .filter((m) => num(m[1]) !== num(m[2])).map((m) => `${m[1]} A / ${m[2]} A`)
    if (pares.length) {
      out.push(`A ficha traz correntes diferentes por MPPT (${[...new Set(pares)].join('; ')}). `
        + 'Confira na tabela de MPPTs se cada MPPT ficou com as suas strings, corrente e Isc.')
    }
    const n = num(esp.n_mppts)
    const ent = Array.isArray(esp.entradas_por_mppt) ? esp.entradas_por_mppt : null
    if (n && ent && ent.length !== n) out.push(`Leitura incoerente: ${n} MPPT(s), mas entradas por MPPT = ${ent.join('/')}.`)
  }
  for (const s of valoresSuspeitos({ tipo, especificacoes: esp })) out.push(`Confira ${s.campo}: ${s.motivo}.`)
  return out
}

/**
 * Proposta de CADASTRO NOVO a partir de uma ficha enviada (modelo fora do
 * catálogo). Todos os campos lidos entram como "novo"; nada grava sem aprovação.
 * @param {{tipo, fabricante, modelo, especificacoes}} item  variante lida no PDF
 * @param {{arquivo?: string, alertas?: string[]}} ctx
 */
export function propostaNova(item, { arquivo = null, alertas = [], fonte = null, ficha = null, variantes = [] } = {}) {
  const linhas = compararComFicha(item.tipo, {}, item.especificacoes || {})
  const campos = linhas.filter((l) => l.situacao !== SITUACAO.CONFERE).map((l) => ({
    key: l.campo.key, label: l.campo.label, atual: null, proposto: l.proposto, situacao: l.situacao, outra_versao_diz: null, suspeito: null,
  }))
  return comArvoreMppt({
    equipamento_id: null, novo: true, tipo: item.tipo,
    fabricante: fabricanteAusente(item.fabricante) ? null : String(item.fabricante).trim(),
    modelo: String(item.modelo ?? '').trim() || null,
    lacunas: lacunasDoEquipamento(item.tipo, item.especificacoes || {}),
    status: campos.length ? STATUS_PROPOSTA.PENDENTE : STATUS_PROPOSTA.ESCOLHER_MODELO,
    campos, confere: 0, especificacoes_ficha: item.especificacoes || {},
    fonte: fonte ?? { origem: 'ficha_enviada', url: null, arquivo, modelo_ficha: item.modelo ?? null, fabricante_ficha: item.fabricante ?? null },
    ficha, variantes, alertas,
    mensagem: campos.length ? 'Modelo fora do catálogo: aprovar cria o cadastro.' : 'A ficha não trouxe dados técnicos legíveis deste modelo.',
  })
}

/**
 * Valor digitado pelo operador na revisão (texto do formulário) → tipo do campo.
 * "2/1" em entradas por MPPT vira [2, 1]; número com vírgula vira número.
 */
export function valorRevisado(key, v) {
  if (v === null || v === undefined) return null
  // Tabela de MPPTs da tela manda a lista de grupos (2026-12-31); inválida → null (não grava).
  if (key === 'grupos_mppt' && Array.isArray(v)) { const g = validarGruposMppt(v); return g.ok ? g.grupos : null }
  const s = String(v).trim()
  if (!s) return null
  if (key === 'grupos_mppt') return gruposDoTexto(s)
  if (key === 'entradas_por_mppt') {
    const partes = s.split(/[/,;\s]+/).map(Number)
    return partes.length && partes.every((x) => Number.isInteger(x) && x > 0) ? partes : null
  }
  const n = Number(s.replace(',', '.'))
  return /^-?\d+(?:[.,]\d+)?$/.test(s) && Number.isFinite(n) ? n : s
}

/** Contagem por status para o resumo da rodada. */
export function resumir(propostas = []) {
  const r = {}
  for (const p of propostas) r[p.status] = (r[p.status] ?? 0) + 1
  return r
}
