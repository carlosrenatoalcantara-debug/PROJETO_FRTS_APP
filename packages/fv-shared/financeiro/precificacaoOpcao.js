/**
 * precificacaoOpcao.js — composição de preço de uma opção de kit — FV-ORC-000 Fase 1.
 *
 * ── Regra decidida (D2) ──────────────────────────────────────────────────────
 *   kit (cotação do distribuidor)
 * + extra de estrutura = R$/módulo do tipo de estrutura × módulos (só se > 0)
 * + pacote Forte Solar = pct × (kit + extra) + custos adicionais
 *   ───────────────────
 *   total instalado
 *
 * FV-COM-001 (2026-11-29), quando configurados:
 *   imposto  = % sobre o que a Forte Solar RECEBE (não sobre o kit, que o
 *              cliente paga direto à distribuidora) — embutido na linha Forte Solar
 * − desconto = só sobre a linha Forte Solar (R$ ou %)
 * + comissão = % sobre o total vendido após o desconto; nunca aparece ao cliente
 *   margem do kit = quanto o distribuidor cobra a mais do cliente e repassa à Forte
 *              Solar, menos o que ele retém de imposto. Entra no preço do kit.
 *   margem   = lucro × piso (custo × (1 + lucro mínimo)); só AVISA, nunca trava
 *
 * O % e os R$/módulo vêm de Configurações; cada proposta pode sobrescrever.
 * Uma opção também pode ter o pacote FIXO (valor em R$) — o modo fica gravado
 * na saída para que nunca se misture regra sem aviso (erro nº 4 do diagnóstico).
 * O cliente nunca vê o %: a saída separa `memoria` (interna) de `linhas`.
 *
 * ── Dinheiro ─────────────────────────────────────────────────────────────────
 * Toda conta é feita em CENTAVOS inteiros. Arredondamento comercial (meio para
 * cima) em cada linha; a soma das linhas é o total, sem reconciliação mágica.
 * Parcelas: as intermediárias arredondam meio para cima, a ÚLTIMA absorve a
 * diferença — a soma das parcelas é sempre exatamente o valor parcelado.
 *
 * ── O que NÃO faz ────────────────────────────────────────────────────────────
 * Não cria padrão: sem % configurado e sem valor fixo, o pacote é lacuna. Tipo
 * de estrutura sem valor configurado vale 0 (a regra do operador: só Solo e Laje
 * têm acréscimo) mas é registrado na memória.
 *
 * Puro: sem I/O, sem React, sem Mongoose.
 */

export const MODO_PACOTE = Object.freeze({ PERCENTUAL: 'percentual', FIXO: 'fixo' })
export const BASE_CUSTO = Object.freeze({ POR_MODULO: 'por_modulo', FIXO: 'fixo', PCT: 'pct' })
export const CATEGORIA = Object.freeze({
  KIT: 'kit',
  ESTRUTURA_EXTRA: 'estrutura_extra',
  PACOTE_FORTE_SOLAR: 'pacote_forte_solar',
  DESCONTO: 'desconto',
  COMISSAO: 'comissao',
})
export const PAGADOR = Object.freeze({ DISTRIBUIDORA: 'distribuidora', FORTE_SOLAR: 'forte_solar' })

function _num(v) {
  if (v === null || v === undefined || v === '') return null
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : null
}

/** Reais → centavos inteiros, meio para cima (sem erro binário em x,xx5). */
export function paraCentavos(reais) {
  const n = _num(reais)
  if (n === null) return null
  // toFixed(6) estabiliza 0,1+0,2 antes de escalar; Math.round com sinal simétrico.
  const escalado = Number((n * 100).toFixed(6))
  return Math.sign(escalado) * Math.round(Math.abs(escalado))
}
export const paraReais = (centavos) => (centavos === null ? null : centavos / 100)

/** Fração de um valor em centavos, arredondada meio para cima. */
const _fracaoCentavos = (centavos, fracao) =>
  Math.round(Number((centavos * fracao).toFixed(6)))

/**
 * Divide um valor em parcelas: entrada fixa + marcos percentuais do saldo.
 * A última parcela absorve o centavo.
 *
 * @param {Object} p
 * @param {number} p.valorR          valor a parcelar (R$)
 * @param {number} [p.entradaR]      entrada fixa (R$), 0 se ausente
 * @param {Array<{descricao:string, pct:number}>} p.marcos  % do SALDO; soma = 100
 */
export function parcelarPagamento({ valorR, entradaR = 0, marcos = [] } = {}) {
  const lacunas = []
  const total = paraCentavos(valorR)
  const entrada = paraCentavos(entradaR ?? 0)
  if (total === null || total < 0) {
    return { parcelas: [], lacunas: ['Valor a parcelar ausente ou inválido.'] }
  }
  if (entrada === null || entrada < 0 || entrada > total) {
    return { parcelas: [], lacunas: ['Entrada inválida ou maior que o valor.'] }
  }
  const lista = Array.isArray(marcos) ? marcos : []
  const pcts = lista.map((m) => _num(m?.pct))
  if (pcts.some((p) => p === null || p < 0)) {
    return { parcelas: [], lacunas: ['Marco de pagamento sem % válido.'] }
  }
  const somaPct = pcts.reduce((s, p) => s + p, 0)
  const saldo = total - entrada
  if (lista.length === 0 && saldo > 0) {
    return { parcelas: [], lacunas: ['Há saldo após a entrada, mas nenhum marco de pagamento.'] }
  }
  if (lista.length > 0 && Math.abs(somaPct - 100) > 1e-9) {
    return { parcelas: [], lacunas: [`Marcos somam ${somaPct}% do saldo; precisam somar 100%.`] }
  }

  const parcelas = []
  if (entrada > 0) parcelas.push({ descricao: 'Entrada', valor_r: paraReais(entrada) })
  let acumulado = 0
  lista.forEach((m, i) => {
    const ultima = i === lista.length - 1
    const c = ultima ? saldo - acumulado : _fracaoCentavos(saldo, pcts[i] / 100)
    acumulado += c
    parcelas.push({ descricao: m?.descricao ?? `Parcela ${i + 1}`, pct_saldo: pcts[i], valor_r: paraReais(c) })
  })
  return { parcelas, lacunas }
}

/**
 * Preço de uma opção.
 *
 * @param {Object} p
 * @param {number} p.valorKitR          valor do kit na cotação do distribuidor
 * @param {number} p.quantidadeModulos
 * @param {string} p.tipoEstrutura      `valor` de TIPOS_ESTRUTURA (ex.: 'Solo')
 * @param {Object} p.politica           Configurações (CFG-04)
 * @param {number}  [p.politica.pacote_pct]                        % sobre (kit + extra)
 * @param {Object}  [p.politica.extra_estrutura_r_por_modulo]      { Solo: 125, Laje: 25 }
 * @param {Array}   [p.politica.custos_adicionais]                 [{descricao, base, valor}]
 * @param {Object}  [p.politica.pagamento]                         { entrada_r, marcos[] }
 * @param {string}  [p.politica.pagador_extra_estrutura]           PAGADOR
 * @param {Object} [p.ajustes]  sobrescrita desta proposta: { pacote_pct?, pacote_valor_r?,
 *   extra_estrutura_r_por_modulo?, custos_adicionais?, custos_extras?, pagamento? }.
 *   `pacote_valor_r` põe o pacote em modo FIXO. `custos_extras` [{descricao, base, valor}]
 *   SOMA aos custos da política (não os substitui) e entra no preço do cliente.
 *   `kit_margem` { tipo: 'pct'|'r', valor } soma ao preço do kit; `kit_retencao_pct` é o
 *   que o distribuidor desconta DESSA margem antes de repassar. O % Forte Solar continua
 *   calculado sobre o preço do distribuidor, sem margem sobre margem.
 */
export function precificarOpcao({
  valorKitR, quantidadeModulos, tipoEstrutura = null, politica = {}, ajustes = {},
} = {}) {
  const lacunas = []
  const pol = { ...(politica ?? {}), ...(ajustes ?? {}) }

  const kitCusto = paraCentavos(valorKitR)
  if (kitCusto === null || kitCusto < 0) lacunas.push('Valor do kit ausente ou inválido.')

  // ── Margem sobre o kit (faturada pelo distribuidor e repassada) ───────────
  let margemKit = 0
  const mk = ajustes?.kit_margem
  if (mk && mk.valor !== null && mk.valor !== undefined && mk.valor !== '') {
    const v = _num(mk.valor)
    if (v === null || v < 0) { lacunas.push('Margem sobre o kit inválida.'); margemKit = null }
    else if (kitCusto !== null) margemKit = mk.tipo === 'pct' ? _fracaoCentavos(kitCusto, v / 100) : paraCentavos(v)
  }
  const retPct = _num(ajustes?.kit_retencao_pct) ?? 0
  const retencaoOk = retPct >= 0 && retPct <= 100
  if (!retencaoOk) lacunas.push('% que o distribuidor desconta da margem é inválido.')
  const retido = margemKit === null || !retencaoOk ? null : _fracaoCentavos(margemKit, retPct / 100)
  // Daqui em diante `kit` é o que o CLIENTE paga ao distribuidor.
  const kit = kitCusto === null || margemKit === null || retido === null ? null : kitCusto + margemKit

  const qtdBruta = _num(quantidadeModulos)
  const qtd = qtdBruta !== null && Number.isInteger(qtdBruta) && qtdBruta > 0 ? qtdBruta : null
  if (qtd === null) lacunas.push('Quantidade de módulos ausente ou não inteira.')

  // ── Extra de estrutura ────────────────────────────────────────────────────
  const tabela = pol.extra_estrutura_r_por_modulo ?? {}
  let extraPorModulo = 0
  if (tipoEstrutura) {
    const v = _num(tabela[tipoEstrutura])
    if (tabela[tipoEstrutura] !== undefined && (v === null || v < 0)) {
      lacunas.push(`Extra de estrutura configurado para ${tipoEstrutura} é inválido.`)
    } else if (v !== null) extraPorModulo = v
  } else {
    lacunas.push('Tipo de estrutura não informado: extra de estrutura considerado 0.')
  }
  const extraPorModuloC = paraCentavos(extraPorModulo)
  const extra = qtd === null ? null : extraPorModuloC * qtd

  // ── Pacote Forte Solar ────────────────────────────────────────────────────
  const baseC = kit === null || extra === null ? null : kitCusto + extra
  const fixo = _num(pol.pacote_valor_r)
  const pct = _num(pol.pacote_pct)
  let modo = null
  let pacoteBase = null
  if (pol.pacote_valor_r !== undefined && pol.pacote_valor_r !== null) {
    if (fixo === null || fixo < 0) lacunas.push('Valor fixo do pacote inválido.')
    else { modo = MODO_PACOTE.FIXO; pacoteBase = paraCentavos(fixo) }
  } else if (pct === null) {
    lacunas.push('% do pacote Forte Solar não configurado e sem valor fixo nesta proposta.')
  } else if (pct < 0) {
    lacunas.push('% do pacote Forte Solar negativo.')
  } else {
    modo = MODO_PACOTE.PERCENTUAL
    pacoteBase = baseC === null ? null : _fracaoCentavos(baseC, pct / 100)
  }

  // ── Custos adicionais (somam no pacote; cliente vê só o total) ───────────
  const custos = []
  // `ajustes.custos_extras`: custos só desta proposta, somados aos da política.
  const listaCustos = [
    ...(Array.isArray(pol.custos_adicionais) ? pol.custos_adicionais : []),
    ...(Array.isArray(ajustes?.custos_extras) ? ajustes.custos_extras : []),
  ]
  for (const [i, c] of listaCustos.entries()) {
    const valor = _num(c?.valor)
    const desc = c?.descricao || `Custo adicional ${i + 1}`
    if (valor === null || valor < 0) { lacunas.push(`${desc}: valor inválido.`); continue }
    let centavos = null
    if (c?.base === BASE_CUSTO.FIXO) centavos = paraCentavos(valor)
    else if (c?.base === BASE_CUSTO.POR_MODULO) centavos = qtd === null ? null : paraCentavos(valor) * qtd
    else if (c?.base === BASE_CUSTO.PCT) centavos = baseC === null ? null : _fracaoCentavos(baseC, valor / 100)
    else { lacunas.push(`${desc}: base de cálculo desconhecida (${c?.base}).`); continue }
    custos.push({ descricao: desc, base: c.base, valor: valor, valor_r: paraReais(centavos) })
  }
  const custosC = custos.some((c) => c.valor_r === null) ? null
    : custos.reduce((s, c) => s + paraCentavos(c.valor_r), 0)

  const pagadorExtra = Object.values(PAGADOR).includes(pol.pagador_extra_estrutura)
    ? pol.pagador_extra_estrutura : null

  // ── Impostos, comissão, desconto (FV-COM-001) ─────────────────────────────
  // Imposto incide sobre o que a FORTE SOLAR recebe (o kit o cliente paga
  // direto à distribuidora): extra de estrutura (se passa pela Forte Solar) +
  // linha Forte Solar − desconto + comissão. A comissão é % sobre o total
  // vendido (kit + estrutura + Forte Solar − desconto), e entra e sai: o
  // cliente paga, a Forte Solar repassa. Por isso não é lucro.
  //
  // A linha Forte Solar L embute o imposto por gross-up, para que, sem
  // desconto, o lucro seja exatamente o pacote base (% + nada mais):
  //   L = (P + Cx + t·(E_fs + c·(K + E))) / (1 − t·(1 + c))
  const tPct = _num(pol.impostos_pct)
  const cPctCfg = _num(pol.comissao_pct)
  const lucroMin = _num(pol.lucro_minimo_pct)
  if (pol.impostos_pct != null && (tPct === null || tPct < 0 || tPct >= 100)) lacunas.push('% de impostos inválido.')
  if (pol.comissao_pct != null && (cPctCfg === null || cPctCfg < 0 || cPctCfg >= 100)) lacunas.push('% de comissão inválido.')
  const t = tPct !== null && tPct >= 0 && tPct < 100 ? tPct / 100 : 0
  const comissaoAtiva = pol.comissao_ativa !== false && cPctCfg !== null && cPctCfg > 0 && cPctCfg < 100
  const c = comissaoAtiva ? cPctCfg / 100 : 0
  if (t > 0 && custos.some((x) => /impost/i.test(x.descricao))) {
    lacunas.push('Impostos aparecem duas vezes: no campo de impostos e na lista de custos adicionais.')
  }
  const extraFs = extra === null ? null : (pagadorExtra === PAGADOR.DISTRIBUIDORA ? 0 : extra)

  let pacote = null
  const den = 1 - t * (1 + c)
  if (pacoteBase !== null && custosC !== null && t === 0 && c === 0) {
    pacote = pacoteBase + custosC   // sem imposto nem comissão: regra original
  } else if (pacoteBase !== null && custosC !== null && kit !== null && extra !== null) {
    if (den <= 0) lacunas.push('Impostos e comissão somam 100% ou mais: preço impossível.')
    else pacote = Math.round(Number(((pacoteBase + custosC + t * (extraFs + c * (kit + extra))) / den).toFixed(6)))
  }

  // Desconto: só sobre a linha Forte Solar. { tipo: 'pct' | 'r', valor }.
  let desconto = 0
  const dsc = pol.desconto
  if (dsc && dsc.valor !== null && dsc.valor !== undefined && dsc.valor !== '') {
    const v = _num(dsc.valor)
    if (v === null || v < 0) { lacunas.push('Desconto inválido.'); desconto = null }
    else if (pacote !== null) {
      desconto = dsc.tipo === 'pct' ? _fracaoCentavos(pacote, v / 100) : paraCentavos(v)
      if (desconto > pacote) { lacunas.push('Desconto maior que o valor Forte Solar.'); desconto = null }
    }
  }

  const vendaSemComissao = pacote === null || desconto === null || kit === null || extra === null
    ? null : kit + extra + pacote - desconto
  const comissao = vendaSemComissao === null ? null : _fracaoCentavos(vendaSemComissao, c)
  const recebidoFs = vendaSemComissao === null ? null : extraFs + pacote - desconto + comissao
  const impostos = recebidoFs === null ? null : _fracaoCentavos(recebidoFs, t)

  // ── Margem: lucro = o que sobra da linha Forte Solar após custos e impostos.
  // Piso = custo × (1 + lucro mínimo). Nunca trava: é aviso ao operador.
  let margem = null
  if (vendaSemComissao !== null) {
    const custoBase = kitCusto + retido + extra + custosC + impostos
    const lucro = pacote - desconto - custosC - impostos + (margemKit - retido)
    const lucroPiso = lucroMin === null ? null : _fracaoCentavos(custoBase, lucroMin / 100)
    const faixa = lucro <= 0 ? 'vermelho' : (lucroPiso !== null && lucro < lucroPiso ? 'laranja' : 'ok')
    margem = {
      faixa,
      lucro_r: paraReais(lucro),
      lucro_pct: custoBase > 0 ? Number(((lucro / custoBase) * 100).toFixed(2)) : null,
      lucro_minimo_pct: lucroMin,
      custo_base_r: paraReais(custoBase),
      piso_r: lucroPiso === null ? null : paraReais(custoBase + lucroPiso),
    }
  }

  // ── Linhas (visão do operador) ────────────────────────────────────────────
  const linhas = [
    { categoria: CATEGORIA.KIT, descricao: 'Kit / equipamentos', pagador: PAGADOR.DISTRIBUIDORA, valor_r: paraReais(kit) },
  ]
  if (extra !== null && extra > 0) {
    if (pagadorExtra === null) lacunas.push('Pagador do extra de estrutura não definido.')
    linhas.push({
      categoria: CATEGORIA.ESTRUTURA_EXTRA,
      descricao: `Estrutura ${tipoEstrutura}`,
      pagador: pagadorExtra,
      valor_r: paraReais(extra),
    })
  }
  linhas.push({
    categoria: CATEGORIA.PACOTE_FORTE_SOLAR,
    descricao: 'Forte Solar (projeto, execução e material elétrico)',
    pagador: PAGADOR.FORTE_SOLAR,
    valor_r: paraReais(pacote),
  })
  if (desconto === null || desconto > 0) {
    linhas.push({ categoria: CATEGORIA.DESCONTO, descricao: 'Desconto', pagador: PAGADOR.FORTE_SOLAR,
      valor_r: desconto === null ? null : -paraReais(desconto) })
  }
  if (c > 0) {
    linhas.push({ categoria: CATEGORIA.COMISSAO, descricao: `Comissão (${cPctCfg}%)`, pagador: PAGADOR.FORTE_SOLAR,
      valor_r: paraReais(comissao) })
  }

  const total = linhas.some((l) => l.valor_r === null) ? null
    : linhas.reduce((s, l) => s + paraCentavos(l.valor_r), 0)

  // ── O que o CLIENTE vê: comissão embutida na linha Forte Solar; o desconto
  // é a queda real do total (inclui a comissão que deixou de incidir). ──────
  let visaoCliente = null
  if (total !== null) {
    const comissaoCheia = _fracaoCentavos(kit + extra + pacote, c)
    const forteCliente = pacote + comissaoCheia
    const totalSemDesconto = kit + extra + forteCliente
    visaoCliente = {
      kit_r: paraReais(kit),
      estrutura_r: extra > 0 ? paraReais(extra) : null,
      forte_solar_r: paraReais(forteCliente),
      desconto_r: paraReais(totalSemDesconto - total),
      total_r: paraReais(total),
    }
  }

  // ── Parcelas do pacote Forte Solar ────────────────────────────────────────
  let pagamento = null
  if (pacote !== null && pol.pagamento) {
    pagamento = parcelarPagamento({
      valorR: paraReais(pacote), entradaR: pol.pagamento.entrada_r ?? 0, marcos: pol.pagamento.marcos ?? [],
    })
    lacunas.push(...pagamento.lacunas)
  }

  return {
    linhas,
    total_r: paraReais(total),
    pagamento,
    margem,
    visao_cliente: visaoCliente,
    memoria: {
      impostos_pct: t > 0 ? tPct : null,
      impostos_r: t > 0 ? paraReais(impostos) : null,
      comissao_pct: c > 0 ? cPctCfg : null,
      comissao_r: c > 0 ? paraReais(comissao) : null,
      desconto_r: desconto === null ? null : paraReais(desconto),
      modo_pacote: modo,
      pacote_pct: modo === MODO_PACOTE.PERCENTUAL ? pct : null,
      base_pacote_r: paraReais(baseC),
      pacote_base_r: paraReais(pacoteBase),
      custos_adicionais: custos,
      extra_estrutura_r_por_modulo: extraPorModulo,
      tipo_estrutura: tipoEstrutura,
      quantidade_modulos: qtd,
      ...(margemKit > 0 && retido !== null ? { kit_margem: {
        kit_distribuidor_r: paraReais(kitCusto), margem_r: paraReais(margemKit), retencao_pct: retPct,
        retido_r: paraReais(retido), liquida_r: paraReais(margemKit - retido),
      } } : {}),
    },
    lacunas,
  }
}

export default {
  MODO_PACOTE, BASE_CUSTO, CATEGORIA, PAGADOR,
  paraCentavos, paraReais, parcelarPagamento, precificarOpcao,
}
