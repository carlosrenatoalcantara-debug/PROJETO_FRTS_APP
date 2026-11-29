/**
 * politicaComercial.js — política de preço do orçamento FV — FV-COM-001 F2.
 *
 * Mora em `EmpresaConfig.fv_padroes.comercial` (banco). Antes, os parâmetros
 * financeiros de Configurações (CFG-04) ficavam SÓ no navegador (localStorage):
 * trocar de computador apagava tudo, e o servidor nunca os via.
 *
 * Forma = a que o motor `fv-shared/financeiro/precificacaoOpcao` consome:
 *   kit + extra de estrutura (R$/módulo × módulos) + pacote Forte Solar
 *   (pct × (kit + extra) + custos adicionais).
 *
 * Puro: sem React, sem I/O.
 */

export const BASES = Object.freeze([
  ['por_modulo', 'R$ por módulo'],
  ['fixo', 'R$ fixo'],
  ['pct', '% sobre kit + estrutura'],
])
// Impostos NÃO são custo adicional: têm campo próprio (incidem sobre a parte
// Forte Solar, não sobre o kit) — ver `impostos_pct`.

export const PAGADORES = Object.freeze([
  ['forte_solar', 'Forte Solar'],
  ['distribuidora', 'Distribuidora (vem no kit)'],
])

/** Texto do input → número ≥ 0, ou null. Vazio nunca vira 0. */
export function numero(v) {
  if (v === null || v === undefined) return null
  const s = String(v).trim().replace(',', '.')
  if (s === '') return null
  const n = Number(s)
  return Number.isFinite(n) && n >= 0 ? n : NaN
}

const txt = (v) => (v === null || v === undefined ? '' : String(v))

/**
 * Acréscimo TOTAL do cartão por nº de parcelas, tirado da simulação real da
 * maquininha informada pelo operador em 2026-11-29 (R$ 10.000 → n × parcela).
 * Só sugestão para quem nunca salvou; a operadora muda as taxas.
 * 1x: o operador escreveu "1325,25"; lido como R$ 10.325,25 (3,2525%) — confira.
 */
export const ACRESCIMO_CARTAO_SUGERIDO = Object.freeze([
  3.2525, 5.697, 6.5189, 7.3536, 8.19, 9.0278, 9.8783, 10.7296, 11.582, 12.435, 13.3011, 14.1548,
])
export const AVISO_TAXAS_CARTAO =
  'Taxas sujeitas a alteração pela operadora do cartão; confirme no momento da compra.'

/** Simulação do cartão: { n, parcela_r, total_r } para 1..parcelas_max. Em centavos. */
export function simularCartao(valorR, cartao) {
  const v = Number(valorR)
  if (!Number.isFinite(v) || v <= 0) return []
  const lista = cartao?.acrescimo_pct ?? []
  const max = cartao?.parcelas_max ?? lista.length
  const out = []
  for (let n = 1; n <= max; n++) {
    const a = lista[n - 1]
    if (a === null || a === undefined || !Number.isFinite(Number(a))) continue
    const totalC = Math.round(Number((v * 100 * (1 + Number(a) / 100)).toFixed(6)))
    out.push({ n, parcela_r: Math.round(totalC / n) / 100, total_r: totalC / 100, acrescimo_pct: Number(a) })
  }
  return out
}

/**
 * Política do banco → nomes do antigo CFG-04 (`empresa.financeiro`), para as
 * telas legadas (wizard E8 / CentroFinanceiroFV) lerem a MESMA fonte. Só
 * devolve o que está configurado: o que falta continua com o valor de antes.
 * `cartaoTaxaMesPct` (taxa mensal) não tem equivalente — o modelo novo é a
 * tabela de acréscimo por parcela — e fica como estava.
 */
export function financeiroDaPolitica(politica) {
  const p = politica && typeof politica === 'object' ? politica : {}
  const custos = Array.isArray(p.custos_adicionais) ? p.custos_adicionais : []
  const custo = (re, base) => custos.find((c) => re.test(c?.descricao ?? '') && c?.base === base)?.valor
  const out = {
    precoMaoDeObra: custo(/m[ãa]o de obra/i, 'por_modulo'),
    precoCabosProtecao: custo(/material|cabo/i, 'fixo'),
    markupPct: p.pacote_pct,
    markupPadraoPct: p.pacote_pct,
    lucroDesejadoPct: p.lucro_minimo_pct,
    impostosPct: p.impostos_pct,
    comissaoPct: p.comissao_pct,
    validadeProposta: p.validade_proposta_dias,
    reajusteAnualPct: p.reajuste_tarifa_aa_pct,
    tarifaKwhPadrao: p.tarifa_kwh_padrao,
    inflacaoEnergiaPct: p.inflacao_energia_aa_pct,
    degradacaoAnualPct: p.degradacao_aa_pct,
    boletoTaxaMesPct: p.boleto_taxa_am_pct,
    finTaxaJurosMesPct: p.financiamento?.taxa_am_pct,
    finParcelasPadrao: p.financiamento?.parcelas,
    finCarenciaMeses: p.financiamento?.carencia_meses,
    parcelasPadraoCartao: p.cartao?.parcelas_padrao,
  }
  return Object.fromEntries(Object.entries(out).filter(([, v]) => typeof v === 'number' && Number.isFinite(v)))
}

/** Campos que vieram do CFG-04; ausentes no banco → sugestão a partir do navegador. */
function camposCfg04(p, l) {
  const de = (chave, legado) => (p[chave] !== undefined ? txt(p[chave]) : txt(legado))
  const f = p.financiamento ?? {}
  const k = p.cartao ?? {}
  return {
    impostos: de('impostos_pct', l.impostosPct),
    comissao: de('comissao_pct', l.comissaoPct ?? 3),
    lucroMin: de('lucro_minimo_pct', l.lucroDesejadoPct),
    validade: de('validade_proposta_dias', l.validadeProposta),
    reajuste: de('reajuste_tarifa_aa_pct', l.reajusteAnualPct),
    tarifa: de('tarifa_kwh_padrao', l.tarifaKwhPadrao),
    degradacao: de('degradacao_aa_pct', l.degradacaoAnualPct),
    boleto: de('boleto_taxa_am_pct', l.boletoTaxaMesPct),
    finTaxa: txt(f.taxa_am_pct !== undefined ? f.taxa_am_pct : l.finTaxaJurosMesPct),
    finParcelas: txt(f.parcelas !== undefined ? f.parcelas : l.finParcelasPadrao),
    finCarencia: txt(f.carencia_meses !== undefined ? f.carencia_meses : l.finCarenciaMeses),
    cartaoMax: txt(k.parcelas_max ?? 12),
    cartaoPadrao: txt(k.parcelas_padrao ?? 3),
    cartaoAcrescimos: (k.acrescimo_pct ?? ACRESCIMO_CARTAO_SUGERIDO).map(txt),
  }
}

const CHAVES_CFG04 = ['impostos_pct', 'comissao_pct', 'lucro_minimo_pct', 'validade_proposta_dias',
  'reajuste_tarifa_aa_pct', 'tarifa_kwh_padrao', 'degradacao_aa_pct', 'boleto_taxa_am_pct', 'financiamento', 'cartao']

/**
 * Formulário inicial. Com política gravada, ela manda. Sem política, sugere as
 * três linhas que o operador citou (mão de obra, material, impostos) a partir
 * dos parâmetros ANTIGOS do navegador — marcados como sugestão até salvar.
 */
export function formularioInicial(politica, legado = null) {
  const p = politica && typeof politica === 'object' ? politica : {}
  const l = legado ?? {}
  const temGravada = Object.keys(p).length > 0
  if (temGravada) {
    let custos = (p.custos_adicionais ?? []).map((c) => ({ descricao: c.descricao, base: c.base, valor: txt(c.valor) }))
    const base = camposCfg04(p, l)
    // Imposto que estava como "custo adicional %" sobre kit + estrutura passa ao
    // campo próprio, que incide sobre a parte Forte Solar. Só sugestão até salvar.
    let impostoMigrado = false
    if (p.impostos_pct === undefined) {
      const i = custos.findIndex((c) => /impost/i.test(c.descricao) && c.base === 'pct')
      if (i >= 0) {
        base.impostos = custos[i].valor
        custos = custos.filter((_, n) => n !== i)
        impostoMigrado = true
      }
    }
    return {
      sugestao: false,
      pendentesCfg04: CHAVES_CFG04.some((k) => p[k] === undefined),
      impostoMigrado,
      inflacao: txt(p.inflacao_energia_aa_pct),
      pacotePct: txt(p.pacote_pct),
      extra: Object.fromEntries(Object.entries(p.extra_estrutura_r_por_modulo ?? {}).map(([k, v]) => [k, txt(v)])),
      pagador: p.pagador_extra_estrutura ?? '',
      custos,
      ...base,
    }
  }
  return {
    sugestao: true,
    pendentesCfg04: true,
    impostoMigrado: false,
    inflacao: txt(l.inflacaoEnergiaPct),
    pacotePct: txt(l.markupPadraoPct ?? l.markupPct),
    extra: {},
    pagador: '',
    custos: [
      { descricao: 'Mão de obra (instalação)', base: 'por_modulo', valor: txt(l.precoMaoDeObra) },
      { descricao: 'Material elétrico (cabos, proteções)', base: 'fixo', valor: txt(l.precoCabosProtecao) },
    ],
    ...camposCfg04({}, l),
  }
}

/**
 * Formulário → política. Devolve `{ politica, erros }`; com erro, nada é salvo.
 * Linha de custo totalmente vazia é descartada; linha pela metade é erro.
 */
export function paraPolitica(f) {
  const erros = []
  const n = (rotulo, v) => {
    const x = numero(v)
    if (Number.isNaN(x)) { erros.push(`${rotulo}: informe um número ≥ 0.`); return null }
    return x
  }
  const inflacao = n('Inflação energética', f.inflacao)
  const pacote = n('% Forte Solar', f.pacotePct)
  const extra = {}
  for (const [tipo, v] of Object.entries(f.extra ?? {})) {
    const x = n(`Extra de estrutura ${tipo}`, v)
    if (x !== null) extra[tipo] = x
  }
  const custos = []
  for (const [i, c] of (f.custos ?? []).entries()) {
    const desc = (c.descricao ?? '').trim()
    const vazio = desc === '' && txt(c.valor).trim() === ''
    if (vazio) continue
    if (desc === '') { erros.push(`Custo ${i + 1}: falta a descrição.`); continue }
    const valor = n(desc, c.valor)
    if (valor === null) {
      if (!erros.some((e) => e.startsWith(desc))) erros.push(`${desc}: falta o valor.`)
      continue
    }
    custos.push({ descricao: desc, base: c.base, valor })
  }
  const pct100 = (rotulo, v) => {
    const x = n(rotulo, v)
    if (x !== null && x >= 100) { erros.push(`${rotulo}: deve ser menor que 100%.`); return null }
    return x
  }
  const inteiro = (rotulo, v, min) => {
    const x = n(rotulo, v)
    if (x !== null && (!Number.isInteger(x) || x < min)) { erros.push(`${rotulo}: informe um número inteiro ≥ ${min}.`); return null }
    return x
  }
  const impostos = pct100('Impostos', f.impostos)
  const comissao = pct100('Comissão', f.comissao)
  const lucroMin = n('Lucro mínimo', f.lucroMin)
  const validade = inteiro('Validade da proposta', f.validade, 0)
  const reajuste = n('Reajuste anual da tarifa', f.reajuste)
  const tarifa = n('Tarifa kWh padrão', f.tarifa)
  const degradacao = n('Degradação dos módulos', f.degradacao)
  const boleto = n('Taxa do boleto', f.boleto)
  const finTaxa = n('Juros do financiamento', f.finTaxa)
  const finParcelas = inteiro('Parcelas do financiamento', f.finParcelas, 1)
  const finCarencia = inteiro('Carência', f.finCarencia, 0)
  const cartaoMax = inteiro('Máximo de parcelas no cartão', f.cartaoMax, 1)
  const cartaoPadrao = inteiro('Parcelas exibidas por padrão', f.cartaoPadrao, 1)
  if (cartaoMax !== null && cartaoMax > 24) erros.push('Máximo de parcelas no cartão: até 24.')
  if (cartaoMax !== null && cartaoPadrao !== null && cartaoPadrao > cartaoMax) {
    erros.push('Parcelas exibidas por padrão não podem passar do máximo.')
  }
  const acrescimos = (f.cartaoAcrescimos ?? []).slice(0, cartaoMax ?? 12)
    .map((v, i) => n(`Cartão ${i + 1}x`, v))

  const politica = {
    inflacao_energia_aa_pct: inflacao,
    pacote_pct: pacote,
    extra_estrutura_r_por_modulo: extra,
    pagador_extra_estrutura: f.pagador || null,
    custos_adicionais: custos,
    impostos_pct: impostos,
    comissao_pct: comissao,
    lucro_minimo_pct: lucroMin,
    validade_proposta_dias: validade,
    reajuste_tarifa_aa_pct: reajuste,
    tarifa_kwh_padrao: tarifa,
    degradacao_aa_pct: degradacao,
    boleto_taxa_am_pct: boleto,
    financiamento: { taxa_am_pct: finTaxa, parcelas: finParcelas, carencia_meses: finCarencia },
    cartao: { parcelas_max: cartaoMax, parcelas_padrao: cartaoPadrao, acrescimo_pct: acrescimos },
  }
  if (impostos !== null && custos.some((c) => /impost/i.test(c.descricao))) {
    erros.push('Impostos aparecem duas vezes: remova a linha "Impostos" dos custos adicionais.')
  }
  return { politica, erros }
}
