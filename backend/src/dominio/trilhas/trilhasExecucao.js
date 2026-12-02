/**
 * trilhasExecucao.js — as três linhas do projeto DEPOIS do aceite (2026-12-01).
 *
 * Até o aceite a situação é uma linha só (Cadastro → Orçamento → Enviada →
 * Aceita), derivada de fatos que já existem. Aceita a proposta, o projeto abre
 * três trilhas em paralelo, cada uma com seus passos:
 *
 *   Financeiro            — dono: bloco `financeiro`
 *   Homologação           — dono: bloco `fv.homologacao` (concessionária; manual
 *                           até existir API oficial da Cosern/Enel)
 *   Engenharia e operação — dono: bloco `fv.engenharia`
 *
 * Cada passo é marcado por quem EDITA o bloco, com data e autor. Desmarcar
 * também é registrado: nada se apaga, o histórico guarda tudo.
 *
 * Módulo PURO: sem banco, sem Express.
 */

export const TRILHAS = Object.freeze([
  {
    chave: 'financeiro', rotulo: 'Financeiro', bloco: 'financeiro',
    passos: [
      { chave: 'equipamento', rotulo: 'Equipamento', ajuda: 'Kit pago ao distribuidor.' },
      { chave: 'parte1', rotulo: 'Parte 1', ajuda: 'Entrada (R$ 1.000) + 50% do saldo na entrega do equipamento, ou cartão.' },
      { chave: 'parte2', rotulo: 'Parte 2', ajuda: '50% do saldo na conclusão da obra.' },
    ],
  },
  {
    chave: 'homologacao', rotulo: 'Homologação', bloco: 'fv.homologacao',
    passos: [
      { chave: 'pedido', rotulo: 'Pedido preenchido', ajuda: 'Formulário de solicitação de acesso.' },
      { chave: 'documentacao', rotulo: 'Documentação', ajuda: 'ART, unifilar, memorial, documentos do cliente.' },
      { chave: 'enviado', rotulo: 'Enviado à concessionária', ajuda: 'Protocolado na Cosern/Enel; em análise.' },
      { chave: 'aprovado', rotulo: 'Aprovado, aguardando vistoria' },
      { chave: 'vistoria', rotulo: 'Aprovado em vistoria' },
    ],
  },
  {
    chave: 'engenharia', rotulo: 'Engenharia e operação', bloco: 'fv.engenharia',
    passos: [
      { chave: 'projeto_eletrico', rotulo: 'Projeto elétrico' },
      { chave: 'diagramas', rotulo: 'Unifilar e multifilar' },
      { chave: 'lista_material', rotulo: 'Lista de material' },
      { chave: 'compra_ca', rotulo: 'Compra do material CA' },
      { chave: 'instalacao', rotulo: 'Instalação' },
      { chave: 'comissionamento', rotulo: 'Comissionamento' },
    ],
  },
])

const POR_CHAVE = Object.fromEntries(TRILHAS.map((t) => [t.chave, t]))

export function trilhaPorChave(chave) {
  return POR_CHAVE[chave] ?? null
}

/** Bloco de permissão que EDITA a trilha (null se a trilha não existe). */
export function blocoDaTrilha(chave) {
  return POR_CHAVE[chave]?.bloco ?? null
}

const DIA_MS = 24 * 60 * 60 * 1000

/**
 * Valida uma marcação. Devolve `{ ok, erro, data }` — `data` normalizada.
 * A data é a do fato (pode ser retroativa, até 2 anos), nunca futura.
 */
export function validarMarcacao({ trilha, passo, feito, data = null, agora = new Date() }) {
  const t = POR_CHAVE[trilha]
  if (!t) return { ok: false, erro: `Trilha desconhecida: ${trilha}.` }
  if (!t.passos.some((p) => p.chave === passo)) return { ok: false, erro: `Passo desconhecido em ${t.rotulo}: ${passo}.` }
  if (typeof feito !== 'boolean') return { ok: false, erro: 'Informe `feito` (true ou false).' }
  if (!feito) return { ok: true, data: null }
  const d = data == null || data === '' ? new Date(agora) : new Date(data)
  if (Number.isNaN(d.getTime())) return { ok: false, erro: 'Data inválida.' }
  // Tolerância de 1 dia para fuso: "hoje" no Brasil pode ser "amanhã" em UTC.
  if (d.getTime() > agora.getTime() + DIA_MS) return { ok: false, erro: 'A data não pode ser futura.' }
  if (d.getTime() < agora.getTime() - 730 * DIA_MS) return { ok: false, erro: 'Data anterior a 2 anos: confira.' }
  return { ok: true, data: d }
}

/**
 * Aplica a marcação ao estado `{ [trilha]: { [passo]: { feito_em, por, por_nome } } }`.
 * Devolve `{ estado, evento }` — o evento vai para o histórico.
 */
export function aplicarMarcacao(estado, { trilha, passo, feito, data, por = null, porNome = null, observacao = null, agora = new Date() }) {
  const atual = estado && typeof estado === 'object' ? estado : {}
  const daTrilha = { ...(atual[trilha] ?? {}) }
  if (feito) {
    daTrilha[passo] = { feito_em: data, por, por_nome: porNome, marcado_em: agora, ...(observacao ? { observacao } : {}) }
  } else {
    delete daTrilha[passo]
  }
  return {
    estado: { ...atual, [trilha]: daTrilha },
    evento: { trilha, passo, feito, data: feito ? data : null, por, por_nome: porNome, em: agora, ...(observacao ? { observacao } : {}) },
  }
}

/** Resumo para a tela: cada trilha com seus passos e o estado de cada um. */
export function situacaoDasTrilhas(estado) {
  const e = estado && typeof estado === 'object' ? estado : {}
  return TRILHAS.map((t) => ({
    chave: t.chave, rotulo: t.rotulo, bloco: t.bloco,
    passos: t.passos.map((p) => ({ ...p, ...(e[t.chave]?.[p.chave] ? { feito: true, ...e[t.chave][p.chave] } : { feito: false }) })),
  }))
}
