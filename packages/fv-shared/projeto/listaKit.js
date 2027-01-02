/**
 * listaKit.js — tabela de preços de kit FV do distribuidor — P1-COT-LISTA-01.
 *
 * Uma linha da planilha vira um kit ou vira ERRO com o motivo. Número que dá para
 * ler de dois jeitos é erro, nunca palpite. Célula de compatibilidade vazia
 * (telhado, fases, tensão, UF) é "confirmar com o distribuidor", nunca "serve".
 *
 * A busca mostra o kit igual ou logo acima da necessidade e o mais próximo abaixo.
 * Só kits que existem na lista: nada é interpolado.
 *
 * Célula: string | number | { data } | { erro } | null (ver dominio/arquivos/xlsx).
 * Puro: sem React, sem Mongoose, sem I/O.
 */
import { lerNumeroBr } from '../utils/numeroBr.js'
import { TIPOS_TELHADO } from '../equipamentos/telhado.js'
import { UFS } from './cotacaoKit.js'
import { PRECO_VALE_DIAS, dataValida, hojeEmFortaleza, somarDias } from './respostaKit.js'

const campo = (c, rotulo, ...outros) => Object.freeze({ campo: c, rotulo, nomes: Object.freeze([c.replace(/_/g, ' '), ...outros]) })
/** Modelo oficial, na ordem das colunas. `nomes`: títulos que reconheço sozinho; o resto a pessoa indica. */
export const CAMPOS_LISTA = Object.freeze([
  campo('tipo', 'Tipo (string ou micro)', 'topologia', 'tipo de kit', 'tipo kit', 'tipo inversor'),
  campo('marca_inversor', 'Marca do inversor', 'fabricante inversor', 'marca do inversor'),
  campo('modelo_inversor', 'Modelo do inversor', 'inversor', 'microinversor', 'modelo do inversor', 'modelo micro'),
  campo('qtd_inversor', 'Quantidade de inversores', 'qtd de inversores', 'qtd inversores', 'quantidade inversor', 'quantidade inversores', 'quantidade de inversores', 'qtd micro', 'qtd micros'),
  campo('marca_modulo', 'Marca do módulo', 'fabricante modulo', 'marca do modulo', 'marca painel', 'marca placa'),
  campo('modelo_modulo', 'Modelo do módulo', 'modulo', 'painel', 'placa', 'modelo do modulo', 'modelo painel'),
  campo('potencia_modulo_wp', 'Potência do módulo (Wp)', 'potencia modulo', 'potencia do modulo', 'potencia modulo w', 'potencia painel', 'potencia placa', 'wp modulo'),
  campo('qtd_modulos', 'Quantidade de módulos', 'qtd modulo', 'quantidade modulos', 'quantidade de modulos', 'qtd paineis', 'quantidade paineis', 'qtd placas', 'quantidade placas'),
  campo('kwp', 'Potência do kit (kWp)', 'potencia kwp', 'potencia do kit', 'potencia kit', 'potencia kit kwp', 'potencia total kwp', 'potencia do sistema', 'kwp kit'),
  campo('tipo_telhado', 'Telhado / estrutura', 'telhado', 'estrutura', 'tipo de telhado', 'tipo estrutura', 'tipo de estrutura'),
  campo('fases', 'Fases', 'fase', 'ligacao', 'rede'),
  campo('tensao', 'Tensão da rede (V)', 'tensao v', 'voltagem', 'tensao rede', 'tensao ca'),
  campo('preco', 'Preço', 'valor', 'preco a vista', 'valor a vista', 'preco r', 'valor r', 'preco kit', 'valor kit', 'valor do kit', 'preco do kit', 'preco total', 'valor total'),
  campo('uf', 'UF atendida', 'estado', 'ufs', 'estados', 'regiao'),
  campo('validade', 'Validade', 'valido ate', 'validade ate', 'vencimento', 'valida ate'),
])
const ROTULO = Object.fromEntries(CAMPOS_LISTA.map((c) => [c.campo, c.rotulo]))
/** Podem valer para a aba inteira (aba "Micro", aba "Solplanet"), quando não há coluna. */
export const FIXOS_LISTA = Object.freeze(['tipo', 'marca_inversor', 'marca_modulo', 'tipo_telhado', 'fases', 'tensao', 'uf'])
export const MAX_LINHAS_LISTA = 5000
export const CONFIRMAR = 'confirmar com o distribuidor'

const MAX_TEXTO = 200
const norm = (v) => String(v ?? '').slice(0, MAX_TEXTO).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const r2 = (n) => Math.round(n * 100) / 100
const br = (n) => n.toLocaleString('pt-BR', { maximumFractionDigits: 3 })
const vazia = (c) => c === null || c === undefined || c === ''
const textoDe = (c) => (vazia(c) ? null : typeof c === 'object' ? null : String(c).replace(/\s+/g, ' ').trim().slice(0, MAX_TEXTO) || null)
const mostra = (c) => (c && typeof c === 'object' ? c.data?.split('-').reverse().join('/') ?? '' : String(c).slice(0, 40))
/** Chave de nomes livres: "Lista  Micro" e "lista micro" são a mesma. */
export const chaveNome = norm

// ─── Colunas ────────────────────────────────────────────────────────────────
const MAX_BUSCA_TITULO = 20
/** Coluna de cada campo pelo título. Dois títulos para o mesmo campo = não sei: fica sem. */
function colunasPeloTitulo(titulos) {
  const r = {}
  const t = titulos.map(norm)
  for (const { campo: c, nomes } of CAMPOS_LISTA) {
    const achadas = t.flatMap((x, i) => (x && nomes.includes(x) ? [i] : []))
    if (achadas.length === 1) r[c] = achadas[0]
  }
  return r
}
/** Linha de títulos mais provável e as colunas que reconheço nela. */
export function sugerirAba(aba) {
  let melhor = { cabecalho: 0, colunas: {} }
  aba.linhas.slice(0, MAX_BUSCA_TITULO).forEach((l, i) => {
    const colunas = colunasPeloTitulo(l)
    if (Object.keys(colunas).length > Object.keys(melhor.colunas).length) melhor = { cabecalho: i, colunas }
  })
  const n = norm(aba.nome)
  const tipo = /\bmicros?\b|microinversor/.test(n) ? 'micro' : /\bstrings?\b/.test(n) ? 'string' : null
  const fixos = tipo && melhor.colunas.tipo === undefined ? { tipo } : {}
  return { nome: aba.nome, usar: Object.keys(melhor.colunas).length >= 3, ...melhor, fixos, origem: 'sugestao' }
}
/** O que a pessoa confirmou da última vez, achado pelo TÍTULO da coluna: mudar a ordem não atrapalha. */
export function reaproveitarAba(aba, salvo) {
  if (!salvo) return null
  if (!salvo.usar) return { ...sugerirAba(aba), usar: false, origem: 'salvo' }
  const quer = Object.entries(salvo.titulos ?? {})
  for (let i = 0; i < Math.min(MAX_BUSCA_TITULO, aba.linhas.length); i++) {
    const t = aba.linhas[i].map(norm)
    const colunas = {}
    for (const [c, titulo] of quer) { const onde = t.flatMap((x, k) => (x === titulo ? [k] : [])); if (titulo && onde.length === 1) colunas[c] = onde[0] }
    if (quer.length && Object.keys(colunas).length === quer.length) return { nome: aba.nome, usar: true, cabecalho: i, colunas, fixos: salvo.fixos ?? {}, origem: 'salvo' }
  }
  return null
}

/** Confere o que a tela mandou sobre abas e colunas. @returns {{ abas, erros }} */
export function validarMapa(entrada, abas) {
  const erros = []
  const r = (Array.isArray(entrada) ? entrada : []).slice(0, 30).flatMap((m) => {
    const aba = abas.find((a) => a.nome === m?.nome)
    if (!aba) return []
    if (m.usar !== true) return [{ nome: aba.nome, usar: false, cabecalho: 0, colunas: {}, titulos: {}, fixos: {} }]
    const cabecalho = Number.isInteger(m.cabecalho) && m.cabecalho >= 0 && m.cabecalho < aba.linhas.length ? m.cabecalho : null
    if (cabecalho === null) { erros.push(`Aba "${aba.nome}": diga em qual linha estão os títulos.`); return [] }
    const colunas = {}; const titulos = {}; const fixos = {}; const usadas = new Map()
    for (const { campo: c } of CAMPOS_LISTA) {
      const k = m.colunas?.[c]
      if (Number.isInteger(k) && k >= 0 && k < 100) {
        if (usadas.has(k)) erros.push(`Aba "${aba.nome}": a mesma coluna está em "${ROTULO[usadas.get(k)]}" e "${ROTULO[c]}".`)
        usadas.set(k, c); colunas[c] = k; titulos[c] = norm(aba.linhas[cabecalho][k])
      } else if (FIXOS_LISTA.includes(c) && textoDe(m.fixos?.[c])) {
        fixos[c] = textoDe(m.fixos[c])
        const e = LER[c]?.(fixos[c])?.erro
        if (e) erros.push(`Aba "${aba.nome}": ${e}`)
      }
    }
    if (colunas.preco === undefined) erros.push(`Aba "${aba.nome}": diga qual coluna é o preço.`)
    if (colunas.kwp === undefined && (colunas.qtd_modulos === undefined || colunas.potencia_modulo_wp === undefined)) erros.push(`Aba "${aba.nome}": diga qual coluna é a potência do kit (kWp), ou a quantidade e a potência dos módulos.`)
    if (colunas.tipo === undefined && !fixos.tipo) erros.push(`Aba "${aba.nome}": diga se os kits são string ou micro.`)
    return [{ nome: aba.nome, usar: true, cabecalho, colunas, titulos, fixos }]
  })
  if (!erros.length && !r.some((a) => a.usar)) erros.push('Escolha ao menos uma aba.')
  return { abas: r, erros }
}

// ─── Célula → valor. Cada leitor devolve { v } ou { erro }. ─────────────────
function numero(c, rotulo, unidades = {}) {
  if (typeof c === 'object') return { erro: `${rotulo}: esperava um número e veio uma data.` }
  if (typeof c === 'number') return { v: c }
  const m = /^\s*(?:R\$)?\s*([\d.,\s\u00a0]*\d)\s*([a-z$]*)\.?\s*$/i.exec(c)
  const fator = m ? (m[2] === '' ? 1 : unidades[m[2].toLowerCase()]) : undefined
  if (fator === undefined) return { erro: `${rotulo}: não entendi "${mostra(c)}".` }
  const n = lerNumeroBr(m[1])
  if (!Number.isFinite(n)) return { erro: `${rotulo}: "${mostra(c)}" pode ser lido de dois jeitos. Escreva com vírgula nos decimais, como 1.234,50.`, duplo: m[1].replace(/\s/g, ''), fator }
  return { v: n * fator }
}
const inteiro = (c, rotulo) => {
  const r = numero(c, rotulo, { un: 1, und: 1, unid: 1, unidade: 1, unidades: 1, x: 1, 'pç': 1, pc: 1, 'pçs': 1, pcs: 1 })
  return r.erro || (Number.isInteger(r.v) && r.v >= 1 && r.v <= 100000) ? r : { erro: `${rotulo}: "${mostra(c)}" não é uma quantidade.` }
}
const TELHADOS = [['Fibrocimento', /fibro|eternit|brasilit/], ['Cerâmico', /ceram|colonial/], ['Metálico', /metalic|trapezoidal|zinco|sanduiche/], ['Laje', /\blaje/], ['Solo', /\bsolo\b/]]
  .filter(([t]) => TIPOS_TELHADO.some((x) => x.valor === t))
const REGIOES = {
  n: ['AC', 'AM', 'AP', 'PA', 'RO', 'RR', 'TO'], ne: ['AL', 'BA', 'CE', 'MA', 'PB', 'PE', 'PI', 'RN', 'SE'],
  co: ['DF', 'GO', 'MT', 'MS'], sul: ['PR', 'RS', 'SC'], sudeste: ['ES', 'MG', 'RJ', 'SP'],
}
const NOME_REGIAO = { norte: REGIOES.n, nordeste: REGIOES.ne, ne: REGIOES.ne, 'centro oeste': REGIOES.co, sul: REGIOES.sul, sudeste: REGIOES.sudeste }
const TENSOES = [127, 220, 380, 440, 480, 800]
const PARES = { '127/220': 220, '220/380': 380, '254/440': 440, '277/480': 480 }

const LER = {
  tipo(c) {
    const t = norm(textoDe(c))
    const micro = /\bmicros?\b|microinversor/.test(t); const string = /\bstrings?\b/.test(t)
    if (/hibrid|off ?grid|bateria/.test(t) || micro === string) return { erro: `Tipo: "${mostra(c)}" não é string nem micro.` }
    return { v: micro ? 'micro' : 'string' }
  },
  /** Fases escritas: lista. Texto que não reconheço fica guardado para mostrar, sem virar "serve". */
  fases(c) {
    const t = norm(textoDe(c))
    const v = [['monofásica', /mono|^1$|\b1 ?f\b/], ['bifásica', /\bbi|^2$|\b2 ?f\b/], ['trifásica', /\btri|^3$|\b3 ?f\b/]].filter(([, r]) => r.test(t)).map(([f]) => f)
    return v.length ? { v } : { v: [], texto: textoDe(c) }
  },
  tensao(c) {
    if (typeof c === 'object') return { erro: 'Tensão: esperava um número e veio uma data.' }
    const t = String(c).replace(/\s|v(?:olts|ca|ac)?\b/gi, '')
    if (/^\d+$/.test(t)) return TENSOES.includes(Number(t)) ? { v: Number(t) } : { v: null, texto: textoDe(c) }
    const par = /^(\d{3})[/\-](\d{3})$/.exec(t)
    return par ? { par: `${par[1]}/${par[2]}`, texto: textoDe(c) } : { v: null, texto: textoDe(c) }
  },
  tipo_telhado(c) {
    const t = norm(textoDe(c))
    const v = TELHADOS.filter(([, r]) => r.test(t)).map(([x]) => x)
    return v.length && !/\bsem\b|\bexceto\b|\bmenos\b|\bnao\b/.test(t) ? { v } : { v: [], texto: textoDe(c) }
  },
  uf(c) {
    const s = String(textoDe(c) ?? '')
    if (/^(todas?|todos|brasil|br|nacional|todo o brasil|todos os estados)$/.test(norm(s))) return { v: [...UFS] }
    const v = new Set()
    for (const p of s.split(/[,;/|+\n]|\s+e\s+/).flatMap((x) => (NOME_REGIAO[norm(x)] ? [x] : x.trim().split(/\s+/)))) {
      const u = p.trim().toUpperCase()
      if (!u) continue
      if (UFS.includes(u)) v.add(u)
      else if (NOME_REGIAO[norm(p)]) NOME_REGIAO[norm(p)].forEach((x) => v.add(x))
      else return { erro: `UF: não entendi "${mostra(c)}".` }
    }
    return v.size ? { v: [...v] } : { erro: `UF: não entendi "${mostra(c)}".` }
  },
  validade(c) {
    const t = typeof c === 'object' ? c.data : String(c).replace(/^\s*(?:v[aá]lid[oa]\s*)?(?:at[eé]\s*)?/i, '').trim()
    const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/.exec(t)
    const iso = m ? `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : t
    return dataValida(iso) ? { v: iso } : { erro: `Validade: não entendi "${mostra(c)}". Use dia/mês/ano.` }
  },
}
const KWP = { kwp: 1, kw: 1, wp: 0.001, w: 0.001 }
const WP = { wp: 1, w: 1, kwp: 1000, kw: 1000 }

/** Potência do kit. "5.625" é dúbio sozinho; quantidade × módulo diz qual das leituras é a certa. */
function kwpDoKit(c, calculado) {
  if (vazia(c)) return calculado === null ? { erro: 'Potência do kit (kWp): vazia.' } : { v: calculado }
  const r = numero(c, ROTULO.kwp, KWP)
  if (r.duplo && calculado !== null) {
    const certas = [Number(r.duplo), Number(r.duplo.replace('.', ''))].map((n) => n * r.fator).filter((n) => Math.abs(n - calculado) <= Math.max(0.02, calculado * 0.01))
    if (certas.length === 1) return { v: calculado }
  }
  if (r.erro) return r
  if (calculado !== null && Math.abs(r.v - calculado) > Math.max(0.02, calculado * 0.01)) return { erro: `Potência: a lista diz ${br(r.v)} kWp, mas os módulos somam ${br(calculado)} kWp.` }
  return { v: calculado ?? r.v }
}

/** Uma linha → { kit } | { erros }. `ler(campo)` devolve a célula. */
export function lerLinha(ler) {
  const erros = []
  const pega = (c, leitor, obrigatorio = false) => {
    const cel = ler(c)
    if (vazia(cel)) { if (obrigatorio) erros.push(`${ROTULO[c]}: vazio.`); return { v: null } }
    if (typeof cel === 'object' && cel.erro) { erros.push(`${ROTULO[c]}: ${cel.erro}.`); return { v: null, falhou: true } }
    const r = leitor(cel)
    if (r.erro) { erros.push(r.erro); return { v: null, falhou: true } }
    return r
  }
  const txt = (c) => pega(c, (x) => (typeof x === 'object' ? { erro: `${ROTULO[c]}: esperava texto e veio uma data.` } : { v: textoDe(x) })).v
  const tipo = pega('tipo', LER.tipo, true).v
  const qm = pega('qtd_modulos', (c) => inteiro(c, ROTULO.qtd_modulos))
  const wp = pega('potencia_modulo_wp', (c) => { const r = numero(c, ROTULO.potencia_modulo_wp, WP); return r.erro || (r.v >= 50 && r.v <= 1500) ? r : { erro: `${ROTULO.potencia_modulo_wp}: ${br(r.v)} W não parece um módulo.` } })
  const calculado = qm.v && wp.v ? Math.round(qm.v * wp.v) / 1000 : null
  let kwp = null
  const ck = ler('kwp')
  if (!qm.falhou && !wp.falhou) {
    const r = ck && typeof ck === 'object' ? { erro: `${ROTULO.kwp}: ${ck.erro ?? 'esperava um número e veio uma data'}.` } : kwpDoKit(ck, calculado)
    if (r.erro) erros.push(r.erro)
    else if (!(r.v > 0 && r.v < 100000)) erros.push(`${ROTULO.kwp}: precisa ser maior que zero.`)
    else kwp = Math.round(r.v * 1000) / 1000
  }
  const preco = pega('preco', (c) => { const r = numero(c, ROTULO.preco, { reais: 1 }); return r.erro || r.v > 0 ? r : { erro: 'Preço: precisa ser maior que zero.' } }, true).v
  const fases = pega('fases', LER.fases)
  const tensao = pega('tensao', LER.tensao)
  let tensao_v = tensao.v ?? null
  if (tensao.par) {
    // 220/380 é fase-neutro/fase-fase: só dá para saber qual vale sabendo as fases.
    const f = fases.v ?? []
    if (!PARES[tensao.par]) erros.push(`Tensão: não entendi "${tensao.texto}".`)
    else if (f.length === 1 && f[0] === 'trifásica') tensao_v = PARES[tensao.par]
    else if (f.length === 1 && f[0] === 'monofásica' && tensao.par !== '127/220') tensao_v = Number(tensao.par.slice(0, 3))
    else erros.push(`Tensão: "${tensao.texto}" pode ser lida de dois jeitos. Escreva só a tensão da rede do kit.`)
  }
  const telhado = pega('tipo_telhado', LER.tipo_telhado)
  const uf = pega('uf', LER.uf)
  const kit = {
    tipo, marca_inversor: txt('marca_inversor'), modelo_inversor: txt('modelo_inversor'), qtd_inversor: pega('qtd_inversor', (c) => inteiro(c, ROTULO.qtd_inversor)).v,
    marca_modulo: txt('marca_modulo'), modelo_modulo: txt('modelo_modulo'), potencia_modulo_wp: wp.v, qtd_modulos: qm.v, kwp,
    telhados: telhado.v ?? [], fases: fases.v ?? [], tensao_v, ufs: uf.v ?? [], preco: preco === null ? null : r2(preco), validade_em: pega('validade', LER.validade).v,
    // O que estava escrito e não reconheci: aparece na tela, ao lado de "confirmar".
    escrito: Object.fromEntries([['telhado', telhado], ['fases', fases], ['tensao', tensao_v === null ? tensao : {}]].filter(([, x]) => x.texto).map(([k, x]) => [k, x.texto])),
  }
  return erros.length ? { erros: [...new Set(erros)] } : { kit }
}

/** Planilha inteira, com o mapa confirmado. Linha vazia ou só de título é ignorada, e contada. */
export function lerLista(abas, mapa) {
  const kits = []; const erros = []; let ignoradas = 0; const vistas = new Map()
  for (const m of mapa.filter((x) => x.usar)) {
    const aba = abas.find((a) => a.nome === m.nome)
    if (!aba) continue
    const largura = aba.linhas[m.cabecalho].length
    for (let i = m.cabecalho + 1; i < aba.linhas.length; i++) {
      const l = aba.linhas[i] ?? []
      const cheias = l.filter((c) => !vazia(c)).length
      if (cheias === 0) continue
      const linha = i + 1
      if (cheias === 1) { ignoradas++; continue }
      if (aba.csv && l.slice(largura).some((c) => !vazia(c))) { erros.push({ aba: aba.nome, linha, motivos: ['Tem mais colunas que os títulos. Número com vírgula precisa estar entre aspas, ou use ponto e vírgula para separar.'] }); continue }
      const r = lerLinha((c) => (m.colunas[c] !== undefined ? l[m.colunas[c]] : m.fixos[c]) ?? null)
      if (r.erros) { erros.push({ aba: aba.nome, linha, motivos: r.erros }); continue }
      const k = JSON.stringify(r.kit)
      if (vistas.has(k)) { erros.push({ aba: aba.nome, linha, motivos: [`Igual à linha ${vistas.get(k)}.`] }); continue }
      vistas.set(k, `${linha} (${aba.nome})`)
      kits.push({ aba: aba.nome, linha, ...r.kit })
    }
  }
  return { kits, erros, ignoradas }
}

// ─── Validade e busca ───────────────────────────────────────────────────────
/** Até que dia o preço vale: o da linha, o da lista, ou 30 dias da publicação. */
export const valeAte = (kit, lista) => kit.validade_em ?? lista.valida_ate ?? somarDias(hojeEmFortaleza(new Date(lista.publicada_em)), PRECO_VALE_DIAS)
export const kitVencido = (kit, lista, agora = new Date()) => hojeEmFortaleza(agora) > valeAte(kit, lista)

/** @returns {null | string[]} null = não serve; lista = o que falta confirmar. */
function compativel(kit, f) {
  const confirmar = []
  const confere = (pedido, tem, nome) => {
    if (tem.length === 0) { confirmar.push(nome); return true }
    return !pedido || tem.includes(pedido)
  }
  if (f.tipo && kit.tipo !== f.tipo) return null
  if (!confere(f.telhado, kit.telhados, 'telhado') || !confere(f.fases, kit.fases, 'fases')
    || !confere(f.tensao_v, kit.tensao_v === null ? [] : [kit.tensao_v], 'tensão') || !confere(f.uf, kit.ufs, 'UF')) return null
  return confirmar
}

/**
 * Para cada distribuidor: o kit igual ou imediatamente acima e o mais próximo
 * abaixo. Potência empatada devolve todos, do mais barato ao mais caro.
 * @param listas [{ _id, distribuidor, escopo, versao, publicada_em, valida_ate, kits }] — só as vigentes
 */
export function buscarKits({ listas, filtros = {}, kwp, agora = new Date() }) {
  const por = new Map(); let vencidos = 0; let fora = 0
  for (const lista of listas) {
    for (const k of lista.kits) {
      if (kitVencido(k, lista, agora)) { vencidos++; continue }
      const confirmar = compativel(k, filtros)
      if (confirmar === null) { fora++; continue }
      const { _id: id, nome } = lista.distribuidor
      if (!por.has(id)) por.set(id, { distribuidor: { _id: id, nome }, kits: [] })
      por.get(id).kits.push({ ...k, lista_id: lista._id, escopo: lista.escopo, versao: lista.versao, publicada_em: lista.publicada_em,
        vale_ate: valeAte(k, lista), sem_validade: !(k.validade_em ?? lista.valida_ate), confirmar, r_wp: r2(k.preco / (k.kwp * 1000)) })
    }
  }
  const FOLGA = 0.005   // 9,76 pedido e 9,760 na lista são o mesmo
  const do_valor = (kits, v) => (v === undefined ? [] : kits.filter((k) => Math.abs(k.kwp - v) < 1e-9).sort((a, b) => a.preco - b.preco))
  const resultados = [...por.values()].map(({ distribuidor, kits }) => {
    const pot = [...new Set(kits.map((k) => k.kwp))].sort((a, b) => a - b)
    return { distribuidor, acima: do_valor(kits, pot.find((p) => p >= kwp - FOLGA)), abaixo: do_valor(kits, pot.filter((p) => p < kwp - FOLGA).at(-1)) }
  }).sort((a, b) => (a.acima[0]?.preco ?? Infinity) - (b.acima[0]?.preco ?? Infinity) || a.distribuidor.nome.localeCompare(b.distribuidor.nome))
  return { resultados, vencidos, fora }
}

/** Kit da lista → campos da proposta. O que a lista não diz fica null. */
export function propostaDoKit(kit, lista) {
  return {
    topologia: kit.tipo,
    modulos: [{ marca: kit.marca_modulo, modelo: kit.modelo_modulo, potencia_wp: kit.potencia_modulo_wp, quantidade: kit.qtd_modulos, equipamento_id: null }],
    inversores: [{ marca: kit.marca_inversor, modelo: kit.modelo_inversor, potencia_kw: null, quantidade: kit.qtd_inversor, equipamento_id: null }],
    estrutura: null, cabos: null, protecoes: null, kwp_informado: kit.kwp, valor_kit: kit.preco, frete: null, total: null, prazo_dias: null,
    validade_em: kit.validade_em ?? lista.valida_ate ?? null, emitido_em: hojeEmFortaleza(new Date(lista.publicada_em)), numero: null,
    observacao: `Lista de preços "${lista.escopo}", versão ${lista.versao}, aba ${kit.aba}, linha ${kit.linha}.`,
  }
}
