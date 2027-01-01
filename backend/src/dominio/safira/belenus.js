/**
 * belenus.js — produtos e fichas que a BelEnergy (Belenus) publica no site (2027-01-01).
 * Regras puras: o que é cada produto, qual serve a um equipamento e qual variante da
 * ficha é a do produto. O site usa código próprio ("INVSG-MO-220V-6KW"), não o modelo
 * do fabricante: o modelo sempre sai da ficha (PDF), nunca do nome do produto.
 */
import { chaveFabricante, chaveModelo, mesmaMarca, versaoLVDiferente } from '../equipamento/identidade.js'

export const SITE = 'https://belenus.com.br/'
const ARQUIVOS = `${SITE}api/arquivo/download/`
const MIN_CODIGO = 5

const num = (t) => { const n = Number(String(t ?? '').replace(',', '.')); return Number.isFinite(n) && n > 0 ? n : null }
const achar = (re, t) => num(t.match(re)?.[1])
const perto = (a, b, folga) => a > 0 && b > 0 && Math.abs(a / b - 1) <= folga

/** Produto da vitrine → o que a Safira usa. null = não é equipamento de catálogo (acessório, sem potência). */
export function produtoDaVitrine(o, { tipo, familia, categoria = '' } = {}) {
  const sku = String(o?.sku ?? '').trim()
  const descricao = String(o?.descricaoProduto ?? '').replace(/\s+/g, ' ').trim()
  if (!sku || !descricao || !tipo) return null
  const potencia = tipo === 'modulo' ? achar(/(\d{3})\s*W(?![A-Z])/i, descricao)
    : tipo === 'bateria' ? achar(/(\d+(?:[.,]\d+)?)\s*K(?:WH|HW)/i, descricao)
      : achar(/(\d+(?:[.,]\d+)?)\s*KW(?!H)/i, descricao) ?? (num(descricao.match(/(\d{3,4})\s*W(?![A-Z])/i)?.[1]) ?? 0) / 1000
  if (!(potencia > 0)) return null
  // A marca é o fim da descrição ("… 220V 6KW SUNGROW") e o nome da figura ("sungrow.png").
  const figura = decodeURIComponent(String(o?.imagemMarca ?? '').split('/').pop().replace(/%(?![0-9a-f]{2})/gi, '')).replace(/\.\w+$|sem fundo|logo|[_\d]/gi, ' ')
  const marca = descricao.replace(/^.*\d\S*\s*/, '').replace(/^[\s-]*(?:(?:BT|AT|CC|OVER|ALTA|TENSAO|EN)\b[\s-]*)+/i, '').trim()
  return {
    sku, descricao, tipo, familia: Number(familia), potencia, marca: marca || figura.trim(), figura: figura.trim(),
    mppts: tipo === 'inversor' ? achar(/(\d+)\s*M+P+T/i, descricao) : null,
    topologia: tipo !== 'inversor' ? null : /h[íi]brid/i.test(descricao) ? 'HYBRID' : /micro/i.test(descricao) ? 'MICRO' : 'STRING',
    // Trifásico 220 V e bifásico 127/220 V: fora da rede da região (COSERN 220/380 V).
    rede_127: tipo === 'inversor' && /trif[áa]sico\/220|bif[áa]sico/i.test(categoria),
  }
}

/** PDF da ficha no detalhe do produto (INMETRO, manual e declaração ficam de fora). */
export function datasheetDoDetalhe(detalhe) {
  const a = (detalhe?.embalagemProduto?.arquivos ?? [])
    .find((x) => /data\s*sheet|ficha.?t[ée]cnica/i.test(`${x?.titulo ?? ''} ${x?.url ?? ''}`) && /\.pdf$/i.test(String(x?.url ?? '').trim()))
  if (!a) return null
  const nome = String(a.url).trim()
  try {
    const u = /^https?:/i.test(nome) ? new URL(nome) : new URL(encodeURIComponent(nome), ARQUIVOS)
    return u.protocol === 'https:' && /(^|\.)belenus\.com\.br$/i.test(u.hostname) ? u.href : null
  } catch { return null }
}

/** O produto é desta marca? (fim da descrição ou nome da figura) */
export const ehDaMarca = (p, fabricante) => {
  const k = chaveFabricante(fabricante)
  if (!k || k.length < 3) return false
  const texto = `${p.marca}|${p.figura}`.toLowerCase().replace(/[^a-z0-9|]/g, '')
  return texto.includes(k) || mesmaMarca(p.marca, fabricante)
}

/** Produtos que podem ter a ficha deste equipamento: mesma marca e potência (ou o código na descrição). */
export function produtosDoEquipamento(lista, { fabricante, modelo, tipo, potencia, topologia = null } = {}) {
  const codigo = chaveModelo(modelo)
  const servem = (lista ?? []).filter((p) => p.tipo === tipo && ehDaMarca(p, fabricante)
    && !(tipo === 'inversor' && versaoLVDiferente(p.rede_127 ? 'X-LV' : 'X', modelo) && /trif/i.test(p.descricao))
    && ((codigo.length >= MIN_CODIGO && chaveModelo(p.descricao).includes(codigo)) || perto(p.potencia, Number(potencia), tipo === 'modulo' ? 0.001 : 0.03)))
  // Híbrido, micro ou comum: escolhe só quando há o do tipo (cadastro antigo pode ter o tipo errado).
  const t = /^h/i.test(topologia ?? '') ? 'HYBRID' : /^m/i.test(topologia ?? '') ? 'MICRO' : topologia ? 'STRING' : null
  const doTipo = t ? servem.filter((p) => p.topologia === t) : []
  return doTipo.length ? doTipo : servem
}

const potenciaDoItem = (i, tipo) => Number(i?.especificacoes?.[tipo === 'modulo' ? 'potencia_wp' : tipo === 'bateria' ? 'capacidade_kwh' : 'potencia_kw'])

/**
 * Variantes da ficha que são o produto vendido: a potência manda; havendo mais de uma,
 * o número de MPPTs do site desempata. Nenhuma na potência → nenhuma (não se adivinha).
 */
export function itensDoProduto(itens, produto) {
  const folga = produto.tipo === 'modulo' ? 0.001 : 0.03
  const iguais = (itens ?? []).filter((i) => i?.modelo && perto(potenciaDoItem(i, produto.tipo), produto.potencia, folga))
  if (iguais.length < 2 || !produto.mppts) return iguais
  const porMppt = iguais.filter((i) => Number(i.especificacoes?.n_mppts) === produto.mppts)
  return porMppt.length ? porMppt : iguais
}

/** O que a página do distribuidor diz diferente da ficha lida: segunda fonte, vira aviso. */
export function avisosDoSite(item, produto) {
  const lido = Number(item?.especificacoes?.n_mppts)
  return produto.mppts && lido > 0 && lido !== produto.mppts
    ? [`a BelEnergy anuncia ${produto.mppts} MPPT(s) e a ficha foi lida com ${lido}. Confira na ficha`] : []
}

/** Ordem de leitura: o que se usa na região primeiro. */
const PESO = { modulo: 0, inversor: 1, bateria: 2 }
export const ordemDeLeitura = (a, b) => (a.rede_127 ? 1 : 0) - (b.rede_127 ? 1 : 0) || PESO[a.tipo] - PESO[b.tipo] || a.potencia - b.potencia
