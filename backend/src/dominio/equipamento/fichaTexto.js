/**
 * fichaTexto.js — a FICHA DO FABRICANTE guardada como texto (ficha_fabricante/v1).
 *
 * Decisão de 2026-11-29: o PDF não é guardado (ocupa espaço). O que fica no
 * equipamento é a leitura da ficha em JSON — dados, fonte e versões — e o
 * Markdown para pessoas é derivado na hora. Daí em diante o sistema sabe onde
 * buscar primeiro os dados corretos: na ficha guardada, sem IA e sem rede.
 *
 * Puro: sem banco, sem rede.
 */

export const FORMATO_FICHA = 'ficha_fabricante/v1'
export const LIMITE_FICHA_BYTES = 64 * 1024

const CAMPOS_FONTE = ['origem', 'url', 'sha256', 'tamanho_bytes', 'data_documento', 'lido_em', 'buscadores', 'documento']
const DATA_ISO = /^\d{4}-\d{2}-\d{2}/
const _txt = (v, max = 500) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
const _num = (v) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : null)

function _fonte(f = {}) {
  return {
    origem: _txt(f.origem, 60),
    url: _txt(f.url, 1000),
    sha256: /^[a-f0-9]{64}$/i.test(String(f.sha256 ?? '')) ? String(f.sha256).toLowerCase() : null,
    tamanho_bytes: _num(f.tamanho_bytes),
    data_documento: DATA_ISO.test(String(f.data_documento ?? '')) ? String(f.data_documento).slice(0, 10) : null,
    lido_em: DATA_ISO.test(String(f.lido_em ?? '')) ? String(f.lido_em) : new Date().toISOString(),
    buscadores: Array.isArray(f.buscadores) ? f.buscadores.map((b) => _txt(b, 30)).filter(Boolean) : null,
    documento: _txt(f.documento, 300),
  }
}

/** Valor "presente" (o que a ficha de fato informa). */
const _presente = (v) => v !== null && v !== undefined && !(typeof v === 'string' && !v.trim()) && !(Array.isArray(v) && !v.length)

/** Mesmo valor? Número com tolerância de 0,5 %; texto sem caixa/espaço. */
export function mesmoValorFicha(a, b) {
  const na = Number(a); const nb = Number(b)
  if (Number.isFinite(na) && Number.isFinite(nb) && String(a).trim() !== '' && String(b).trim() !== '') {
    return na === nb || Math.abs(na - nb) <= Math.max(Math.abs(na), Math.abs(nb)) * 0.005
  }
  const t = (v) => String(Array.isArray(v) ? v.join('/') : v).trim().toLowerCase().replace(/\s+/g, ' ')
  return t(a) === t(b)
}

/**
 * Diferenças entre duas leituras de ficha (versões diferentes do documento).
 * @returns {Array<{campo, adotado, anterior}>}
 */
export function divergenciasEntre(especAdotada = {}, especOutra = {}) {
  const out = []
  for (const campo of Object.keys({ ...especAdotada, ...especOutra })) {
    const a = especAdotada?.[campo]; const b = especOutra?.[campo]
    if (_presente(a) && _presente(b) && !mesmoValorFicha(a, b)) out.push({ campo, adotado: a, anterior: b })
  }
  return out
}

/**
 * Monta a ficha v1. `versoes` = outras leituras (do mesmo modelo) consideradas
 * e não adotadas — cada uma com fonte e especificações, para registrar a diferença.
 */
export function montarFichaTexto({ fabricante, modelo, especificacoes, fonte, variantes = [], versoes = [] }) {
  const espec = {}
  for (const [k, v] of Object.entries(especificacoes || {})) if (/^[a-z][a-z0-9_]{0,59}$/.test(k) && _presente(v)) espec[k] = v
  const outras = (versoes || []).filter((x) => x?.especificacoes).map((x) => {
    const f = _fonte(x.fonte)
    return { fonte: f, divergencias: divergenciasEntre(espec, x.especificacoes) }
  })
  return {
    formato: FORMATO_FICHA,
    fabricante: _txt(fabricante, 120),
    modelo: _txt(modelo, 120),
    variantes_no_documento: (variantes || []).map((v) => _txt(String(v), 120)).filter(Boolean).slice(0, 40),
    fonte: _fonte(fonte),
    especificacoes: espec,
    versoes_consideradas: outras,
  }
}

/**
 * Valida a ficha que volta da tela para ser gravada. Normaliza (não confia
 * no que veio) e recusa o que não tem a forma v1 ou passa do limite.
 * @returns {{ok:true, ficha:object} | {ok:false, erro:string}}
 */
export function validarFichaTexto(entrada) {
  if (!entrada || typeof entrada !== 'object' || Array.isArray(entrada)) return { ok: false, erro: 'Ficha ausente.' }
  if (entrada.formato !== FORMATO_FICHA) return { ok: false, erro: `Formato da ficha deve ser ${FORMATO_FICHA}.` }
  if (!entrada.especificacoes || typeof entrada.especificacoes !== 'object') return { ok: false, erro: 'Ficha sem especificações.' }
  const ficha = montarFichaTexto({
    fabricante: entrada.fabricante, modelo: entrada.modelo, especificacoes: entrada.especificacoes,
    fonte: entrada.fonte, variantes: entrada.variantes_no_documento,
    versoes: (entrada.versoes_consideradas || []).map((v) => ({ fonte: v.fonte, especificacoes: null })),
  })
  // divergências já calculadas no servidor voltam como vieram, normalizadas
  ficha.versoes_consideradas = (Array.isArray(entrada.versoes_consideradas) ? entrada.versoes_consideradas : []).slice(0, 10).map((v) => ({
    fonte: _fonte(v?.fonte),
    divergencias: (Array.isArray(v?.divergencias) ? v.divergencias : []).slice(0, 80)
      .filter((d) => /^[a-z][a-z0-9_]{0,59}$/.test(String(d?.campo ?? '')))
      .map((d) => ({ campo: d.campo, adotado: d.adotado ?? null, anterior: d.anterior ?? null })),
  }))
  if (!Object.keys(ficha.especificacoes).length) return { ok: false, erro: 'Ficha sem especificações.' }
  if (Buffer.byteLength(JSON.stringify(ficha)) > LIMITE_FICHA_BYTES) return { ok: false, erro: 'Ficha grande demais (limite 64 KB).' }
  return { ok: true, ficha }
}

/**
 * Nova ficha sobre a antiga: a antiga entra em `versoes_consideradas` (com as
 * diferenças) se for OUTRO documento. Mesmo documento (mesmo hash) = só troca.
 */
export function sucederFicha(antiga, nova) {
  if (!antiga?.especificacoes) return nova
  if (antiga.fonte?.sha256 && antiga.fonte.sha256 === nova.fonte?.sha256) return nova
  const jaTem = (nova.versoes_consideradas || []).some((v) => v.fonte?.sha256 && v.fonte.sha256 === antiga.fonte?.sha256)
  if (jaTem) return nova
  const anterior = { fonte: antiga.fonte, divergencias: divergenciasEntre(nova.especificacoes, antiga.especificacoes) }
  return { ...nova, versoes_consideradas: [anterior, ...(nova.versoes_consideradas || [])].slice(0, 10) }
}

/** Markdown legível derivado da ficha (nunca guardado). */
export function fichaParaMarkdown(ficha) {
  if (!ficha?.especificacoes) return ''
  const f = ficha.fonte || {}
  const v = (x) => (Array.isArray(x) ? x.join('/') : typeof x === 'object' && x !== null ? JSON.stringify(x) : String(x))
  const L = [
    `# ${ficha.fabricante ?? ''} ${ficha.modelo ?? ''} — ficha do fabricante`.trim(), '',
    `- Fonte: ${f.url ?? f.documento ?? f.origem ?? '—'}`,
    `- Data do documento: ${f.data_documento ?? 'não identificada'}`,
    `- Impressão digital (SHA-256): ${f.sha256 ? `\`${f.sha256}\`` : '—'}`,
    `- Lida em: ${f.lido_em ?? '—'}${f.buscadores?.length ? ` · localizada por ${f.buscadores.join(' + ')}` : ''}`,
    '- O PDF não é guardado; este texto é a leitura dele.', '',
  ]
  if (ficha.variantes_no_documento?.length > 1) L.push(`O documento traz ${ficha.variantes_no_documento.length} modelos: ${ficha.variantes_no_documento.join(', ')}.`, '')
  L.push('| Campo | Valor |', '|---|---|', ...Object.entries(ficha.especificacoes).map(([k, x]) => `| ${k} | ${v(x).replace(/\|/g, '/')} |`), '')
  for (const ver of ficha.versoes_consideradas || []) {
    if (!ver.divergencias?.length) continue
    L.push(`## Diferenças para a versão ${ver.fonte?.data_documento ?? ver.fonte?.url ?? 'anterior'}`, '',
      '| Campo | Adotado | Essa versão |', '|---|---|---|',
      ...ver.divergencias.map((d) => `| ${d.campo} | ${v(d.adotado)} | ${v(d.anterior)} |`), '')
  }
  return L.join('\n')
}

/**
 * Data do documento: da URL (/2024/04/10/), do metadado do PDF (/CreationDate,
 * /ModDate) ou do Last-Modified. A mais confiável primeiro. null se nenhuma.
 */
export function dataDoDocumento({ url = null, bytes = null, lastModified = null } = {}) {
  const m = String(url ?? '').match(/\/(20\d{2})[/_-](0[1-9]|1[0-2])(?:[/_-](0[1-9]|[12]\d|3[01]))?\//)
  if (m) return `${m[1]}-${m[2]}-${m[3] ?? '01'}`
  if (bytes && Buffer.isBuffer(bytes)) {
    const cabeca = bytes.subarray(0, 4096).toString('latin1') + bytes.subarray(Math.max(0, bytes.length - 8192)).toString('latin1')
    const d = cabeca.match(/\/(?:ModDate|CreationDate)\s*\(D:(20\d{2})(\d{2})(\d{2})/)
    if (d) return `${d[1]}-${d[2]}-${d[3]}`
  }
  const lm = lastModified ? new Date(lastModified) : null
  return lm && !Number.isNaN(lm.getTime()) ? lm.toISOString().slice(0, 10) : null
}
