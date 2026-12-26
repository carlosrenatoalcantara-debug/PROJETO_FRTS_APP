/**
 * Forte Charge — leitura da conta de luz PARA O FECHAMENTO (Cosern e Enel, função pura).
 *
 * O leitor de `dominio/fatura` serve ao dimensionamento solar e devolve a MÉDIA do
 * histórico. Aqui interessa a fatura do mês: itens, total e kWh faturados. O que não
 * for lido volta null e a pessoa preenche; nada é estimado.
 */
import { documentoValido } from './documento.js'
import { arred, diaIso, numeroBr, semAcento, somar } from './util.js'

const MESES = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ']
const N = '(-?[\\d.]+(?:,\\d+)?-?)'
const ITEM_MEDIDO = new RegExp(`^(.+?)\\s+(kWh|kW|kVArh|kvar)\\s+${N}\\s+${N}\\s+${N}(?:\\s|$)`, 'i')
const ITEM_VALOR = /^(.*?[A-Za-zÀ-ú].*?)\s+(-?[\d.]+,\d{2}-?)(?:\s|$)/

/** Encargo por atraso ou dívida antiga: não é custo da energia do mês. */
export function categoriaDoItem(descricao) {
  const d = semAcento(descricao).toLowerCase()
  if (/parcel|financiamento|debito anterior|divida/.test(d)) return 'parcelamento'
  if (/multa/.test(d)) return 'multa'
  if (/juros|mora\b|atualizacao|correcao monet|atualiz/.test(d)) return 'juros'
  if (/ilum|cip\b|cosip/.test(d)) return 'iluminacao'
  if (/comp\.?\s*(fic|dic|dmic|dicri)|compensacao/.test(d)) return 'compensacao'
  if (/inj|gd ?i|compensad/.test(d)) return 'injetada'
  if (/band/.test(d)) return 'bandeira'
  if (/consum|fornecida|tusd|\bte\b/.test(d)) return 'energia'
  return 'outros'
}
/** Encargos e créditos solares não entram no valor do kWh (decisões do dono, 25/12/2026). */
export const FORA_DO_CALCULO = Object.freeze(['multa', 'juros', 'parcelamento', 'injetada'])
export const CATEGORIAS_ITEM = Object.freeze(['energia', 'injetada', 'bandeira', 'iluminacao', 'compensacao', 'multa', 'juros', 'parcelamento', 'outros'])

function lerItens(linhas) {
  const itens = []
  for (const bruta of linhas) {
    const l = bruta.replace(/\t/g, ' ').replace(/\s+/g, ' ').trim()
    if (!l || /^(sub)?total\b/i.test(l)) continue
    const medido = l.match(ITEM_MEDIDO)
    const simples = medido ? null : l.match(ITEM_VALOR)
    if (!medido && !simples) continue
    const descricao = (medido ?? simples)[1].trim()
    const valor = numeroBr(medido ? medido[5] : simples[2])
    if (valor === null) continue
    const categoria = categoriaDoItem(descricao)
    itens.push({ descricao, unidade: medido ? medido[2] : null, quantidade: medido ? numeroBr(medido[3]) : null,
      valor, categoria, fora_do_calculo: FORA_DO_CALCULO.includes(categoria) })
  }
  return itens
}

/** kWh faturados: soma do consumo cobrado na TUSD (a TE repete os mesmos kWh). */
function kwhDosItens(itens) {
  const energia = itens.filter((i) => i.categoria === 'energia' && /kwh/i.test(i.unidade ?? ''))
  for (const re of [/tusd/i, /\bte\b/i, /./]) {
    const g = energia.filter((i) => re.test(i.descricao))
    if (g.length) return somar(g.map((i) => i.quantidade), 3)
  }
  return null
}

export function lerFaturaFechamento(texto) {
  const t = String(texto ?? '').replace(/\r/g, '')
  const plano = semAcento(t)
  const linhas = t.split('\n')
  const enel = /\benel\b|companhia energetica do ceara/i.test(plano)
  const cosern = /cosern|companhia energetica do rio grande do norte/i.test(plano)
  const saida = { distribuidora: enel ? 'Enel Ceará' : cosern ? 'Cosern' : null, uc: [], titular_documento: null, referencia: null, leitura_anterior: null,
    leitura_atual: null, itens: [], total: null, kwh_faturado: null, soma_confere: false, avisos: [] }
  if (!saida.distribuidora) { saida.avisos.push('Não reconheci a concessionária. Preencha os valores da conta.'); return saida }

  let ref; let total; let leituras; let regiao
  if (cosern) {
    ref = plano.match(/REF:?\s*MES\/ANO\s*(\d{2})\/(\d{4})/i)
    total = plano.match(/TOTAL A PAGAR R\$\s*([\d.]+,\d{2})/i)
    leituras = plano.match(/LEITURA ANTERIOR\s+(\d{2}\/\d{2}\/\d{4})\s+LEITURA ATUAL\s+(\d{2}\/\d{2}\/\d{4})/i)
    const uc = plano.match(/UNIDADE CONSUMIDORA\s*\n\s*([\d.\-/]{6,})/i)
    if (uc) saida.uc = [uc[1].replace(/\D/g, '')]
    const fim = linhas.findIndex((l) => /neoenergia\.com|^DANFE\b/i.test(l))
    regiao = linhas.slice(0, fim < 0 ? 0 : fim)
  } else {
    ref = plano.match(/^\s*(\d{2})\/(\d{4})\s*$/m)
    const ucs = plano.match(/^\s*(\d{5,12})\s*\/\s*(\d{5,12})\s+R\$\s*([\d.]+,\d{2})/m)
    if (ucs) { saida.uc = [ucs[1], ucs[2]]; total = [null, ucs[3]] }
    // Com "INSC EST" ao lado é o do cliente; o da própria Enel vem sem. A Cosern só mostra mascarado.
    saida.titular_documento = documentoValido(plano.match(/CPF\/CNPJ:\s*([A-Z\d./-]{11,18})\s+INSC/i)?.[1])
    leituras = plano.match(/(\d{2}\/\d{2}\/\d{4})\s+(\d{2}\/\d{2}\/\d{4})\s+\d{1,2}\s+\d{2}\/\d{2}\/\d{4}/)
    const ini = linhas.findIndex((l) => /^Itens de Fatura/i.test(l.trim()))
    const fim = linhas.findIndex((l, i) => i > ini && /^\s*Subtotal/i.test(l))
    regiao = ini < 0 || fim < 0 ? [] : linhas.slice(ini + 1, fim)
  }
  if (ref) saida.referencia = `${ref[2]}-${ref[1]}`
  if (leituras) { saida.leitura_anterior = diaIso(leituras[1]); saida.leitura_atual = diaIso(leituras[2]) }
  saida.total = total ? numeroBr(total[1]) : null
  saida.itens = lerItens(regiao)
  saida.kwh_faturado = kwhDosItens(saida.itens)

  // Segunda fonte do kWh: a linha do mês no histórico da própria conta.
  if (saida.referencia) {
    const [a, m] = saida.referencia.split('-')
    const h = plano.match(new RegExp(`^\\s*${MESES[Number(m) - 1]}${a.slice(2)}\\s+([\\d.,]+)\\s+\\d{1,2}\\b`, 'm'))
    const kwhHist = h ? (/\.\d{2}$/.test(h[1]) ? Number(h[1]) : numeroBr(h[1])) : null
    if (saida.kwh_faturado === null) saida.kwh_faturado = kwhHist
    else if (kwhHist !== null && Math.abs(kwhHist - saida.kwh_faturado) > 1) {
      saida.avisos.push(`Consumo dos itens (${saida.kwh_faturado} kWh) diferente do histórico da conta (${kwhHist} kWh).`)
    }
  }
  if (saida.itens.some((i) => /^(kw|kvar)$/i.test(i.unidade ?? ''))) saida.avisos.push('Conta com demanda (Grupo A): confira o kWh faturado.')
  saida.soma_confere = somaConfere(saida)
  if (!saida.soma_confere) saida.avisos.push('A soma dos itens não bate com o total. Corrija antes de confirmar.')
  if (!saida.referencia) saida.avisos.push('Não encontrei o mês de referência.')
  if (saida.kwh_faturado === null) saida.avisos.push('Não encontrei os kWh faturados.')
  return saida
}

export function somaConfere({ itens, total }) {
  return Number.isFinite(total) && (itens ?? []).length > 0 && Math.abs(arred(somar(itens.map((i) => i.valor)) - total)) < 0.015
}
