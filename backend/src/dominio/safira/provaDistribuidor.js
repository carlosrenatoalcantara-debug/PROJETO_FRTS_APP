/**
 * provaDistribuidor.js — a ficha do distribuidor prova o cadastro? (2027-01-01)
 * O dono do catálogo autorizou cadastrar sozinho o que a BelEnergy vende com ficha
 * oficial. A IA lê a ficha; aqui o PDF e o site conferem o que ela leu, sem IA:
 * qualquer dúvida → fica na fila para uma pessoa. Puro.
 */
import { chaveModelo } from '../equipamento/identidade.js'
import { lacunasDoEquipamento } from '@fortesolar/fv-shared/equipamentos/comparacao-ficha'
import { contas } from './veredito.js'
import { ehDaMarca } from './belenus.js'

const TEXTO_MIN = 300
const CODIGO_MIN = 5
/** Números que entram em cálculo: têm de ter sido lidos E estar escritos no PDF. */
const NUMEROS = {
  modulo: ['potencia_wp', 'voc', 'vmp', 'isc', 'imp'],
  inversor: ['corrente_ac_saida', 'tensao_max_entrada', 'corrente_max_por_mppt', 'corrente_isc_max'],
  bateria: ['tensao_nominal_v', 'capacidade_kwh', 'capacidade_ah', 'corrente_descarga_max_a'],
}
/** Micro não tem MPPT por string: a corrente e o curto são por entrada. */
const NUMEROS_MICRO = ['corrente_ac_saida', 'tensao_max_entrada']
const SE_HOUVER_MICRO = ['corrente_max_entrada', 'corrente_max_por_entrada', 'corrente_isc_max_entrada', 'corrente_isc_max', 'corrente_max_por_mppt']
const DOS_GRUPOS = { corrente_max_por_mppt: 'corrente_max_mppt', corrente_isc_max: 'isc_max_mppt' }
const num = (v) => { if (v === null || v === undefined || v === '' || typeof v === 'boolean' || Array.isArray(v)) return null; const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null }

/** PDF com texto (e não só imagem)? */
export const temTexto = (texto) => String(texto ?? '').replace(/\s/g, '').length >= TEXTO_MIN

/** O número aparece inteiro no texto: 27,3 · 27.30 · 1100 · 1.100 · 1,100 · 1 100 */
export function numeroNoTexto(n, texto) {
  const v = Math.abs(Number(n))
  if (!(v > 0)) return false
  const [int, dec = ''] = String(v).split('.')
  const inteiro = int.length > 3 ? `${int.slice(0, -3)}[.,\\s]?${int.slice(-3)}` : int
  return new RegExp(`(?<![\\d]|\\d[.,])${inteiro}${dec ? `[.,]${dec}0*` : '(?:[.,]0+)?'}(?![\\d]|[.,]\\d)`).test(String(texto ?? ''))
}

/**
 * Motivos para NÃO cadastrar sozinho; lista vazia = provado.
 * @param {{modelo, fabricante, especificacoes}} item  variante lida pela IA
 * @param {object} produto   produto do site (marca, potência, MPPTs)
 * @param {{texto?: string, alertas?: string[]}} ctx  texto do PDF (não o da IA) e alertas da proposta
 */
export function duvidasDaFicha(item, produto, { texto = '', alertas = [] } = {}) {
  const tipo = produto.tipo
  const esp = item?.especificacoes ?? {}
  const modelo = String(item?.modelo ?? '').trim()
  const codigo = chaveModelo(modelo)
  const out = []
  if (alertas.length) out.push('há aviso na leitura')
  if (!ehDaMarca(produto, item?.fabricante)) out.push('a marca da ficha não é a do site')
  if (codigo.length < CODIGO_MIN || !/\d/.test(codigo) || /~|\(\s*\d+\s*-\s*\d+\s*\)|x{3}|\d\s*\/\s*\d[\d.,]*\s*(?:\/\s*\d|K)/i.test(modelo)) out.push('o nome lido não é de um modelo só')
  if (produto.rede_127) out.push('é para rede 127/220 V, que não é a da região')
  const micro = produto.topologia === 'MICRO'
  const conta = contas(tipo, esp, modelo)
  if (conta.campos.length || conta.lv) out.push('as contas da ficha não fecham')
  if (!conta.completo && !micro) out.push('faltam números para conferir as contas')
  const grupos = Array.isArray(esp.grupos_mppt) ? esp.grupos_mppt : []
  const exigidos = micro ? NUMEROS_MICRO : NUMEROS[tipo]
  const lido = (k) => num(esp[k]) > 0 || (DOS_GRUPOS[k] && grupos.length > 0 && grupos.every((g) => num(g?.[DOS_GRUPOS[k]]) > 0))
  if (lacunasDoEquipamento(tipo, esp).obrigatorios.length || !exigidos.every(lido)) out.push('falta dado obrigatório')
  if (tipo === 'inversor' && !micro && !(produto.mppts && num(esp.n_mppts) === produto.mppts)) out.push('o site não confirma o número de MPPTs')
  if (!temTexto(texto)) { out.push('a ficha é só imagem e não consigo conferir os números no texto'); return out }
  if (!chaveModelo(texto).includes(codigo)) out.push('o modelo não está escrito assim no PDF')
  const valores = [...[...exigidos, ...(micro ? SE_HOUVER_MICRO : [])].map((k) => esp[k]), ...grupos.flatMap((g) => [g?.corrente_max_mppt, g?.isc_max_mppt])].map(num).filter((v) => v !== null)
  const sumidos = [...new Set(valores.filter((v) => !numeroNoTexto(v, texto)))]
  if (sumidos.length) out.push(`não achei no texto do PDF: ${sumidos.join(', ').replace(/\./g, ',')}`)
  return out
}
