/**
 * identidade.js — quando dois cadastros do catálogo são o MESMO equipamento.
 *
 * Casos reais (2026-11-29):
 *   • "SUN2000 G3-US-220" × "SUN2000G3-US-220"  → mesmo modelo, grafia diferente;
 *   • "SUN2000G-US-220"   × "SUN2000G3-US-220"  → provável erro de digitação;
 *   • fabricante "Não especificado no documento" × "Deye" → fabricante ausente.
 *
 * E o que NÃO é o mesmo: SUN1600G3 × SUN1800G3 (outra potência), US-220 × EU-230
 * (outra versão), M200G4 × M2000G4 (número diferente). Por isso a "digitação" só
 * aceita caractere a MAIS/a MENOS, e os números do menor têm de estar todos no
 * maior, na mesma ordem. Também não é digitação quando a ficha do fabricante lista
 * os dois como variantes (X3-ULT-15K × X3-ULT-15KP) ou quando MPPTs, fases ou
 * potência informados diferem.
 *
 * Puro. Nada aqui apaga: o AE só SUGERE quem remover.
 */

const PLACEHOLDER_FABRICANTE = [
  /^n[ãa]o\s+(especificad|informad|identificad|consta|dispon|encontrad)/i,
  /^(not\s+specified|unspecified|unknown|desconhecid[oa]|sem\s+fabricante|fabricante|n\/?[ad]|na|nd|-+|\?+)$/i,
]

/** Fabricante que não diz nada ("Não especificado no documento", "Desconhecido"…). */
export function fabricanteAusente(f) {
  const s = String(f ?? '').trim()
  return !s || PLACEHOLDER_FABRICANTE.some((re) => re.test(s))
}

export const chaveModelo = (m) => String(m ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
// "SolaX Power" = "SolaX", "Kehua Tech" = "Kehua", "Trina Solar" = "Trina": sufixo corporativo não distingue marca.
const SUFIXO_EMPRESA = /\b(power|tech|technology|technologies|solar|energy|new energy|electric|co|ltd|limited|inc|corp|corporation|group|gmbh|s\.?a\.?)\b\.?/gi
export const chaveFabricante = (f) => {
  if (fabricanteAusente(f)) return null
  const base = String(f).toLowerCase()
  const sem = base.replace(SUFIXO_EMPRESA, ' ').replace(/[^a-z0-9]/g, '')
  return sem.length >= 3 ? sem : base.replace(/[^a-z0-9]/g, '')
}

/** Mesma marca com outra grafia ou razão social. Sem marca em um dos lados: false. */
export const mesmaMarca = (a, b) => {
  const x = chaveFabricante(a); const y = chaveFabricante(b)
  if (!x || !y) return false
  // "Ningbo Osda Solar Co., Ltd" traz a marca no meio da razão social.
  const temPalavra = (texto, marca) => marca.length >= 3 && String(texto).toLowerCase().split(/[^a-z0-9]+/).includes(marca)
  return x.startsWith(y) || y.startsWith(x) || temPalavra(a, y) || temPalavra(b, x)
}

const numeros = (chave) => (chave.match(/\d+/g) ?? [])

/** Diferença só por inserção/remoção de UM trecho contíguo curto (≤ 2 caracteres). */
function soInsercao(curta, longa) {
  if (longa.length - curta.length < 1 || longa.length - curta.length > 2) return false
  let i = 0
  while (i < curta.length && curta[i] === longa[i]) i++
  return curta.slice(i) === longa.slice(i + (longa.length - curta.length))
}

/**
 * O que um modelo tem a mais é SUFIXO DE VERSÃO, não erro de digitação
 * (2026-12-31): letras no fim ("S6-GR1P3K" × "S6-GR1P3K-S", "X3-ULT-15K" ×
 * "15KP") ou um trecho só de letras separado no nome ("SUN-20K-G02" ×
 * "SUN-20K-G02-LV" = trifásico 127/220; "PRIMO 5.0-1" × "PRIMO 5.0-1 SC").
 * Fabricante usa essas letras para outro produto (MPPTs, tensão de rede);
 * digitação errada costuma ser no meio ("SUN2000G" × "SUN2000G3").
 */
const trechos = (m) => String(m ?? '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean)
/**
 * Modelo de versão "LV" (Deye SUN-35K-G-LV, SUN-20K-G02-LV): rede 127/220 V ou
 * bateria de baixa tensão — outro produto que o mesmo nome sem "LV" (2026-12-31).
 */
export function modeloLV(modelo) {
  return /(^|[^A-Z0-9])LV($|[^A-Z0-9])|\dLV$/i.test(String(modelo ?? '').trim())
}

/** Um nome tem "LV" e o outro não: são produtos diferentes. */
export const versaoLVDiferente = (a, b) => modeloLV(a) !== modeloLV(b)

export function sufixoDeVersao(modeloCurto, modeloLongo) {
  const curta = chaveModelo(modeloCurto); const longa = chaveModelo(modeloLongo)
  if (longa.length <= curta.length || !longa.startsWith(curta)) {
    // trecho de letras a mais no meio do nome, separado por traço/espaço
    const tc = trechos(modeloCurto); const tl = trechos(modeloLongo)
    if (tl.length !== tc.length + 1) return false
    const extra = tl.find((t, i) => t !== tc[i] && tl.filter((x) => x === t).length > tc.filter((x) => x === t).length)
    return !!extra && /^[A-Z]{1,3}$/.test(extra) && tl.filter((t) => t !== extra).join() === tc.filter((t) => t !== extra).join()
  }
  return /^[A-Z]{1,3}$/.test(longa.slice(curta.length))
}

/** Números do menor são subsequência dos números do maior (2000,220 ⊂ 2000,3,220). */
function numerosCompativeis(curta, longa) {
  const a = numeros(curta); const b = numeros(longa)
  let j = 0
  for (const n of a) { while (j < b.length && b[j] !== n) j++; if (j === b.length) return false; j++ }
  return true
}

/** A ficha do fabricante de algum dos dois lista os dois modelos como variantes distintas. */
function variantesDaFicha(a, b) {
  const ka = chaveModelo(a.modelo); const kb = chaveModelo(b.modelo)
  return [a, b].some((e) => {
    const v = (e?.ficha_fabricante?.variantes_no_documento ?? []).map(chaveModelo)
    return v.includes(ka) && v.includes(kb)
  })
}

// Grandeza que define o equipamento: se os dois cadastros informam e diferem,
// é outro produto (X3-ULT-15K: 2 MPPT × X3-ULT-15KP: 3 MPPT).
const DEFINIDORES = ['n_mppts', 'fases', 'potencia_kw', 'potencia_wp']
function especificacaoDiverge(a, b) {
  const ea = a?.especificacoes ?? {}; const eb = b?.especificacoes ?? {}
  return DEFINIDORES.some((k) => {
    const x = Number(ea[k]); const y = Number(eb[k])
    return Number.isFinite(x) && Number.isFinite(y) && x !== y
  })
}

/**
 * Relação entre dois cadastros do MESMO tipo.
 * @returns {null | 'duplicado' | 'provavel_digitacao'}
 */
export function relacaoEntre(a, b) {
  if (!a || !b || (a.tipo && b.tipo && a.tipo !== b.tipo)) return null
  const fa = chaveFabricante(a.fabricante); const fb = chaveFabricante(b.fabricante)
  if (fa && fb && fa !== fb) return null
  const ka = chaveModelo(a.modelo); const kb = chaveModelo(b.modelo)
  if (ka.length < 4 || kb.length < 4) return null
  if (ka === kb) return 'duplicado'
  const [curta, longa] = ka.length < kb.length ? [ka, kb] : [kb, ka]
  const [mCurto, mLongo] = ka.length < kb.length ? [a.modelo, b.modelo] : [b.modelo, a.modelo]
  if (curta.length >= 8 && soInsercao(curta, longa) && numerosCompativeis(curta, longa)
    && !sufixoDeVersao(mCurto, mLongo) && !variantesDaFicha(a, b) && !especificacaoDiverge(a, b)) return 'provavel_digitacao'
  return null
}

const presente = (v) => v !== null && v !== undefined && !(typeof v === 'string' && !v.trim()) && !(Array.isArray(v) && !v.length)

/** Quantos campos técnicos o cadastro tem preenchidos. */
export const completude = (e) => Object.values(e?.especificacoes ?? {}).filter(presente).length

/**
 * Agrupa repetidos e sugere quem manter. Critério, nesta ordem: em uso em
 * projeto, tem ficha do fabricante guardada, fabricante informado, mais campos
 * preenchidos, mais recente. Em uso NUNCA é sugerido para remoção.
 *
 * @param {Array} equipamentos  [{_id, tipo, fabricante, modelo, especificacoes, ficha_fabricante?, createdAt?}]
 * @param {Record<string, number>} [usos]  _id → nº de projetos que usam
 */
export function agruparRepetidos(equipamentos = [], usos = {}) {
  const lista = equipamentos.filter((e) => e && e._id)
  const pai = new Map(lista.map((e) => [String(e._id), String(e._id)]))
  const raiz = (x) => { while (pai.get(x) !== x) x = pai.get(x); return x }
  const relacoes = new Map()
  // Agrupa por prefixo para não comparar o catálogo inteiro par a par.
  const porPrefixo = new Map()
  for (const e of lista) {
    const k = `${e.tipo ?? ''}|${chaveModelo(e.modelo).slice(0, 4)}`
    if (!porPrefixo.has(k)) porPrefixo.set(k, [])
    porPrefixo.get(k).push(e)
  }
  for (const grupo of porPrefixo.values()) {
    for (let i = 0; i < grupo.length; i++) {
      for (let j = i + 1; j < grupo.length; j++) {
        const r = relacaoEntre(grupo[i], grupo[j])
        if (!r) continue
        const a = raiz(String(grupo[i]._id)); const b = raiz(String(grupo[j]._id))
        if (a !== b) pai.set(b, a)
        relacoes.set(`${grupo[i]._id}|${grupo[j]._id}`, r)
      }
    }
  }
  const grupos = new Map()
  for (const e of lista) {
    const r = raiz(String(e._id))
    if (!grupos.has(r)) grupos.set(r, [])
    grupos.get(r).push(e)
  }
  const nota = (e) => [
    (usos[String(e._id)] ?? 0) > 0 ? 1 : 0,
    e.ficha_fabricante?.formato ? 1 : 0,
    fabricanteAusente(e.fabricante) ? 0 : 1,
    completude(e),
    new Date(e.createdAt ?? 0).getTime() || 0,
  ]
  const compara = (x, y) => { const a = nota(x); const b = nota(y); for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return b[i] - a[i]; return 0 }

  const saida = []
  for (const membros of grupos.values()) {
    if (membros.length < 2) continue
    const ordenados = [...membros].sort(compara)
    const manter = ordenados[0]
    const tipos = new Set([...relacoes.entries()]
      .filter(([k]) => membros.some((m) => k.startsWith(`${m._id}|`)))
      .map(([, v]) => v))
    saida.push({
      relacao: tipos.has('provavel_digitacao') ? 'provavel_digitacao' : 'duplicado',
      manter: String(manter._id),
      itens: ordenados.map((e) => {
        const uso = usos[String(e._id)] ?? 0
        const eManter = e === manter
        return {
          _id: String(e._id), fabricante: e.fabricante, modelo: e.modelo,
          completude: completude(e), tem_ficha: !!e.ficha_fabricante?.formato,
          fabricante_ausente: fabricanteAusente(e.fabricante), em_uso: uso,
          sugestao: eManter ? 'manter' : (uso > 0 ? 'trocar_nos_projetos' : 'remover'),
        }
      }),
    })
  }
  return saida.sort((a, b) => String(a.itens[0].modelo).localeCompare(String(b.itens[0].modelo)))
}
