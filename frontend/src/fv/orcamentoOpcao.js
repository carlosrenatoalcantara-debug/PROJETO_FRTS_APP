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
  for (const [papel, lista] of [['modulo', comp?.paineis], ['inversor', comp?.inversores]]) {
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

/** Linhas do motor → itens do Orçamento. Só quando o preço fechou (sem nulos). */
export function itensDoPreco(preco, { fornecedor = '' } = {}) {
  if (!preco || preco.total_r === null) return null
  return preco.linhas.map((l) => {
    if (l.categoria === 'kit') {
      const f = fornecedor.trim()
      return { descricao: f ? `${PREFIXO_KIT} — ${f}` : PREFIXO_KIT, tipo: 'material', quantidade: 1, valor_unitario_r: l.valor_r }
    }
    if (l.categoria === 'estrutura_extra') {
      return { descricao: l.descricao, tipo: 'material', quantidade: 1, valor_unitario_r: l.valor_r }
    }
    return { descricao: DESCRICAO_PACOTE, tipo: 'servico', quantidade: 1, valor_unitario_r: l.valor_r }
  })
}

/** Reabertura: valor do kit e fornecedor lidos do orçamento gravado. */
export function kitDoOrcamento(orcamento) {
  const item = (orcamento?.itens ?? []).find((i) => String(i?.descricao ?? '').startsWith(PREFIXO_KIT))
  if (!item) return { valorKitR: null, fornecedor: '' }
  const [, fornecedor = ''] = String(item.descricao).split(' — ')
  const valor = num(item.valor_unitario_r)
  const q = num(item.quantidade) ?? 1
  return { valorKitR: valor === null ? null : valor * q, fornecedor }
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
export function planoDeGravacao({ vigente, cotacoes, tecnologia, composicao, itens }) {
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
    passos.push({ tipo: 'atualizar_orcamento', id: vigente._id, itens })
    return passos
  }
  if (vigente && ['RASCUNHO', 'EMITIDO'].includes(vigente.estado)) {
    passos.push({ tipo: 'cancelar_orcamento', id: vigente._id, motivo: 'Substituído: equipamentos, necessidade ou preço mudaram' })
  }
  passos.push({ tipo: 'criar_orcamento', itens, cotacaoRef: cotacaoServe ? necessidade._id : null })
  return passos
}
