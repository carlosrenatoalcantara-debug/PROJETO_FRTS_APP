/**
 * orcamentoOpcao.js — preço e orçamento de UMA opção — FV-COM-001 F1c.
 *
 * O operador digita o valor do kit (cotação do distribuidor). O resto vem da
 * política comercial (Configurações) e do projeto: quantidade de módulos da
 * composição e tipo de estrutura. Quem calcula é o motor canônico
 * `precificarOpcao` (fv-shared), em centavos — aqui não há aritmética de preço.
 *
 * ── Gravação ────────────────────────────────────────────────────────────────
 * O Orçamento deriva de UMA Cotação (M-1, imutável). A cotação da opção guarda
 * premissas (a necessidade) + composição + tecnologia. Se equipamentos ou
 * necessidade mudaram, nasce outra cotação e outro orçamento; o rascunho
 * anterior é cancelado com motivo, nunca apagado (INV-ORC-2).
 *
 * Puro: sem React, sem I/O.
 */
import { precificarOpcao } from '@fortesolar/fv-shared/financeiro/precificacao-opcao'
import { daArranjos, totalModulos } from './composicao'
import { ultimaCotacao } from './necessidade'

export const PREFIXO_KIT = 'Kit fotovoltaico'
export const DESCRICAO_PACOTE = 'Forte Solar (projeto, execução e material elétrico)'

const num = (v) => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(String(v).replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

/** Composição gravada da opção (fonte: `arranjos[]`, fallback legado). */
export function composicaoDaOpcao(projeto) {
  const a = daArranjos(projeto?.arranjos)
  if (a && (a.paineis.length || a.inversores.length)) return a
  const eq = projeto?.equipamentos ?? {}
  const inv = eq.inversor
  return {
    paineis: eq.paineis ?? [],
    inversores: inv && (inv.marca || inv.modelo) ? [{ ...inv, quantidade: inv.quantidade ?? 1 }] : [],
  }
}

/** Itens de composição da cotação: só o que tem id de catálogo e quantidade ≥ 1. */
export function composicaoParaCotacao(comp) {
  const itens = []
  for (const [papel, lista] of [['modulo', comp?.paineis], ['inversor', comp?.inversores], ['otimizador', comp?.otimizadores]]) {
    for (const e of lista ?? []) {
      const q = num(e?.quantidade)
      if (e?.equipamento_id && q !== null && q >= 1) {
        itens.push({ equipamento_ref: String(e.equipamento_id), quantidade: q, papel })
      }
    }
  }
  return itens
}

/**
 * Preço da opção pelo motor canônico. `ajustes` = sobrescrita desta opção
 * (ex.: outro % Forte Solar), sem mexer na política da empresa.
 */
export function precoDaOpcao({ projeto, valorKitR, politica, ajustes = {} }) {
  const comp = composicaoDaOpcao(projeto)
  return precificarOpcao({
    valorKitR: num(valorKitR),
    quantidadeModulos: totalModulos(comp),
    tipoEstrutura: projeto?.equipamentos?.estrutura?.tipo || null,
    politica: politica ?? {},
    ajustes,
  })
}

/**
 * Linhas do motor → itens do Orçamento. Só quando o preço fechou (sem nulos).
 * Desconto e comissão NÃO viram itens: entram no item Forte Solar (líquido),
 * para que nada interno chegue a quem lê os itens (proposta, PDF). O detalhe
 * fica em `precificacao`. A soma dos itens é sempre o total.
 */
export function itensDoPreco(preco, { fornecedor = '' } = {}) {
  if (!preco || preco.total_r === null) return null
  const centavos = (cat) => preco.linhas
    .filter((l) => l.categoria === cat)
    .reduce((s, l) => s + Math.round(l.valor_r * 100), 0)
  const itens = []
  for (const l of preco.linhas) {
    if (l.categoria === 'kit') {
      const f = fornecedor.trim()
      itens.push({ descricao: f ? `${PREFIXO_KIT} — ${f}` : PREFIXO_KIT, tipo: 'material', quantidade: 1, valor_unitario_r: l.valor_r })
    } else if (l.categoria === 'estrutura_extra') {
      itens.push({ descricao: l.descricao, tipo: 'material', quantidade: 1, valor_unitario_r: l.valor_r })
    } else if (l.categoria === 'pacote_forte_solar') {
      const liquido = Math.round(l.valor_r * 100) + centavos('desconto') + centavos('comissao')
      itens.push({ descricao: DESCRICAO_PACOTE, tipo: 'servico', quantidade: 1, valor_unitario_r: liquido / 100 })
    }
  }
  return itens
}

/**
 * Texto do campo único de desconto → { tipo, valor }. "10%" é percentual;
 * "500", "1.000,50" ou "R$ 500" é em reais. Vazio → null; inválido → NaN.
 */
export function lerDesconto(texto) {
  const t = String(texto ?? '').trim()
  if (t === '') return null
  const pct = t.endsWith('%')
  let n = t.replace(/%$/, '').replace(/R\$/i, '').replace(/\s/g, '')
  if (n.includes(',')) n = n.replace(/\./g, '').replace(',', '.')
  const v = Number(n)
  if (n === '' || !Number.isFinite(v) || v < 0 || (pct && v > 100)) return NaN
  return { tipo: pct ? 'pct' : 'r', valor: v }
}

/**
 * Linhas digitadas de custo extra → { custos, invalidos }.
 * Cada linha: { descricao, base: 'fixo'|'por_modulo'|'pct', valor (texto pt-BR) }.
 * Linha totalmente vazia é ignorada; linha incompleta ou inválida vai em `invalidos`
 * (índices) e NÃO entra em `custos`, para não gravar lixo.
 */
export function lerCustosExtras(linhas) {
  const custos = []
  const invalidos = []
  ;(Array.isArray(linhas) ? linhas : []).forEach((l, i) => {
    const desc = String(l?.descricao ?? '').trim()
    const texto = String(l?.valor ?? '').trim()
    if (desc === '' && texto === '') return
    let n = texto.replace(/R\$/i, '').replace(/\s/g, '')
    if (n.includes(',')) n = n.replace(/\./g, '').replace(',', '.')
    const v = n === '' ? NaN : Number(n)
    const base = ['fixo', 'por_modulo', 'pct'].includes(l?.base) ? l.base : 'fixo'
    const ok = desc !== '' && desc.length <= 120 && Number.isFinite(v) && v >= 0 && !(base === 'pct' && v >= 100)
    if (!ok) { invalidos.push(i); return }
    custos.push({ descricao: desc, base, valor: v })
  })
  return { custos, invalidos }
}

/** Custo extra gravado → linha editável. */
export const linhaDeCustoExtra = (c) => ({
  descricao: c?.descricao ?? '', base: c?.base ?? 'fixo', valor: c?.valor === undefined || c?.valor === null ? '' : String(c.valor).replace('.', ','),
})

/** Desconto gravado → texto do campo. */
export const textoDoDesconto = (d) => (!d ? '' : d.tipo === 'pct' ? `${d.valor}%` : String(d.valor))

/** Memória do preço gravada no Orçamento (ver backend dominio/orcamento/precificacao). */
export function precificacaoDoPreco(preco, {
  valorKitR, fornecedor = '', desconto = null, comissaoAtiva = true, ajustePacotePct = null,
  custosExtras = [], kitMargem = null, kitRetencaoPct = null, kitPagamento = null, em = new Date(),
} = {}) {
  const m = preco?.margem ?? null
  const mem = preco?.memoria ?? {}
  return {
    valor_kit_r: num(valorKitR) ?? 0,
    fornecedor: fornecedor.trim() || null,
    desconto: desconto || null,
    comissao_ativa: comissaoAtiva !== false,
    ajuste_pacote_pct: ajustePacotePct ?? null,
    custos_extras: custosExtras.length ? custosExtras : null,
    // Só quando usados: orçamento sem margem de kit grava o mesmo de antes.
    ...(kitMargem ? { kit_margem: kitMargem, kit_retencao_pct: kitRetencaoPct ?? 0 } : {}),
    ...(kitPagamento ? { kit_pagamento: kitPagamento } : {}),
    resultado: {
      faixa: m?.faixa ?? null,
      lucro_r: m?.lucro_r ?? null,
      lucro_pct: m?.lucro_pct ?? null,
      lucro_minimo_pct: m?.lucro_minimo_pct ?? null,
      custo_base_r: m?.custo_base_r ?? null,
      piso_r: m?.piso_r ?? null,
      impostos_r: mem.impostos_r ?? null,
      comissao_r: mem.comissao_r ?? null,
      desconto_r: mem.desconto_r ?? null,
      ...(mem.kit_margem ? { margem_kit_r: mem.kit_margem.margem_r, retencao_kit_r: mem.kit_margem.retido_r } : {}),
    },
    calculado_em: em.toISOString(),
  }
}

/**
 * Reabertura: kit, fornecedor, desconto, comissão e % lidos do orçamento.
 * Fonte: a memória `precificacao`; orçamentos anteriores a ela caem no item do kit.
 */
export function kitDoOrcamento(orcamento) {
  const p = orcamento?.precificacao
  if (p && typeof p === 'object') {
    return {
      valorKitR: num(p.valor_kit_r),
      fornecedor: p.fornecedor ?? '',
      desconto: p.desconto ?? null,
      comissaoAtiva: p.comissao_ativa !== false,
      ajustePacotePct: p.ajuste_pacote_pct ?? null,
      custosExtras: Array.isArray(p.custos_extras) ? p.custos_extras : [],
      kitMargem: p.kit_margem, kitRetencaoPct: p.kit_retencao_pct, kitPagamento: p.kit_pagamento,   // ausentes em orçamento sem margem de kit
    }
  }
  const vazio = { valorKitR: null, fornecedor: '', desconto: null, comissaoAtiva: true, ajustePacotePct: null, custosExtras: [] }
  const item = (orcamento?.itens ?? []).find((i) => String(i?.descricao ?? '').startsWith(PREFIXO_KIT))
  if (!item) return vazio
  const [, fornecedor = ''] = String(item.descricao).split(' — ')
  const valor = num(item.valor_unitario_r)
  const q = num(item.quantidade) ?? 1
  return { ...vazio, valorKitR: valor === null ? null : valor * q, fornecedor }
}

const chaveComposicao = (itens) => JSON.stringify(
  [...(itens ?? [])]
    .map((i) => [String(i.equipamento_ref), Number(i.quantidade), i.papel ?? null])
    .sort((a, b) => (a.join('|') < b.join('|') ? -1 : 1)))

/**
 * Decide o que gravar. Devolve uma lista de passos, sem executar nada:
 *   { tipo: 'bloqueado', motivo }
 *   { tipo: 'criar_cotacao', dados }
 *   { tipo: 'cancelar_orcamento', id, motivo }
 *   { tipo: 'atualizar_orcamento', id, itens }
 *   { tipo: 'criar_orcamento', itens }          (cotação = a recém-criada ou a reaproveitada)
 */
export function planoDeGravacao({ vigente, cotacoes, tecnologia, composicao, itens, precificacao = null }) {
  if (!itens?.length) return [{ tipo: 'bloqueado', motivo: 'Preço incompleto: confira o valor do kit e as lacunas.' }]
  if (vigente?.estado === 'APROVADO') {
    return [{ tipo: 'bloqueado', motivo: 'Esta opção já tem orçamento aprovado — ele está congelado.' }]
  }
  if (!composicao?.length) {
    return [{ tipo: 'bloqueado', motivo: 'Escolha os equipamentos (seção 2) e salve a composição antes do preço.' }]
  }
  const necessidade = ultimaCotacao(cotacoes)
  if (!necessidade) {
    return [{ tipo: 'bloqueado', motivo: 'Salve a Necessidade do cliente (seção 1) antes do preço.' }]
  }
  const tec = tecnologia || 'a_definir'
  const cotacaoServe = necessidade
    && necessidade.tecnologia === tec
    && chaveComposicao(necessidade.composicao) === chaveComposicao(composicao)
  const passos = []
  if (!cotacaoServe) {
    passos.push({
      tipo: 'criar_cotacao',
      dados: {
        rotulo: 'Orçamento da opção',
        tecnologia: tec,
        premissas: { ...(necessidade?.premissas ?? {}) },
        composicao,
      },
    })
  }
  const mesmaOrigem = cotacaoServe && vigente && String(vigente.cotacao_ref) === String(necessidade._id)
  if (vigente?.estado === 'RASCUNHO' && mesmaOrigem) {
    passos.push({ tipo: 'atualizar_orcamento', id: vigente._id, itens, precificacao })
    return passos
  }
  if (vigente && ['RASCUNHO', 'EMITIDO'].includes(vigente.estado)) {
    passos.push({ tipo: 'cancelar_orcamento', id: vigente._id, motivo: 'Substituído: equipamentos, necessidade ou preço mudaram' })
  }
  passos.push({ tipo: 'criar_orcamento', itens, precificacao, cotacaoRef: cotacaoServe ? necessidade._id : null })
  return passos
}
