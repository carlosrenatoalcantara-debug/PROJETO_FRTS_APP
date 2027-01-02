/**
 * livroCaixa.js — livro caixa da opção ACEITA (2026-12-02).
 *
 * Regras (decididas com o operador):
 *   • só a opção aceita tem livro caixa;
 *   • receitas (parcelas) e despesas (kit, mão de obra, cabo CA, conectores,
 *     DPS…), cada uma com data, categoria, valor, fornecedor, comprovante e
 *     situação PREVISTO ou REALIZADO;
 *   • o previsto nasce do orçamento congelado (+ política comercial);
 *   • nada se edita nem se apaga: corrige-se por ESTORNO (lançamento inverso
 *     ligado ao original);
 *   • manutenção é categoria própria (custos futuros);
 *   • kit pago pelo cliente DIRETO ao distribuidor fica em quadro separado
 *     (`fora_do_caixa`) e NÃO entra nas somas;
 *   • quitação à vista: o operador registra o total acordado; o Financeiro
 *     aprova; as parcelas pendentes são dadas como recebidas e o desconto vira
 *     lançamento próprio (receita negativa), de modo que o recebido = acordado.
 *
 * Dinheiro em CENTAVOS inteiros internamente; a API fala reais com 2 casas.
 * Módulo PURO: sem banco, sem Express.
 */
import { paraCentavos, paraReais, parcelarPagamento, precificarOpcao, PAGADOR } from '@fortesolar/fv-shared/financeiro/precificacao-opcao'

export const TIPOS = Object.freeze(['receita', 'despesa'])
export const SITUACOES = Object.freeze(['previsto', 'realizado'])

export const CATEGORIAS = Object.freeze({
  receita: [
    ['entrada', 'Entrada'], ['parcela', 'Parcela'], ['margem_kit', 'Margem do kit (repasse do distribuidor)'], ['avulsa', 'Receita avulsa'],
  ],
  despesa: [
    ['kit', 'Kit / equipamentos'], ['estrutura', 'Estrutura'], ['mao_de_obra', 'Mão de obra'],
    ['material_ca', 'Material elétrico CA'], ['cabo_ca', 'Cabo CA'], ['conectores', 'Conectores'],
    ['dps', 'DPS / proteções'], ['custo_obra', 'Custo da obra (política)'], ['frete', 'Frete'],
    ['homologacao', 'Taxas de homologação'], ['impostos', 'Impostos'], ['comissao', 'Comissão'],
    ['manutencao', 'Manutenção'], ['outros', 'Outros'],
  ],
})
/** Geradas pelo sistema; não podem ser escolhidas num lançamento manual. */
export const CATEGORIAS_DO_SISTEMA = Object.freeze(['estorno', 'desconto_quitacao'])

const ROTULO = Object.fromEntries([...CATEGORIAS.receita, ...CATEGORIAS.despesa,
  ['estorno', 'Estorno'], ['desconto_quitacao', 'Desconto de quitação à vista']])
export const rotuloCategoria = (c) => ROTULO[c] ?? c

/** Regra padrão de pagamento quando a política não tem uma gravada. */
export const PAGAMENTO_PADRAO = Object.freeze({
  entrada_r: 1000,
  marcos: [
    { descricao: '50% do saldo na entrega do equipamento', pct: 50 },
    { descricao: '50% do saldo na conclusão', pct: 50 },
  ],
})

const PREFIXO_KIT = 'Kit fotovoltaico'
const DESCRICAO_PACOTE = 'Forte Solar (projeto, execução e material elétrico)'
const DIA_MS = 24 * 60 * 60 * 1000
const texto = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) || null : null)

/** Categoria a partir da descrição de um custo adicional da política. */
function categoriaDoCusto(descricao) {
  const d = String(descricao ?? '').toLowerCase()
  if (/m[aã]o de obra|instala/.test(d)) return 'mao_de_obra'
  if (/material/.test(d)) return 'material_ca'   // "Material elétrico (cabos, proteções)"
  if (/cabo/.test(d)) return 'cabo_ca'
  if (/conector/.test(d)) return 'conectores'
  if (/dps|prote/.test(d)) return 'dps'
  if (/el[eé]tric/.test(d)) return 'material_ca'
  if (/frete/.test(d)) return 'frete'
  return 'custo_obra'
}

/**
 * Lançamentos PREVISTOS a partir do orçamento congelado.
 *
 * @param {object} p
 * @param {object} p.orcamento   { itens[], precificacao }
 * @param {number} p.quantidadeModulos
 * @param {string} [p.tipoEstrutura]
 * @param {object} [p.politica]  fv_padroes.comercial
 * @returns {{ lancamentos: object[], lacunas: string[] }}
 */
export function previstoDoOrcamento({ orcamento, quantidadeModulos = null, tipoEstrutura = null, politica = {} } = {}) {
  const lacunas = []
  const itens = Array.isArray(orcamento?.itens) ? orcamento.itens : []
  const prec = orcamento?.precificacao ?? {}
  const valorItem = (i) => (paraCentavos(i?.valor_unitario_r) ?? 0) * (Number(i?.quantidade) || 0)
  const out = []

  // ── Kit: o cliente paga direto ao distribuidor → fora do caixa ───────────
  const kit = itens.find((i) => String(i?.descricao ?? '').startsWith(PREFIXO_KIT))
  if (kit) {
    out.push({
      tipo: 'despesa', categoria: 'kit', descricao: kit.descricao, valor_c: valorItem(kit),
      fornecedor: prec.fornecedor ?? (String(kit.descricao).split(' — ')[1] || null),
      fora_do_caixa: true, passo_trilha: 'equipamento',
    })
  } else {
    lacunas.push('Orçamento sem item de kit: o quadro do distribuidor fica vazio.')
  }

  // ── Receita da Forte Solar: tudo que não é kit (pacote + estrutura se é nossa)
  const pagadorExtra = politica?.pagador_extra_estrutura ?? null
  let receitaC = 0
  for (const i of itens) {
    if (i === kit) continue
    const ehEstrutura = String(i?.descricao ?? '').startsWith('Estrutura')
    if (ehEstrutura && pagadorExtra === PAGADOR.DISTRIBUIDORA) {
      out.push({ tipo: 'despesa', categoria: 'estrutura', descricao: i.descricao, valor_c: valorItem(i),
        fornecedor: prec.fornecedor ?? null, fora_do_caixa: true, passo_trilha: 'equipamento' })
      continue
    }
    receitaC += valorItem(i)
    if (ehEstrutura) {
      // A estrutura extra passa pela Forte Solar: entra e sai (compra da estrutura).
      out.push({ tipo: 'despesa', categoria: 'estrutura', descricao: i.descricao, valor_c: valorItem(i) })
    }
  }

  // ── Parcelas ─────────────────────────────────────────────────────────────
  const regra = politica?.pagamento && Array.isArray(politica.pagamento.marcos) ? politica.pagamento : PAGAMENTO_PADRAO
  if (!politica?.pagamento) lacunas.push('Política sem regra de pagamento: usada a padrão (R$ 1.000 + 50% na entrega + 50% na conclusão).')
  const entradaR = Math.min(Number(regra.entrada_r) || 0, paraReais(receitaC))
  const parc = parcelarPagamento({ valorR: paraReais(receitaC), entradaR, marcos: regra.marcos })
  lacunas.push(...parc.lacunas)
  parc.parcelas.forEach((p, i) => {
    const ehEntrada = i === 0 && entradaR > 0
    const idxMarco = ehEntrada ? -1 : (entradaR > 0 ? i - 1 : i)
    // Parte 1 = entrada + 1º marco; Parte 2 = demais marcos.
    const passo = ehEntrada || idxMarco === 0 ? 'parte1' : 'parte2'
    out.push({
      tipo: 'receita', categoria: ehEntrada ? 'entrada' : 'parcela',
      descricao: ehEntrada ? 'Entrada' : p.descricao, valor_c: paraCentavos(p.valor_r), passo_trilha: passo,
    })
  })

  // ── Despesas da obra: custos adicionais da política, impostos, comissão ──
  const ajustes = { comissao_ativa: prec.comissao_ativa !== false }
  if (prec.ajuste_pacote_pct != null) ajustes.pacote_pct = prec.ajuste_pacote_pct
  if (prec.desconto) ajustes.desconto = prec.desconto
  if (Array.isArray(prec.custos_extras) && prec.custos_extras.length) ajustes.custos_extras = prec.custos_extras
  if (prec.kit_margem) { ajustes.kit_margem = prec.kit_margem; ajustes.kit_retencao_pct = prec.kit_retencao_pct ?? 0 }
  const preco = precificarOpcao({
    valorKitR: prec.valor_kit_r ?? (kit ? paraReais(valorItem(kit)) : null),
    quantidadeModulos, tipoEstrutura, politica: politica ?? {}, ajustes,
  })
  // O distribuidor cobra a margem do cliente junto com o kit e repassa, já sem a parte dele.
  const repasse = preco.memoria?.kit_margem?.liquida_r ?? null
  if (repasse > 0) out.push({ tipo: 'receita', categoria: 'margem_kit', descricao: 'Margem do kit (repasse do distribuidor)', valor_c: paraCentavos(repasse), fornecedor: prec.fornecedor ?? null })
  for (const c of preco.memoria?.custos_adicionais ?? []) {
    if (c.valor_r == null || c.valor_r <= 0) continue
    out.push({ tipo: 'despesa', categoria: categoriaDoCusto(c.descricao), descricao: c.descricao, valor_c: paraCentavos(c.valor_r) })
  }
  if (quantidadeModulos == null) lacunas.push('Quantidade de módulos desconhecida: custos por módulo não previstos.')
  const res = prec.resultado ?? {}
  const impostos = res.impostos_r ?? preco.memoria?.impostos_r ?? null
  const comissao = res.comissao_r ?? preco.memoria?.comissao_r ?? null
  if (impostos > 0) out.push({ tipo: 'despesa', categoria: 'impostos', descricao: 'Impostos sobre o recebido', valor_c: paraCentavos(impostos) })
  if (comissao > 0) out.push({ tipo: 'despesa', categoria: 'comissao', descricao: 'Comissão de venda', valor_c: paraCentavos(comissao) })
  if (res.custo_base_r != null && preco.margem?.custo_base_r != null
    && Math.abs(res.custo_base_r - preco.margem.custo_base_r) > 0.01) {
    lacunas.push('A política comercial mudou desde o orçamento: confira os custos previstos.')
  }

  return {
    lancamentos: out.filter((l) => l.valor_c > 0).map(({ valor_c, ...l }) => ({
      situacao: 'previsto', origem: 'orcamento', fora_do_caixa: false, fornecedor: null, passo_trilha: null,
      ...l, valor_r: paraReais(valor_c),
    })),
    lacunas,
  }
}

/** Valida um lançamento MANUAL. Devolve `{ ok, erro, dados }` normalizados. */
export function validarLancamento(b, { agora = new Date() } = {}) {
  if (!b || typeof b !== 'object') return { ok: false, erro: 'Lançamento ausente.' }
  if (!TIPOS.includes(b.tipo)) return { ok: false, erro: 'Tipo deve ser receita ou despesa.' }
  if (!CATEGORIAS[b.tipo].some(([c]) => c === b.categoria)) return { ok: false, erro: `Categoria inválida para ${b.tipo}.` }
  const situacao = b.situacao ?? 'previsto'
  if (!SITUACOES.includes(situacao)) return { ok: false, erro: 'Situação deve ser previsto ou realizado.' }
  const v = typeof b.valor_r === 'number' ? b.valor_r : Number(b.valor_r)
  const c = paraCentavos(v)
  if (c === null || c <= 0) return { ok: false, erro: 'Valor deve ser maior que zero.' }
  if (c > paraCentavos(10_000_000)) return { ok: false, erro: 'Valor acima de R$ 10 milhões: confira.' }
  let data = null
  if (b.data) {
    data = new Date(b.data)
    if (Number.isNaN(data.getTime())) return { ok: false, erro: 'Data inválida.' }
  }
  if (situacao === 'realizado') {
    if (!data) data = new Date(agora)
    if (data.getTime() > agora.getTime() + DIA_MS) return { ok: false, erro: 'Lançamento realizado não pode ter data futura.' }
  }
  const descricao = texto(b.descricao, 200) ?? rotuloCategoria(b.categoria)
  // Ligação opcional com a trilha Financeiro (ex.: parcela relançada após estorno).
  const PASSOS = b.tipo === 'receita' ? ['parte1', 'parte2'] : ['equipamento']
  if (b.passo_trilha != null && !PASSOS.includes(b.passo_trilha)) return { ok: false, erro: 'Passo da trilha inválido.' }
  return {
    ok: true,
    dados: {
      tipo: b.tipo, categoria: b.categoria, descricao, valor_r: paraReais(c), situacao, data,
      fornecedor: texto(b.fornecedor, 120), comprovante: texto(b.comprovante, 300),
      observacao: texto(b.observacao, 500), fora_do_caixa: b.fora_do_caixa === true,
      origem: 'manual', passo_trilha: b.passo_trilha ?? null,
    },
  }
}

/** Valida a realização de um previsto: data (não futura), valor real opcional. */
export function validarRealizacao(lanc, b = {}, { agora = new Date() } = {}) {
  if (!lanc) return { ok: false, erro: 'Lançamento não encontrado.' }
  if (lanc.situacao !== 'previsto') return { ok: false, erro: 'Só um lançamento previsto pode ser realizado.' }
  if (lanc.estornado) return { ok: false, erro: 'Lançamento estornado.' }
  if (lanc.origem === 'estorno') return { ok: false, erro: 'Estorno não se realiza.' }
  const data = b.data ? new Date(b.data) : new Date(agora)
  if (Number.isNaN(data.getTime())) return { ok: false, erro: 'Data inválida.' }
  if (data.getTime() > agora.getTime() + DIA_MS) return { ok: false, erro: 'A data não pode ser futura.' }
  let valor = lanc.valor_r
  if (b.valor_r != null && b.valor_r !== '') {
    const c = paraCentavos(b.valor_r)
    if (c === null || c <= 0) return { ok: false, erro: 'Valor deve ser maior que zero.' }
    valor = paraReais(c)
  }
  return {
    ok: true,
    dados: {
      situacao: 'realizado', data, valor_r: valor,
      ...(valor !== lanc.valor_r ? { valor_previsto_r: lanc.valor_r } : {}),
      ...(texto(b.fornecedor, 120) ? { fornecedor: texto(b.fornecedor, 120) } : {}),
      ...(texto(b.comprovante, 300) ? { comprovante: texto(b.comprovante, 300) } : {}),
    },
  }
}

/** Lançamento inverso de um estorno. */
export function montarEstorno(lanc, { motivo, agora = new Date() } = {}) {
  const m = texto(motivo, 500)
  if (!lanc) return { ok: false, erro: 'Lançamento não encontrado.' }
  if (lanc.estornado) return { ok: false, erro: 'Lançamento já estornado.' }
  if (lanc.origem === 'estorno') return { ok: false, erro: 'Não se estorna um estorno.' }
  if (!m) return { ok: false, erro: 'Informe o motivo do estorno.' }
  return {
    ok: true,
    dados: {
      tipo: lanc.tipo, categoria: 'estorno', descricao: `Estorno: ${lanc.descricao}`,
      valor_r: -lanc.valor_r, situacao: lanc.situacao, data: lanc.situacao === 'realizado' ? agora : lanc.data ?? null,
      fora_do_caixa: !!lanc.fora_do_caixa, origem: 'estorno', estorno_de: lanc._id, observacao: m,
      passo_trilha: lanc.passo_trilha ?? null,
    },
  }
}

/** Ativos = não estornados e não estornos (o par se anula). */
const ativo = (l) => !l.estornado && l.origem !== 'estorno'

/** Receitas previstas ainda não recebidas do CLIENTE (alvo da quitação). A margem do kit quem paga é o distribuidor. */
export const receitasPendentes = (lancs) => lancs.filter((l) => ativo(l) && l.tipo === 'receita'
  && l.situacao === 'previsto' && !l.fora_do_caixa && l.categoria !== 'margem_kit')

/**
 * Quitação à vista: valida e devolve o plano — quais parcelas viram recebidas
 * e o valor do desconto. O total recebido passa a ser o acordado.
 */
export function planejarQuitacao(lancs, { valor_acordado_r, data = null, agora = new Date() } = {}) {
  const pend = receitasPendentes(lancs)
  if (!pend.length) return { ok: false, erro: 'Não há parcelas pendentes para quitar.' }
  const pendC = pend.reduce((s, l) => s + paraCentavos(l.valor_r), 0)
  const acordadoC = paraCentavos(valor_acordado_r)
  if (acordadoC === null || acordadoC <= 0) return { ok: false, erro: 'Informe o total acordado.' }
  if (acordadoC > pendC) return { ok: false, erro: `Acordado maior que o pendente (R$ ${paraReais(pendC).toFixed(2)}).` }
  const d = data ? new Date(data) : new Date(agora)
  if (Number.isNaN(d.getTime()) || d.getTime() > agora.getTime() + DIA_MS) return { ok: false, erro: 'Data inválida ou futura.' }
  return {
    ok: true,
    parcelas: pend.map((l) => l._id),
    pendente_r: paraReais(pendC),
    acordado_r: paraReais(acordadoC),
    desconto_r: paraReais(pendC - acordadoC),
    data: d,
  }
}

/** Totais do livro. `fora_do_caixa` em quadro separado, fora das somas. */
export function resumoDoCaixa(lancs = []) {
  const soma = (f) => paraReais(lancs.filter(f).reduce((s, l) => s + paraCentavos(l.valor_r), 0))
  const noCaixa = (l) => !l.fora_do_caixa
  const r = {
    receitas: {
      previsto: soma((l) => noCaixa(l) && l.tipo === 'receita'),
      realizado: soma((l) => noCaixa(l) && l.tipo === 'receita' && l.situacao === 'realizado'),
    },
    despesas: {
      previsto: soma((l) => noCaixa(l) && l.tipo === 'despesa'),
      realizado: soma((l) => noCaixa(l) && l.tipo === 'despesa' && l.situacao === 'realizado'),
    },
    distribuidor: {
      previsto: soma((l) => l.fora_do_caixa),
      realizado: soma((l) => l.fora_do_caixa && l.situacao === 'realizado'),
    },
  }
  r.saldo = {
    previsto: paraReais(paraCentavos(r.receitas.previsto) - paraCentavos(r.despesas.previsto)),
    realizado: paraReais(paraCentavos(r.receitas.realizado) - paraCentavos(r.despesas.realizado)),
  }
  r.a_receber = paraReais(paraCentavos(r.receitas.previsto) - paraCentavos(r.receitas.realizado))
  r.a_pagar = paraReais(paraCentavos(r.despesas.previsto) - paraCentavos(r.despesas.realizado))
  return r
}

/**
 * Passos da trilha Financeiro que o caixa conclui: um passo está feito quando
 * todos os lançamentos ativos ligados a ele estão realizados.
 * Devolve `{ equipamento: Date|null, parte1: ..., parte2: ... }` (null = pendente;
 * ausente = sem lançamento ligado, o caixa não opina).
 */
export function passosConcluidosPeloCaixa(lancs = []) {
  const out = {}
  for (const passo of ['equipamento', 'parte1', 'parte2']) {
    const lig = lancs.filter((l) => ativo(l) && l.passo_trilha === passo)
    if (!lig.length) continue
    const todos = lig.every((l) => l.situacao === 'realizado')
    out[passo] = todos ? new Date(Math.max(...lig.map((l) => new Date(l.data ?? 0).getTime()))) : null
  }
  return out
}
