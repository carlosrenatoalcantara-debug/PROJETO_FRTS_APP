/**
 * modulosDosProjetos.js — módulos usados em projeto que não estão no catálogo (puro).
 *
 * Achado de 2026-12-21: os projetos importados do SolarMarket citam mais de 150
 * modelos sem cadastro (o `equipamento_id` deles aponta para um cadastro que não
 * existe mais). A Safira só olhava o catálogo e nunca os via. Daqui sai a lista
 * de quem pesquisar, do mais usado ao menos usado, e a regra que decide se o
 * cadastro pode nascer sozinho ou espera o operador.
 */
import { chaveModelo, fabricanteAusente, mesmaMarca } from '../equipamento/identidade.js'
import { esperaDaUltima, valoresSuspeitos, duvidasDosPares } from './safira.js'
import { STATUS_PROPOSTA } from '../../models/Safira.js'
import { projetoHistorico } from './projetoHistorico.js'

const POT_MIN = 100
const POT_MAX = 900
const num = (v) => (v === null || v === undefined || v === '' || typeof v === 'boolean' ? null : (Number.isFinite(Number(v)) ? Number(v) : null))

/** "ODA575-36V-MH", "CS6W-545M": letras e ao menos dois números, com 6+ caracteres. */
function ehCodigo(token) {
  const k = chaveModelo(token)
  return k.length >= 6 && /[A-Z]/.test(k) && (k.match(/\d/g) ?? []).length >= 2 && !/^M?DULO\d+WP?$/.test(k)
}

/** Palavra curta que descreve a placa, não o código dela. */
const NAO_E_SIGLA = new Set(['MONO', 'POLI', 'POLY', 'PERC', 'HALF', 'CELL', 'FULL', 'BLACK', 'TIPO', 'TYPE', 'PV', 'FV', 'DE', 'COM'])

/** Modelo sem o nome da linha comercial ("HIKU6 CS6W-545M" → "CS6W-545M"); null = sem código de série. */
export function modeloLimpo(modelo, marca = '') {
  const limpar = (s) => String(s ?? '').replace(/\s+\([^)]*\)/g, ' ').replace(/\bbifacial\b/gi, ' ').trim().split(/\s+/).filter(Boolean)
  const doModelo = limpar(modelo)
  const i = doModelo.findIndex(ehCodigo)
  // "TPS 550M-144H1": o código começa por número e a sigla da série veio separada por espaço.
  const sigla = i > 0 && /^\d/.test(doModelo[i]) && /^[A-Z]{2,4}$/.test(doModelo[i - 1]) && !NAO_E_SIGLA.has(doModelo[i - 1])
  if (i >= 0) return doModelo.slice(sigla ? i - 1 : i).filter((t) => t !== '-').join(' ')
  // Importação que jogou o código na marca e deixou o resto do texto no modelo.
  return limpar(marca).find(ehCodigo) ?? null
}

/** Potência do módulo: a do projeto, se possível; senão o único número de 300 a 750 do nome. */
export function potenciaDoItem(item, modelo) {
  const p = num(item?.potencia_w)
  if (p !== null && p >= POT_MIN && p <= POT_MAX) return p
  const achados = new Set((String(modelo ?? '').match(/\d+/g) ?? []).map(Number).filter((n) => n >= 300 && n <= 750))
  return achados.size === 1 ? [...achados][0] : null
}

/** "…-585W", "…-585" e "… Series 585W" são o mesmo modelo. */
export const chaveDoModulo = (modelo) => chaveModelo(String(modelo ?? '').replace(/\bs[ée]ries?\b/gi, ' ')).replace(/(\d{3})WP?$/, '$1')

function fabricanteDoItem(item, modelo) {
  if (!fabricanteAusente(item?.fabricante)) return String(item.fabricante).trim()
  // "CANADIAN SOLAR HIKU6 CS6W-545M": a marca vai até o código do modelo.
  const codigo = chaveModelo(modelo)
  const tokens = String(item?.marca ?? '').trim().split(/\s+/)
  const i = tokens.findIndex((t, n) => ehCodigo(t) || (chaveModelo(t).length >= (n > 0 ? 3 : 4) && codigo.startsWith(chaveModelo(t))))
  const nome = (i > 0 ? tokens.slice(0, i) : i === 0 ? [] : tokens).join(' ').trim()
  return fabricanteAusente(nome) ? null : nome
}

/** Grafia da marca que o catálogo já usa; sem ela, a do projeto. */
const marcaDoCatalogo = (fabricante, catalogo) => catalogo.find((e) => mesmaMarca(e.fabricante, fabricante))?.fabricante ?? fabricante

/**
 * O que pesquisar para uma placa de projeto: código limpo, fabricante, potência e a
 * chave que liga a proposta ao projeto. null = o projeto não diz código ou fabricante.
 */
export function itemParaPesquisa(item) {
  const modelo = modeloLimpo(item?.modelo, item?.marca)
  const fabricante = modelo ? fabricanteDoItem(item, modelo) : null
  if (!modelo || !fabricante) return null
  const base = chaveDoModulo(modelo)
  const potencia = potenciaDoItem(item, modelo)
  return { modelo, fabricante, base, potencia_wp: potencia, chave: potencia && !base.includes(String(potencia)) ? `${base}|${potencia}` : base }
}

/**
 * @param {Array} projetos  [{ equipamentos: {paineis}, arranjos: [{paineis}] }]
 * @param {Array} catalogo  cadastros (tipo, fabricante, modelo)
 * @returns {{ faltando: Array<{chave, fabricante, modelo, potencia_wp, usos, historico}>, semModelo: number }}
 *   `historico`: só projeto arquivado (SolarMarket) usa; pesquisa-se depois dos outros.
 *   `semModelo`: projetos cujo módulo não diz o código da série (nenhuma busca resolve).
 */
export function modulosForaDoCatalogo(projetos = [], catalogo = []) {
  const modulos = catalogo.filter((e) => e?.tipo === 'modulo')
  const cadastrados = new Set(modulos.map((e) => chaveDoModulo(e.modelo)))
  const mapa = new Map()
  let semModelo = 0
  for (const p of projetos) {
    const historico = projetoHistorico(p)
    const vistos = new Set()
    let ilegivel = false
    for (const grupo of [p?.equipamentos, ...(Array.isArray(p?.arranjos) ? p.arranjos : [])]) {
      for (const item of Array.isArray(grupo?.paineis) ? grupo.paineis : []) {
        if (!item || (!item.modelo && !item.marca)) continue
        if (cadastrados.has(chaveDoModulo(item.modelo))) continue
        const alvo = itemParaPesquisa(item)
        if (!alvo) { ilegivel = true; continue }
        const { modelo, fabricante, base, potencia_wp: potencia, chave } = alvo
        if (cadastrados.has(base)) continue
        if (vistos.has(chave)) continue
        vistos.add(chave)
        const atual = mapa.get(chave)
        if (atual) { atual.usos++; atual.potencia_wp ??= potencia; atual.historico &&= historico } else mapa.set(chave, { chave, fabricante: marcaDoCatalogo(fabricante, modulos), modelo, potencia_wp: potencia, usos: 1, historico })
      }
    }
    if (ilegivel) semModelo++
  }
  return { faltando: [...mapa.values()].sort((a, b) => b.usos - a.usos || a.chave.localeCompare(b.chave)), semModelo }
}

/**
 * Quem pesquisar agora. Aprovado, rejeitado ou na fila não volta; sem ficha espera 30 dias; erro, 6 h.
 * Nunca pesquisado vem antes; depois, o que tentou há mais tempo (2027-01-01: os mesmos
 * modelos sem ficha voltavam na frente e os outros não chegavam a ser pesquisados).
 */
export function escolherModulosNovos(faltando = [], ultimas = new Map(), { agora = new Date(), geminiDisponivel = false } = {}) {
  const FECHADOS = new Set([STATUS_PROPOSTA.APROVADA, STATUS_PROPOSTA.REJEITADA, STATUS_PROPOSTA.PENDENTE, STATUS_PROPOSTA.ESCOLHER_MODELO])
  const quando = (m) => { const t = new Date(ultimas.get(m.chave)?.criada_em ?? 0).getTime(); return Number.isFinite(t) ? t : 0 }
  return faltando.filter((m) => {
    const u = ultimas.get(m.chave)
    if (!u) return true
    if (FECHADOS.has(u.status)) return false
    return agora.getTime() - new Date(u.criada_em).getTime() >= esperaDaUltima(u, { geminiDisponivel })
  }).sort((a, b) => quando(a) - quando(b))
}

/** Nome sem a potência: "TSM-DE19 545" = "TSM-545DE19" (a potência é conferida à parte). */
export const nomeSemPotencia = (nome, potencia) => { const k = chaveDoModulo(nome); return potencia ? k.replace(String(potencia), '') : k }

/** Módulo de projeto que este modelo da ficha atende (mesmo nome e potência); null = nenhum. */
export function moduloDaFicha(item, faltando = []) {
  const wp = num(item?.especificacoes?.potencia_wp)
  if (!chaveDoModulo(item?.modelo)) return null
  const exato = faltando.find((m) => (m.potencia_wp === null || wp === null || Math.abs(wp - m.potencia_wp) <= 0.5)
    && String(item.modelo).split(/\s+\/\s+/).some((n) => nomeSemPotencia(n, m.potencia_wp) === nomeSemPotencia(m.modelo, m.potencia_wp)
      && (wp !== null || chaveDoModulo(n) === chaveDoModulo(m.modelo))))
  if (exato || wp === null) return exato ?? null
  // Mesma potência e um nome contido no outro ("HMF132T12R" × "HMF132T12R-600HL",
  // "RSM132-8-695" × "RSM132-8-695BNDG"): candidato único vai para a fila com o aviso do nome.
  const parecidos = faltando.filter((m) => {
    if (m.potencia_wp === null || Math.abs(wp - m.potencia_wp) > 0.5) return false
    const [a, b] = [nomeSemPotencia(item.modelo, m.potencia_wp), nomeSemPotencia(m.modelo, m.potencia_wp)]
    return Math.min(a.length, b.length) >= 7 && (a.includes(b) || b.includes(a))
  })
  return parecidos.length === 1 ? parecidos[0] : null
}

/**
 * A ficha é da família, mas não traz a potência do projeto (Honor 575 W, 2026-12-21:
 * PDF de 530 a 550 W). Não há o que escolher: diz a faixa. null = a potência está lá
 * (ou não dá para saber).
 */
export function potenciaForaDaFicha(modulo, itens = []) {
  const pots = itens.map((i) => num(i?.especificacoes?.potencia_wp))
  if (!modulo?.potencia_wp || !pots.length || pots.some((p) => p === null)) return null
  if (pots.some((p) => Math.abs(p - modulo.potencia_wp) <= 0.5)) return null
  const [min, max] = [Math.min(...pots), Math.max(...pots)]
  return `A ficha achada é de ${min === max ? `${min} W` : `${min} a ${max} W`} e não traz ${modulo.potencia_wp} W. Envie o PDF da versão certa em "Cadastrar por ficha".`
}

/**
 * O cadastro pode nascer sem o operador? Só quando a ficha é do MESMO modelo e
 * os números se provam entre si. Qualquer dúvida devolve o motivo e a proposta
 * espera na fila.
 * @returns {string[]} motivos (vazio = pode cadastrar)
 */
export function motivosParaRevisar(modulo, resultado, proposta, catalogo = []) {
  const e = resultado?.especificacoes ?? {}
  const m = []
  // "JKM460M-60HL4 / JKM460M-60HL4-V": a ficha lista as duas versões na mesma coluna.
  const nomes = String(resultado?.modelo_ficha ?? '').split(/\s+\/\s+/)
  if (!nomes.some((n) => nomeSemPotencia(n, modulo.potencia_wp) === nomeSemPotencia(modulo.modelo, modulo.potencia_wp))) m.push(`a ficha chama o modelo de "${resultado?.modelo_ficha ?? '—'}"`)
  if (!mesmaMarca(resultado?.fabricante_ficha, modulo.fabricante)) m.push(`o fabricante da ficha é "${resultado?.fabricante_ficha ?? 'não informado'}"`)
  const v = Object.fromEntries(['potencia_wp', 'voc', 'isc', 'vmp', 'imp', 'coef_temp_voc'].map((k) => [k, num(e[k])]))
  const faltam = Object.keys(v).filter((k) => v[k] === null || (k !== 'coef_temp_voc' && v[k] <= 0))
  if (faltam.length) m.push(`a leitura não trouxe ${faltam.join(', ')}`)
  else {
    if (Math.abs(v.vmp * v.imp / v.potencia_wp - 1) > 0.03) m.push(`Vmp × Imp dá ${Math.round(v.vmp * v.imp)} W e a ficha diz ${v.potencia_wp} W`)
    if (v.coef_temp_voc < -0.45 || v.coef_temp_voc > -0.15) m.push(`coeficiente do Voc ${v.coef_temp_voc} %/°C fora do usual`)
  }
  if (modulo.potencia_wp === null) m.push('o projeto não informa a potência')
  else if (v.potencia_wp !== null && Math.abs(v.potencia_wp - modulo.potencia_wp) > 0.5) m.push(`o projeto usa ${modulo.potencia_wp} W e a ficha diz ${v.potencia_wp} W`)
  for (const s of valoresSuspeitos({ tipo: 'modulo', especificacoes: e })) m.push(s.motivo)
  for (const c of duvidasDosPares(proposta, catalogo)) if (c.duvida) m.push(`${c.label}: ${c.duvida}`)
  if ((resultado?.ficha?.versoes_consideradas ?? []).some((x) => x.divergencias?.length)) m.push('duas versões da ficha discordam')
  return m
}
