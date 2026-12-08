/**
 * Cotação de material com fornecedores — domínio PURO (2026-12-08).
 *
 * A lista congelada do Executivo vira o pedido: itens que vêm no kit FV ficam
 * fora (não se compra). O fornecedor responde preço unitário por item (ou
 * "não tenho"), prazo, frete e validade. O quadro compara os fornecedores
 * item a item e no total; item sem preço NÃO entra como zero — o total diz
 * quantos itens ficaram sem cotação.
 */
import { numeroCampo } from '../obra/listaObra.js'

export class ErroCotacao extends Error {
  constructor(status, codigo, mensagem) { super(mensagem); this.status = status; this.codigo = codigo }
}

const MAX_VALOR = 1e7
const texto = (v, max = 300) => { const t = String(v ?? '').trim(); return t ? t.slice(0, max) : null }
const num = (v, campo, max = MAX_VALOR) => {
  try { return numeroCampo(v, campo, max) } catch (e) { throw new ErroCotacao(400, 'NUMERO_INVALIDO', e.message) }
}

/** Lista congelada (CongelamentoTecnico.lista_material) → itens do pedido. */
export function itensParaCotar(lista) {
  return (lista?.itens ?? [])
    .filter((i) => i && i.kit !== true)
    .map((i, k) => ({
      id: `i${k + 1}`,
      grupo: i.grupo ?? null,
      descricao: String(i.material?.descricao ?? i.descricao ?? '').trim(),
      unidade: i.unidade ?? null,
      quantidade: Number.isFinite(Number(i.quantidade)) && i.quantidade !== null ? Number(i.quantidade) : null,
      nota: i.nota ?? null,
    }))
    .filter((i) => i.descricao)
}

/** WhatsApp: só dígitos; número nacional (10–11 dígitos) ganha o DDI 55. */
export function numeroWhatsApp(v) {
  const d = String(v ?? '').replace(/\D/g, '')
  if (!d) return null
  if (d.length === 10 || d.length === 11) return `55${d}`
  if (d.length >= 12 && d.length <= 15) return d
  throw new ErroCotacao(400, 'WHATSAPP_INVALIDO', `WhatsApp inválido: "${v}". Use DDD + número.`)
}

export function linkWhatsApp(numero, mensagem) {
  const n = numero ? String(numero).replace(/\D/g, '') : ''
  return `https://wa.me/${n}?text=${encodeURIComponent(mensagem)}`
}

export function textoPedido({ fornecedor, empresa = 'Forte Solar', link, expiraEm, qtdItens }) {
  const ate = new Date(expiraEm).toLocaleDateString('pt-BR')
  const ola = fornecedor?.contato?.split(' ')[0] || fornecedor?.nome || ''
  return `Olá, ${ola}! A ${empresa} pede cotação de ${qtdItens} ite${qtdItens === 1 ? 'm' : 'ns'} de material elétrico. `
    + `Preencha os preços neste link: ${link} (válido até ${ate}). Obrigado!`
}

/** Dados do fornecedor vindos da tela → formato gravado. */
export function fornecedorValido(d = {}) {
  const nome = texto(d.nome, 120)
  if (!nome) throw new ErroCotacao(400, 'SEM_NOME', 'Informe o nome do fornecedor.')
  const email = texto(d.email, 160)?.toLowerCase() ?? null
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ErroCotacao(400, 'EMAIL_INVALIDO', `E-mail inválido: "${email}".`)
  const whatsapp = numeroWhatsApp(d.whatsapp)
  if (!email && !whatsapp) throw new ErroCotacao(400, 'SEM_CONTATO', 'Informe o WhatsApp ou o e-mail do fornecedor.')
  return { nome, contato: texto(d.contato, 120), whatsapp, email }
}

/**
 * Resposta do fornecedor (texto do celular) → resposta gravada.
 * Item desconhecido é ignorado; preço vazio = não cotado (null), nunca zero.
 */
export function aplicarResposta(itens, corpo = {}) {
  const ids = new Set(itens.map((i) => i.id))
  const precos = []
  for (const p of Array.isArray(corpo.precos) ? corpo.precos.slice(0, 500) : []) {
    if (!p || !ids.has(p.id)) continue
    const disponivel = p.disponivel !== false
    precos.push({
      id: p.id,
      valor_unitario: disponivel ? num(p.valor_unitario, `Preço de "${itens.find((i) => i.id === p.id).descricao}"`) : null,
      disponivel,
      observacao: texto(p.observacao, 200),
    })
  }
  return {
    precos,
    prazo_dias: num(corpo.prazo_dias, 'Prazo', 365),
    frete: num(corpo.frete, 'Frete'),
    validade_dias: num(corpo.validade_dias, 'Validade', 365),
    observacao: texto(corpo.observacao, 1000),
    respondido_em: new Date(),
  }
}

/**
 * Quadro comparativo. `cotacoes`: [{ _id, fornecedor:{nome}, itens, resposta }]
 * (mesma revisão). Devolve linhas por item com o preço de cada fornecedor e o
 * menor; e por fornecedor: total (só itens cotados), faltando, prazo, frete.
 */
export function quadroComparativo(cotacoes = []) {
  const base = cotacoes.find((c) => c.itens?.length)?.itens ?? []
  const colunas = cotacoes.map((c) => {
    const porId = new Map((c.resposta?.precos ?? []).map((p) => [p.id, p]))
    let total = 0
    let faltando = 0
    for (const it of base) {
      const p = porId.get(it.id)
      const v = p?.disponivel !== false ? p?.valor_unitario : null
      if (v === null || v === undefined || it.quantidade === null) { faltando++; continue }
      total += v * it.quantidade
    }
    const respondeu = !!c.resposta?.respondido_em
    const frete = c.resposta?.frete ?? null
    return {
      cotacao_id: String(c._id), fornecedor: c.fornecedor?.nome ?? '—', respondeu,
      respondido_em: c.resposta?.respondido_em ?? null,
      precos: porId,
      subtotal: respondeu ? Math.round(total * 100) / 100 : null,
      frete, total: respondeu ? Math.round((total + (frete ?? 0)) * 100) / 100 : null,
      faltando: respondeu ? faltando : null,
      prazo_dias: c.resposta?.prazo_dias ?? null,
      validade_dias: c.resposta?.validade_dias ?? null,
      observacao: c.resposta?.observacao ?? null,
    }
  })
  const linhas = base.map((it) => {
    const valores = colunas.map((col) => {
      const p = col.precos.get(it.id)
      return { cotacao_id: col.cotacao_id, valor_unitario: p?.disponivel === false ? null : (p?.valor_unitario ?? null),
        disponivel: p ? p.disponivel !== false : null, observacao: p?.observacao ?? null }
    })
    const cotados = valores.map((v) => v.valor_unitario).filter((v) => v !== null)
    return { ...it, valores, menor: cotados.length ? Math.min(...cotados) : null }
  })
  // Melhor total só entre quem cotou TODOS os itens (comparar total incompleto engana).
  const completos = colunas.filter((c) => c.respondeu && c.faltando === 0)
  const melhor = completos.length ? completos.reduce((a, b) => (b.total < a.total ? b : a)).cotacao_id : null
  return {
    linhas,
    fornecedores: colunas.map(({ precos, ...c }) => ({ ...c, melhor: c.cotacao_id === melhor })),
  }
}
