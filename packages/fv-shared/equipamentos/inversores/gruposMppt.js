/**
 * gruposMppt.js — lado CC do inversor STRING descrito por GRUPOS de MPPT (2026-12-14).
 *
 * ── Por quê ──────────────────────────────────────────────────────────────────
 * O catálogo guarda UMA corrente por MPPT (a do maior) e um nº de strings por
 * MPPT. Um inversor com MPPTs diferentes (SAJ R5-6K: MPPT1 2 strings 25 A,
 * MPPT2 1 string 12,5 A) não cabe nisso: o MPPT pequeno era conferido contra
 * o limite do grande. Grupos descrevem o inversor como ele é:
 *
 *   grupos_mppt: [
 *     { mppts: 1, strings_por_mppt: 2, corrente_max_mppt: 25,   isc_max_mppt: 32 },
 *     { mppts: 1, strings_por_mppt: 1, corrente_max_mppt: 12.5, isc_max_mppt: 16 },
 *   ]
 *
 * Inversor de MPPTs iguais = UM grupo. A corrente TOTAL continua campo próprio
 * (`corrente_max_entrada`), lida da ficha — nunca calculada: muitos inversores
 * limitam o total abaixo da soma dos MPPTs.
 *
 * ── Compatibilidade ──────────────────────────────────────────────────────────
 * Os campos antigos (`n_mppts`, `entradas_por_mppt`, `corrente_max_por_mppt`,
 * `corrente_isc_max`) continuam sendo o que o motor lê. Eles DERIVAM dos grupos
 * (corrente = a MAIOR conhecida, mesma convenção de hoje). Sem grupos, nada muda.
 *
 * ── Escopo ───────────────────────────────────────────────────────────────────
 * Só STRING e HYBRID. Micro e otimizador ficam fora (decisão do usuário: micros
 * congelados como estão).
 *
 * ── Ausência não vira número ─────────────────────────────────────────────────
 * Corrente desconhecida de um grupo é `null` (lacuna), nunca herdada do outro.
 *
 * Puro: sem I/O.
 */
import { valorCampo, normalizarEntradasPorMppt, classificarTopologiaInversor, TOPOLOGIA } from './dicionarioInversor.js'

export const VERSAO_GRUPOS_MPPT = 1
export const LIMITES_GRUPOS = Object.freeze({ GRUPOS: 12, MPPTS: 32, STRINGS: 8, CORRENTE: 1000 })

const _num = (v) => {
  if (v === null || v === undefined || v === '') return null
  const n = typeof v === 'number' ? v : Number(String(v).trim().replace(',', '.'))
  return Number.isFinite(n) ? n : null
}
const _pos = (v) => { const n = _num(v); return n !== null && n > 0 ? n : null }
const _int = (v) => { const n = _num(v); return n !== null && Number.isInteger(n) ? n : null }

/** A topologia usa grupos de MPPT? (STRING/HYBRID sim; MICRO/OTIMIZADOR não.) */
export function topologiaUsaGrupos(esp = {}, ctx = {}) {
  const t = classificarTopologiaInversor(esp, ctx)
  return t === TOPOLOGIA.STRING || t === TOPOLOGIA.HYBRID
}

/**
 * Lista de correntes de um valor bruto: 25 → [25]; "25/12.5" → [25, 12.5];
 * "32A/18A" → [32, 18]. Parênteses ("25 (MPPT1)") são descartados.
 * Texto sem número ou com alternativa ("x ou y") → [].
 */
export function listaCorrentes(v) {
  if (v === null || v === undefined || v === '') return []
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? [v] : []
  const s = String(v).replace(/\([^)]*\)/g, ' ')
  if (/\b(ou|or)\b/i.test(s)) return []
  const partes = s.split(/[\/;|+]/)
  const out = []
  for (const p of partes) {
    const m = p.match(/\d+(?:[.,]\d+)?/)
    if (!m) continue
    const n = _pos(m[0])
    if (n !== null) out.push(n)
  }
  return out
}

/** Grupos → uma linha por MPPT (ordem preservada). */
export function mpptsDosGrupos(grupos = []) {
  const out = []
  for (const g of grupos || []) {
    for (let i = 0; i < (g?.mppts ?? 0); i++) {
      out.push({ strings: g.strings_por_mppt, corrente_max: g.corrente_max_mppt ?? null, isc_max: g.isc_max_mppt ?? null })
    }
  }
  return out
}

/** Uma linha por MPPT → grupos (junta MPPTs CONSECUTIVOS iguais). */
export function gruposDosMppts(linhas = []) {
  const grupos = []
  for (const l of linhas) {
    const ult = grupos[grupos.length - 1]
    if (ult && ult.strings_por_mppt === l.strings && ult.corrente_max_mppt === l.corrente_max && ult.isc_max_mppt === l.isc_max) {
      ult.mppts += 1
    } else {
      grupos.push({ mppts: 1, strings_por_mppt: l.strings, corrente_max_mppt: l.corrente_max, isc_max_mppt: l.isc_max })
    }
  }
  return grupos
}

/**
 * Valida grupos. Erros impedem uso; avisos só informam.
 * @returns {{ ok: boolean, erros: string[], avisos: string[], grupos: Object[]|null }}
 *   `grupos` normalizado (números, null nas lacunas) quando ok.
 */
export function validarGruposMppt(grupos) {
  const erros = []
  const avisos = []
  if (!Array.isArray(grupos) || grupos.length === 0) return { ok: false, erros: ['Informe ao menos um grupo de MPPT.'], avisos, grupos: null }
  if (grupos.length > LIMITES_GRUPOS.GRUPOS) erros.push(`No máximo ${LIMITES_GRUPOS.GRUPOS} grupos.`)
  const norm = grupos.map((g, i) => {
    const r = `Grupo ${i + 1}`
    const mppts = _int(g?.mppts)
    const strings = _int(g?.strings_por_mppt)
    const corr = g?.corrente_max_mppt == null || g?.corrente_max_mppt === '' ? null : _num(g.corrente_max_mppt)
    const isc = g?.isc_max_mppt == null || g?.isc_max_mppt === '' ? null : _num(g.isc_max_mppt)
    if (mppts === null || mppts < 1 || mppts > LIMITES_GRUPOS.MPPTS) erros.push(`${r}: nº de MPPTs deve ser inteiro de 1 a ${LIMITES_GRUPOS.MPPTS}.`)
    if (strings === null || strings < 1 || strings > LIMITES_GRUPOS.STRINGS) erros.push(`${r}: strings por MPPT deve ser inteiro de 1 a ${LIMITES_GRUPOS.STRINGS}.`)
    if (corr !== null && !(corr > 0 && corr <= LIMITES_GRUPOS.CORRENTE)) erros.push(`${r}: corrente máx. por MPPT fora do possível.`)
    if (isc !== null && !(isc > 0 && isc <= LIMITES_GRUPOS.CORRENTE)) erros.push(`${r}: Isc máx. por MPPT fora do possível.`)
    if (corr !== null && isc !== null && isc < corr) avisos.push(`${r}: Isc máx. (${isc} A) menor que a corrente de trabalho (${corr} A) — confira a ficha.`)
    if (corr === null) avisos.push(`${r}: corrente máx. por MPPT não informada.`)
    if (isc === null) avisos.push(`${r}: Isc máx. por MPPT não informada.`)
    return { mppts, strings_por_mppt: strings, corrente_max_mppt: corr, isc_max_mppt: isc }
  })
  return { ok: erros.length === 0, erros, avisos, grupos: erros.length ? null : norm }
}

/**
 * Campos antigos derivados dos grupos — o que o motor continua lendo.
 * Corrente = a MAIOR conhecida (convenção atual); nenhuma conhecida → null.
 */
export function camposDosGrupos(grupos) {
  const linhas = mpptsDosGrupos(grupos)
  const corr = linhas.map((l) => l.corrente_max).filter((x) => x != null)
  const isc = linhas.map((l) => l.isc_max).filter((x) => x != null)
  return {
    n_mppts: linhas.length,
    entradas_por_mppt: linhas.map((l) => l.strings),
    corrente_max_por_mppt: corr.length ? Math.max(...corr) : null,
    corrente_isc_max: isc.length ? Math.max(...isc) : null,
  }
}

/** Soma das correntes por MPPT, só se TODAS forem conhecidas. */
export function somaCorrentesMppt(grupos) {
  const linhas = mpptsDosGrupos(grupos)
  if (!linhas.length || linhas.some((l) => l.corrente_max == null)) return null
  return Math.round(linhas.reduce((s, l) => s + l.corrente_max, 0) * 1000) / 1000
}

export const SITUACAO_TOTAL = Object.freeze({
  SEM_DADOS: 'sem_dados', OK: 'ok', IGUAL_SOMA: 'igual_soma',
  MENOR_QUE_UM_MPPT: 'menor_que_um_mppt', IGUAL_A_UM_MPPT: 'igual_a_um_mppt', MAIOR_QUE_SOMA: 'maior_que_soma',
})

/**
 * Confere a corrente TOTAL declarada contra os grupos. O total fica entre o
 * maior MPPT e a soma de todos.
 */
export function conferirCorrenteTotal(grupos, total) {
  const t = _pos(total)
  const linhas = mpptsDosGrupos(grupos)
  const conhecidas = linhas.map((l) => l.corrente_max).filter((x) => x != null)
  if (t === null || !conhecidas.length) return { situacao: SITUACAO_TOTAL.SEM_DADOS }
  const maior = Math.max(...conhecidas)
  const soma = somaCorrentesMppt(grupos)
  if (t < maior * 0.99) return { situacao: SITUACAO_TOTAL.MENOR_QUE_UM_MPPT, total: t, maior, soma }
  if (linhas.length > 1 && Math.abs(t - maior) < 0.01) return { situacao: SITUACAO_TOTAL.IGUAL_A_UM_MPPT, total: t, maior, soma }
  if (soma !== null && t > soma * 1.01) return { situacao: SITUACAO_TOTAL.MAIOR_QUE_SOMA, total: t, maior, soma }
  if (soma !== null && Math.abs(t - soma) <= soma * 0.01) return { situacao: SITUACAO_TOTAL.IGUAL_SOMA, total: t, maior, soma }
  return { situacao: SITUACAO_TOTAL.OK, total: t, maior, soma }
}

/**
 * Grupos montados a partir dos campos antigos (migração / cadastro sem grupos).
 *
 * Regras:
 *  - nº MPPT e strings por MPPT obrigatórios; strings 1..8 (lixo → sem grupos).
 *  - entradas com 1 valor e N MPPTs → replica; com outro tamanho ≠ N → sem grupos.
 *  - corrente com um valor por MPPT → cada MPPT o seu.
 *  - corrente com UM valor:
 *      MPPTs iguais     → todos recebem;
 *      MPPTs diferentes → só os MPPTs de MAIS strings (o valor guardado é o do
 *                         maior, por convenção); os outros ficam null (lacuna).
 *  - qualquer outro formato → null em todos (lacuna), com aviso.
 *
 * @returns {{ grupos: Object[]|null, lacunas: string[], avisos: string[] }}
 */
export function gruposDoLegado(esp = {}) {
  const lacunas = []
  const avisos = []
  const n = _int(valorCampo(esp, 'n_mppts'))
  if (n === null || n < 1 || n > LIMITES_GRUPOS.MPPTS) return { grupos: null, lacunas: ['n_mppts'], avisos }
  let ent = normalizarEntradasPorMppt(esp)
  if (!Array.isArray(ent) || !ent.length) return { grupos: null, lacunas: ['entradas_por_mppt'], avisos }
  if (ent.length === 1 && n > 1) ent = Array(n).fill(ent[0])
  if (ent.length !== n) return { grupos: null, lacunas: [], avisos: [`${ent.length} valores de strings para ${n} MPPT(s) — revisar.`] }
  if (ent.some((x) => !Number.isInteger(x) || x < 1 || x > LIMITES_GRUPOS.STRINGS)) {
    return { grupos: null, lacunas: [], avisos: [`strings por MPPT fora do possível (${ent.join('/')}) — revisar.`] }
  }
  const maxStr = Math.max(...ent)
  const uniforme = ent.every((x) => x === ent[0])

  const distribuir = (bruto, rotulo) => {
    const lista = listaCorrentes(bruto)
    if (!lista.length) { lacunas.push(rotulo); return Array(n).fill(null) }
    if (lista.length === n) return lista
    if (lista.length === 1) {
      if (uniforme) return Array(n).fill(lista[0])
      lacunas.push(`${rotulo} dos MPPTs menores`)
      avisos.push(`${rotulo}: um valor só (${lista[0]} A) para MPPTs diferentes — atribuído aos de ${maxStr} string(s); os demais ficam sem valor até a ficha.`)
      return ent.map((x) => (x === maxStr ? lista[0] : null))
    }
    lacunas.push(rotulo)
    avisos.push(`${rotulo}: ${lista.length} valores para ${n} MPPT(s) — sem atribuição.`)
    return Array(n).fill(null)
  }
  const corr = distribuir(valorCampo(esp, 'corrente_max_por_mppt'), 'corrente_max_mppt')
  const isc = distribuir(valorCampo(esp, 'corrente_isc_max'), 'isc_max_mppt')
  const grupos = gruposDosMppts(ent.map((s, i) => ({ strings: s, corrente_max: corr[i], isc_max: isc[i] })))
  return { grupos, lacunas, avisos }
}

const _fmt = (x) => (x == null ? '?' : String(Math.round(x * 100) / 100).replace('.', ','))

/**
 * Texto curto dos grupos (tela de aprovação / campo de texto do cadastro):
 *   "1×2 25 A / Isc 32 A + 1×1 12,5 A / Isc ? A"   (MPPTs × strings por MPPT)
 */
export function textoDosGrupos(grupos) {
  if (!Array.isArray(grupos) || !grupos.length) return ''
  return grupos.map((g) => `${g.mppts}×${g.strings_por_mppt} ${_fmt(g.corrente_max_mppt)} A / Isc ${_fmt(g.isc_max_mppt)} A`).join(' + ')
}

/**
 * Lê o texto de `textoDosGrupos` (tolerante: "x" ou "×", vírgula decimal,
 * sem "A", "?" = não informado). Qualquer pedaço ilegível → null (não chuta).
 */
export function gruposDoTexto(texto) {
  if (typeof texto !== 'string' || !texto.trim()) return null
  const out = []
  for (const parte of texto.split('+')) {
    const m = parte.match(/(\d+)\s*[x×*]\s*(\d+)/i)
    if (!m) return null
    const resto = parte.slice(m.index + m[0].length)
    const mi = resto.match(/isc\s*[:=]?\s*(\?|\d+(?:[.,]\d+)?)/i)
    const antesIsc = mi ? resto.slice(0, mi.index) : resto
    const mc = antesIsc.match(/(\?|\d+(?:[.,]\d+)?)/)
    const val = (s) => (s == null || s === '?' ? null : _num(s))
    out.push({ mppts: Number(m[1]), strings_por_mppt: Number(m[2]), corrente_max_mppt: val(mc?.[1]), isc_max_mppt: val(mi?.[1]) })
  }
  const v = validarGruposMppt(out)
  return v.ok ? v.grupos : null
}

/**
 * Leitura do datasheet "uma linha por MPPT" → grupos.
 * `lista`: [{ strings, corrente_max_a, isc_max_a }] na ordem dos MPPTs.
 * Lista incoerente (strings inválidas, tamanho ≠ nº de MPPT) → null.
 */
export function gruposDeMpptsDetalhe(lista, nMppts = null) {
  if (!Array.isArray(lista) || !lista.length) return null
  const n = _int(nMppts)
  if (n !== null && n !== lista.length) return null
  const linhas = []
  for (const x of lista) {
    const s = _int(x?.strings ?? x?.strings_por_mppt ?? x?.entradas)
    if (s === null || s < 1 || s > LIMITES_GRUPOS.STRINGS) return null
    linhas.push({ strings: s, corrente_max: _pos(x?.corrente_max_a ?? x?.corrente_max), isc_max: _pos(x?.isc_max_a ?? x?.isc_max) })
  }
  const v = validarGruposMppt(gruposDosMppts(linhas))
  return v.ok ? v.grupos : null
}

/**
 * Limites de CADA MPPT (1 linha por MPPT, na ordem) para a conferência elétrica.
 *
 * Corrente/Isc que o grupo não declara caem no MENOR valor conhecido do inversor
 * e saem marcados `*_herdada: true`, para a tela avisar a lacuna.
 *
 * Sem grupos válidos → null (quem chama segue no modelo de MPPTs iguais).
 */
export function limitesPorMppt(esp = {}) {
  const v = Array.isArray(esp?.grupos_mppt) ? validarGruposMppt(esp.grupos_mppt) : null
  if (!v?.ok) return null
  const linhas = mpptsDosGrupos(v.grupos)
  // Lacuna: o MENOR valor conhecido do inversor (nunca por cima havendo dois). Se só um é
  // conhecido, é o que há — sai marcado como herdado para a tela avisar.
  const menor = (k, campo) => {
    const dosGrupos = linhas.map((l) => l[k]).filter((x) => x != null)
    const lista = dosGrupos.length ? dosGrupos : listaCorrentes(valorCampo(esp, campo))
    return lista.length ? Math.min(...lista) : null
  }
  const pisoC = menor('corrente_max', 'corrente_max_por_mppt')
  const pisoI = menor('isc_max', 'corrente_isc_max')
  return linhas.map((l, i) => ({
    mppt: i + 1,
    strings: l.strings,
    corrente_max: l.corrente_max ?? pisoC,
    isc_max: l.isc_max ?? pisoI,
    corrente_herdada: l.corrente_max == null && pisoC != null,
    isc_herdada: l.isc_max == null && pisoI != null,
  }))
}

/** MPPTs diferentes entre si (strings ou limites)? Com um grupo só, não. */
export function mpptsDesiguais(limites) {
  if (!Array.isArray(limites) || limites.length < 2) return false
  const k = (x) => `${x.strings}|${x.corrente_max}|${x.isc_max}`
  return limites.some((x) => k(x) !== k(limites[0]))
}

/** Assinatura dos campos antigos que alimentam os grupos. */
export function assinaturaLegado(esp = {}) {
  return JSON.stringify([
    _int(valorCampo(esp, 'n_mppts')),
    normalizarEntradasPorMppt(esp),
    listaCorrentes(valorCampo(esp, 'corrente_max_por_mppt')),
    listaCorrentes(valorCampo(esp, 'corrente_isc_max')),
  ])
}

/** Assinatura dos grupos. */
export function assinaturaGrupos(grupos) {
  return JSON.stringify((grupos || []).map((g) => [g.mppts, g.strings_por_mppt, g.corrente_max_mppt ?? null, g.isc_max_mppt ?? null]))
}

/** Chave onde o campo já está gravado (alias), ou a canônica. */
function _chave(esp, campo, canonica) {
  for (const a of [canonica, ...(ALIASES_ESCRITA[campo] || [])]) {
    if (esp[a] !== undefined && esp[a] !== null && esp[a] !== '') return a
  }
  return canonica
}
const ALIASES_ESCRITA = {
  n_mppts: ['mppts', 'nMppts', 'numero_mppt', 'num_mppt'],
  corrente_max_por_mppt: ['corrente_max_por_mppt_a', 'corrente_max_mppt', 'ipv_max'],
  corrente_isc_max: ['corrente_isc_max_a', 'isc_max_mppt', 'isc_max_por_mppt_a', 'corrente_curto_mppt'],
}

/** Ao reconstruir grupos do legado, mantém correntes de MPPT já conhecidas que o legado não sabe dizer. */
function _preservarCorrentes(novos, antigos, esp) {
  const ln = mpptsDosGrupos(novos)
  const la = mpptsDosGrupos(antigos)
  if (ln.length !== la.length || ln.some((l, i) => l.strings !== la[i].strings)) return novos
  const maxCorr = listaCorrentes(valorCampo(esp, 'corrente_max_por_mppt'))
  const maxIsc = listaCorrentes(valorCampo(esp, 'corrente_isc_max'))
  const tetoC = maxCorr.length ? Math.max(...maxCorr) : null
  const tetoI = maxIsc.length ? Math.max(...maxIsc) : null
  const mesclado = ln.map((l, i) => ({
    strings: l.strings,
    corrente_max: l.corrente_max ?? (la[i].corrente_max != null && (tetoC === null || la[i].corrente_max <= tetoC) ? la[i].corrente_max : null),
    isc_max: l.isc_max ?? (la[i].isc_max != null && (tetoI === null || la[i].isc_max <= tetoI) ? la[i].isc_max : null),
  }))
  return gruposDosMppts(mesclado)
}

export const ACAO_SINCRONIA = Object.freeze({
  FORA_ESCOPO: 'fora_escopo', SEM_DADOS: 'sem_dados', NADA: 'nada',
  CRIADO: 'criado', GRUPOS_RECONSTRUIDOS: 'grupos_reconstruidos', LEGADO_ATUALIZADO: 'legado_atualizado',
  GRUPOS_INVALIDOS: 'grupos_invalidos',
})

/**
 * Mantém `grupos_mppt` e os campos antigos coerentes. Não altera `esp`.
 *
 * Quem mudou desde a última sincronia (pelas assinaturas guardadas em
 * `grupos_mppt_meta`) manda:
 *  - sem grupos                → cria dos campos antigos (antigos intocados);
 *  - só os campos antigos      → reconstrói os grupos (preserva correntes de
 *                                MPPT que os antigos não sabem dizer);
 *  - os grupos (com ou sem os antigos) → reescreve os campos antigos;
 *  - nada                      → nada.
 *
 * @returns {{ acao: string, alteracoes: Object, especificacoes: Object, avisos: string[], lacunas: string[] }}
 *   `alteracoes`: chave de `especificacoes` → novo valor (para `$set`).
 */
export function sincronizarGruposMppt(esp = {}, ctx = {}) {
  let base = esp && typeof esp === 'object' && !Array.isArray(esp) ? esp : {}
  // Grupos digitados como texto no cadastro ("1×2 25 A / Isc 32 A + ...") viram lista.
  let textoConvertido = null
  if (typeof base.grupos_mppt === 'string') {
    const lidos = gruposDoTexto(base.grupos_mppt)
    if (lidos) { textoConvertido = lidos; base = { ...base, grupos_mppt: lidos } }
  }
  const fim = (acao, alteracoes = {}, avisos = [], lacunas = []) => {
    if (textoConvertido && !('grupos_mppt' in alteracoes)) alteracoes = { grupos_mppt: textoConvertido, ...alteracoes }
    return { acao, alteracoes, especificacoes: Object.keys(alteracoes).length ? { ...base, ...alteracoes } : base, avisos, lacunas }
  }
  if (!topologiaUsaGrupos(base, ctx)) return fim(ACAO_SINCRONIA.FORA_ESCOPO)
  if (typeof base.grupos_mppt === 'string' && base.grupos_mppt.trim()) {
    return fim(ACAO_SINCRONIA.GRUPOS_INVALIDOS, {}, ['Grupos de MPPT ilegíveis. Use o formato "1×2 25 A / Isc 32 A + 1×1 12,5 A / Isc 16 A".'])
  }

  const meta = base.grupos_mppt_meta && typeof base.grupos_mppt_meta === 'object' ? base.grupos_mppt_meta : null
  const temGrupos = Array.isArray(base.grupos_mppt) && base.grupos_mppt.length > 0
  const sigL = assinaturaLegado(base)
  const novaMeta = (grupos, origem, sigLegado) => ({
    versao: VERSAO_GRUPOS_MPPT, origem, assinatura_legado: sigLegado, assinatura_grupos: assinaturaGrupos(grupos),
  })

  if (!temGrupos) {
    const r = gruposDoLegado(base)
    if (!r.grupos) return fim(ACAO_SINCRONIA.SEM_DADOS, {}, r.avisos, r.lacunas)
    return fim(ACAO_SINCRONIA.CRIADO, { grupos_mppt: r.grupos, grupos_mppt_meta: novaMeta(r.grupos, 'legado', sigL) }, r.avisos, r.lacunas)
  }

  const v = validarGruposMppt(base.grupos_mppt)
  if (!v.ok) return fim(ACAO_SINCRONIA.GRUPOS_INVALIDOS, {}, v.erros)
  const sigG = assinaturaGrupos(v.grupos)
  const gruposMudaram = !meta || meta.assinatura_grupos !== sigG
  const legadoMudou = !meta || meta.assinatura_legado !== sigL

  if (gruposMudaram) {
    // Grupos editados vencem: reescreve os campos antigos a partir deles.
    const d = camposDosGrupos(v.grupos)
    const alt = {
      grupos_mppt: v.grupos,
      [_chave(base, 'n_mppts', 'n_mppts')]: d.n_mppts,
      entradas_por_mppt: d.entradas_por_mppt,
    }
    if (d.corrente_max_por_mppt !== null) alt[_chave(base, 'corrente_max_por_mppt', 'corrente_max_por_mppt')] = d.corrente_max_por_mppt
    if (d.corrente_isc_max !== null) alt[_chave(base, 'corrente_isc_max', 'corrente_isc_max')] = d.corrente_isc_max
    const espNovo = { ...base, ...alt }
    alt.grupos_mppt_meta = novaMeta(v.grupos, meta?.origem === 'legado' ? 'editado' : (meta?.origem || 'editado'), assinaturaLegado(espNovo))
    return fim(ACAO_SINCRONIA.LEGADO_ATUALIZADO, alt, v.avisos)
  }

  if (legadoMudou) {
    const r = gruposDoLegado(base)
    if (!r.grupos) return fim(ACAO_SINCRONIA.SEM_DADOS, {}, r.avisos, r.lacunas)
    const { grupos, mantidos } = _naoNivelar(_preservarCorrentes(r.grupos, v.grupos, base), v.grupos, base)
    // Campo único que os grupos não aceitaram volta a ser o resumo deles.
    const resumo = _resumoDosGrupos(base, grupos, mantidos)
    const meta2 = novaMeta(grupos, meta?.origem || 'legado', assinaturaLegado({ ...base, ...resumo }))
    const avisos = mantidos.length
      ? [...r.avisos, 'MPPTs com limites diferentes: um valor único não altera os grupos. Para mudar a corrente, edite "MPPTs (grupos)".']
      : r.avisos
    return fim(ACAO_SINCRONIA.GRUPOS_RECONSTRUIDOS, { ...resumo, grupos_mppt: grupos, grupos_mppt_meta: meta2 }, avisos, r.lacunas)
  }

  // Corrente escrita como texto ("32A/18A") com os grupos já sabendo os valores: o campo único vira número.
  const resumo = _resumoDosGrupos(base, v.grupos)
  if (Object.keys(resumo).length) {
    return fim(ACAO_SINCRONIA.LEGADO_ATUALIZADO, {
      ...resumo, grupos_mppt_meta: novaMeta(v.grupos, meta?.origem || 'legado', assinaturaLegado({ ...base, ...resumo })),
    })
  }

  return fim(ACAO_SINCRONIA.NADA)
}

/** Campos de corrente: campo único do cadastro × campo do grupo. */
const _CORRENTES = Object.freeze([['corrente_max_por_mppt', 'corrente_max'], ['corrente_isc_max', 'isc_max']])

/**
 * MPPTs com limites diferentes não são nivelados por UM valor no campo único
 * (2026-12-19): o de 18 A passaria a aceitar os 24 A do outro. Mantém o valor de
 * cada MPPT (mesmo nº de MPPTs). Lista ("24/18") diz o de cada um e é aceita.
 */
function _naoNivelar(novos, antigos, esp) {
  const ln = mpptsDosGrupos(novos)
  const la = mpptsDosGrupos(antigos)
  const mantidos = []
  if (ln.length !== la.length) return { grupos: novos, mantidos }
  for (const [campo, k] of _CORRENTES) {
    const lista = listaCorrentes(valorCampo(esp, campo))
    if (lista.length !== 1) continue
    const conhecidos = new Set(la.map((l) => l[k]).filter((x) => x != null))
    if (conhecidos.size >= 2) {
      ln.forEach((l, i) => { l[k] = la[i][k] })
      mantidos.push(campo)
    } else if (conhecidos.size === 1 && la.some((l) => l[k] == null)) {
      // Só um valor conhecido: corrige quem já o tinha; a lacuna continua lacuna.
      ln.forEach((l, i) => { l[k] = la[i][k] == null ? null : lista[0] })
    }
  }
  return { grupos: gruposDosMppts(ln), mantidos }
}

/**
 * Campo único reescrito a partir dos grupos: quando foi recusado (`forcar`) ou
 * quando é texto cujos valores os grupos já contêm (nada se perde).
 */
function _resumoDosGrupos(base, grupos, forcar = []) {
  const d = camposDosGrupos(grupos)
  const linhas = mpptsDosGrupos(grupos)
  const out = {}
  for (const [campo, k] of _CORRENTES) {
    const chave = _chave(base, campo, campo)
    const bruto = base[chave]
    if (d[campo] === null) continue
    if (forcar.includes(campo)) { out[chave] = d[campo]; continue }
    if (typeof bruto !== 'string') continue
    const lista = listaCorrentes(bruto)
    if (lista.length && lista.every((x) => linhas.some((l) => l[k] === x))) out[chave] = d[campo]
  }
  return out
}

export default {
  VERSAO_GRUPOS_MPPT, LIMITES_GRUPOS, SITUACAO_TOTAL, ACAO_SINCRONIA,
  topologiaUsaGrupos, listaCorrentes, mpptsDosGrupos, gruposDosMppts, validarGruposMppt,
  camposDosGrupos, somaCorrentesMppt, conferirCorrenteTotal, gruposDoLegado,
  assinaturaLegado, assinaturaGrupos, sincronizarGruposMppt,
}
