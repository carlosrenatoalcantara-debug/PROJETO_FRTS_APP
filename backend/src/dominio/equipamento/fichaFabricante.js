/**
 * fichaFabricante.js — regras puras da busca na FICHA DO FABRICANTE (AE, modo web).
 *
 * O operador abre um equipamento com cadastro incompleto e pede ao sistema que
 * leia a ficha técnica oficial. Daqui sai só o que é REGRA (sem I/O):
 *
 *   • de onde vem o documento, em ordem de confiança;
 *   • qual variante do PDF é o modelo cadastrado (nunca "a primeira");
 *   • quais URLs o servidor aceita baixar (nada de rede interna);
 *   • como a proveniência por campo é mesclada no cadastro.
 *
 * Origem: porta das peças do AE (`aeAlvosCatalogo.escolherVariante`,
 * `aeWebProvider.localizarDocumento`) de feat/ae-auditoria-v2, sem a Auditoria
 * Rápida do catálogo inteiro. Nada aqui grava: a proposta volta à tela e só o
 * operador decide o que entra no cadastro.
 */

export const ORIGEM_DOCUMENTO = Object.freeze({
  ENVIADO: 'pdf_enviado',                  // o operador anexou agora
  URL_INFORMADA: 'url_informada',          // o operador colou o link agora
  CATALOGO: 'datasheet_do_catalogo',       // já guardado no equipamento
  URL_CADASTRO: 'url_do_cadastro',         // datasheet_url do equipamento
  BUSCA_WEB: 'busca_web',
  FICHA_GUARDADA: 'ficha_guardada',        // ficha_fabricante (texto) já gravada no equipamento                  // achado pelo AE na web (Gemini/Google, Claude)
})

import { versaoLVDiferente, mesmaMarca } from './identidade.js'
const _chave = (v) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')

/** Diferença de potência que ainda é a mesma placa (W). */
const potenciaIgual = (v, p) => Number(p) > 0 && Number(v?.especificacoes?.potencia_wp) > 0 && Math.abs(Number(v.especificacoes.potencia_wp) - Number(p)) <= 0.5
/** "PU610-625SNM101" com 620 W → "PU620SNM101". Só troca se a potência está dentro da faixa. */
const nomeNaPotencia = (m, p) => String(m ?? '').replace(/(?<!\d)([2-9]\d{2})\s*[-~–/]\s*([2-9]\d{2})(?!\d)/, (t, a, b) => (Number(a) < Number(b) && p >= Number(a) && p <= Number(b) ? String(Math.round(p)) : t))

/** Variante com o nome da potência dela no lugar da faixa (é o que está na etiqueta). */
const comNomeDaPotencia = (v) => { const modelo = nomeNaPotencia(v?.modelo, Number(v?.especificacoes?.potencia_wp)); return modelo === v?.modelo ? v : { ...v, modelo } }

/** Semelhança dos códigos sem a potência (0 a 1, pares de caracteres em comum). */
function semelhanca(a, b, p) {
  const pares = (m) => { const k = _chave(m).replace(String(Math.round(p)), ''); return Array.from({ length: Math.max(0, k.length - 1) }, (_, i) => k.slice(i, i + 2)) }
  const x = pares(a); const resto = pares(b); const total = x.length + resto.length
  let comuns = 0
  for (const s of x) { const i = resto.indexOf(s); if (i >= 0) { comuns++; resto.splice(i, 1) } }
  return total ? (2 * comuns) / total : 0
}
export const MIN_SEMELHANCA = 0.5

/**
 * Placas da MESMA marca e potência com nome parecido ("HN18-72H" × "HN18N-72HT").
 * Não é o modelo: serve para perguntar ao operador o que está na etiqueta, em vez
 * de jogar fora a ficha lida. Nunca é adotada sozinha. Mais parecida primeiro.
 */
export function variantesParecidas(variantes = [], { fabricante, modelo, potenciaWp } = {}) {
  const p = Number(potenciaWp)
  if (!(p > 0) || !modelo) return []
  const vistos = new Set()
  return (Array.isArray(variantes) ? variantes : [])
    .filter((v) => potenciaIgual(v, p) && mesmaMarca(v?.fabricante, fabricante) && !versaoLVDiferente(v?.modelo, modelo))
    .map(comNomeDaPotencia).map((v) => ({ v, s: semelhanca(v.modelo, modelo, p) })).filter((x) => x.s >= MIN_SEMELHANCA).sort((a, b) => b.s - a.s)
    .filter(({ v }) => { const k = _chave(v.modelo); if (vistos.has(k)) return false; vistos.add(k); return true })
    .map(({ v, s }) => ({ variante: v, semelhanca: s }))
}

/**
 * Variante do PDF que corresponde ao modelo cadastrado. Um datasheet de família
 * traz vários modelos (ex.: SUN1300/1600/2000G3); aplicar o errado gravaria a
 * especificação de outro equipamento. Sem correspondência única → null.
 *
 * @param {Array<{modelo:string}>} variantes
 * @param {string} modeloAlvo
 * @param {string} [escolhaDoOperador]  modelo escolhido na tela quando ambíguo
 * @param {{potenciaWp?: number}} [ctx]  módulo: a ficha é da família e cada
 *   potência é uma variante — a potência do cadastro desempata entre elas.
 */
export function escolherVariante(variantes = [], modeloAlvo, escolhaDoOperador = null, { potenciaWp = null } = {}) {
  const lista = Array.isArray(variantes) ? variantes : []
  if (escolhaDoOperador) {
    const k = _chave(escolhaDoOperador)
    return lista.find((v) => _chave(v?.modelo) === k) ?? lista.map(comNomeDaPotencia).find((v) => _chave(v?.modelo) === k) ?? null
  }
  // "ZXNR-BD132 Séries 620W" = "ZXNR-BD132-620W": a palavra série não faz parte do modelo.
  const _chaveV = (m) => _chave(String(m ?? '').replace(/s[ée]ries?/gi, ''))
  const alvo = _chaveV(modeloAlvo)
  if (!alvo || !lista.length) return null
  // "TPS535-550M-144H1": o título da ficha diz a faixa; a coluna lida é a da potência do cadastro.
  const daFaixa = lista.filter((v) => potenciaIgual(v, potenciaWp)).map(comNomeDaPotencia).filter((v) => _chaveV(v.modelo) === alvo)
  if (daFaixa.length === 1) return daFaixa[0]
  // "SUN-35K-G" ⊂ "SUN-35K-G-LV", mas LV (rede 127/220) é outro produto.
  return escolherNaRede(lista.filter((v) => !versaoLVDiferente(v?.modelo, modeloAlvo)), alvo, _chaveV, potenciaWp)
}

function escolherNaRede(lista, alvo, _chaveV, potenciaWp) {
  if (!lista.length) return null
  const exata = lista.filter((v) => _chaveV(v?.modelo) === alvo)
  if (exata.length === 1) return exata[0]
  const contidas = lista.filter((v) => {
    const k = _chaveV(v?.modelo)
    return k && (k.includes(alvo) || alvo.includes(k))
  })
  if (contidas.length === 1) return contidas[0]
  const p = Number(potenciaWp)
  if (!(Number.isFinite(p) && p > 0)) return null
  // Mesma família: o nome da variante sem o número da potência contém o do
  // cadastro (ex.: "TSM-615NEG21C.20" → "TSMNEG21C20" ⊃ "TSMNEG21C"). Nunca
  // se escolhe só pela potência: outro produto pode ter a mesma.
  const semPotencia = (k) => k.replace(String(Math.round(p)), '')
  const mesmaPotencia = lista.filter((v) => {
    const k = _chaveV(v?.modelo)
    const s = semPotencia(k)
    return k && (k.includes(alvo) || alvo.includes(k) || s.includes(alvo) || (s.length >= 4 && alvo.includes(s)))
      && Math.abs(Number(v?.especificacoes?.potencia_wp) - p) <= 0.5
  })
  return mesmaPotencia.length === 1 ? mesmaPotencia[0] : null
}

const PRIVADO_V4 = [
  /^127\./, /^10\./, /^192\.168\./, /^169\.254\./, /^0\./,
  /^172\.(1[6-9]|2\d|3[01])\./, /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
]

/**
 * URL que o servidor aceita baixar: http(s), sem credencial embutida, sem
 * host local/privado. Defesa contra usar o servidor para sondar a rede interna.
 * @returns {{ok:true, url:string} | {ok:false, motivo:string}}
 */
export function urlPermitida(texto) {
  let u
  try { u = new URL(String(texto ?? '').trim()) } catch { return { ok: false, motivo: 'Link inválido.' } }
  if (!['http:', 'https:'].includes(u.protocol)) return { ok: false, motivo: 'Use um link http(s).' }
  if (u.username || u.password) return { ok: false, motivo: 'Link com usuário/senha não é aceito.' }
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  const v6 = h.includes(':')
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')
    || (v6 && (h === '::1' || h === '::' || /^f[cd]/.test(h) || h.startsWith('fe80') || h.includes('::ffff:')))
    || PRIVADO_V4.some((re) => re.test(h)) || /^\d+$/.test(h) || /^0x/.test(h)) {
    return { ok: false, motivo: 'Link para rede interna não é aceito.' }
  }
  return { ok: true, url: u.toString() }
}

/** Assinatura de PDF ("%PDF-") nos primeiros bytes. */
export const ehPdf = (bytes) => Buffer.isBuffer(bytes) && bytes.length > 5
  && bytes.subarray(0, 1024).includes(Buffer.from('%PDF-'))

/**
 * De onde ler a ficha, em ordem: o que o operador mandou agora (PDF, depois
 * link) e, só então, o que o cadastro já tem. `datasheet_url` só conta se for
 * um link de verdade — o catálogo tem textos como "https://www.deye… (datasheet X)".
 *
 * @returns {Array<{origem:string, base64?:string, url?:string}>}
 */
export function fontesDaFicha(equipamento, { urlInformada = null } = {}) {
  const fontes = []
  if (urlInformada) fontes.push({ origem: ORIGEM_DOCUMENTO.URL_INFORMADA, url: urlInformada })
  const b64 = equipamento?.datasheet_original?.conteudo_base64
  if (b64) fontes.push({ origem: ORIGEM_DOCUMENTO.CATALOGO, base64: b64 })
  for (const d of Array.isArray(equipamento?.documentos_tecnicos) ? equipamento.documentos_tecnicos : []) {
    if (/datasheet/i.test(String(d?.tipo ?? '')) && d?.conteudo_base64) {
      fontes.push({ origem: ORIGEM_DOCUMENTO.CATALOGO, base64: d.conteudo_base64 })
    }
  }
  const cad = equipamento?.especificacoes?.datasheet_url ?? equipamento?.datasheet_url
  if (cad && urlPermitida(cad).ok && !/\s/.test(String(cad).trim())) {
    fontes.push({ origem: ORIGEM_DOCUMENTO.URL_CADASTRO, url: String(cad).trim() })
  }
  return fontes
}

const CHAVE_CAMPO = /^[a-z][a-z0-9_]{0,59}$/

/**
 * Mescla proveniência por campo vinda da tela: `{ campo: { fonte, url?, modelo_datasheet?, em? } }`.
 * Ignora o que não tiver essa forma — nunca apaga a proveniência existente.
 */
export function mesclarFonteDados(atual, novo) {
  const base = atual && typeof atual === 'object' && !Array.isArray(atual) ? { ...atual } : {}
  if (!novo || typeof novo !== 'object' || Array.isArray(novo)) return base
  for (const [campo, v] of Object.entries(novo)) {
    if (!CHAVE_CAMPO.test(campo) || !v || typeof v !== 'object' || typeof v.fonte !== 'string' || !v.fonte.trim()) continue
    base[campo] = {
      fonte: v.fonte.slice(0, 80),
      url: typeof v.url === 'string' ? v.url.slice(0, 500) : null,
      modelo_datasheet: typeof v.modelo_datasheet === 'string' ? v.modelo_datasheet.slice(0, 120) : null,
      em: typeof v.em === 'string' && !Number.isNaN(Date.parse(v.em)) ? v.em : new Date().toISOString(),
    }
  }
  return base
}
