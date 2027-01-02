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
const r2 = (v) => Math.round(v * 100) / 100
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
      ...(i.material?._id ? { material_id: String(i.material._id) } : {}),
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

/** Preço com mais de um mês não vale para decidir: a regra da casa refaz o orçamento. */
export const PRECO_VALE_DIAS = 30
const dataISO = (v, campo) => {
  if (v == null || v === '') return null
  const d = new Date(v)
  if (Number.isNaN(d.getTime()) || d.getTime() > Date.now() + 2 * 86400000) throw new ErroCotacao(400, 'DATA_INVALIDA', `${campo} inválida.`)
  return d
}

/** Orçamento lido e conferido pela pessoa → resposta gravada (substitui a anterior inteira). */
export function aplicarOrcamento(itens, corpo = {}, por = null) {
  const base = aplicarResposta(itens, corpo)
  const extra = new Map((Array.isArray(corpo.precos) ? corpo.precos : []).filter(Boolean).map((p) => [p.id, p]))
  for (const p of base.precos) {
    const x = extra.get(p.id)
    if (p.valor_unitario === 0) throw new ErroCotacao(400, 'PRECO_ZERO', `Preço zero em "${itens.find((i) => i.id === p.id).descricao}". Se a loja não cotou, deixe em branco.`)
    p.alternativa = x.alternativa === true && p.valor_unitario !== null
    p.descricao_loja = texto(x.descricao_loja, 300)
    p.quantidade_cotada = num(x.quantidade_cotada, 'Quantidade cotada')
  }
  if (!base.precos.some((p) => p.valor_unitario !== null)) throw new ErroCotacao(400, 'SEM_PRECO', 'Nenhum item ficou com preço.')
  const o = corpo.orcamento ?? {}
  return { ...base, orcamento: { numero: texto(o.numero, 40), emitido_em: dataISO(o.emitido_em, 'Data do orçamento'), total: num(o.total, 'Total'), desconto: num(o.desconto, 'Desconto'), por } }
}

/** Mensagem para a loja completar o que faltou. */
export function textoFaltantes({ fornecedor, numero = null, itens }) {
  return `Olá, ${fornecedor}! No orçamento${numero ? ` ${numero}` : ''} ficaram faltando ${itens.length === 1 ? 'este item' : 'estes itens'}:\n`
    + itens.map((i) => `- ${i.descricao}${i.quantidade != null ? `: ${String(i.quantidade).replace('.', ',')} ${i.unidade ?? ''}`.trimEnd() : ''}`).join('\n')
    + '\nVocês têm? Pode me passar o preço?'
}

/**
 * Quadro comparativo. `cotacoes`: [{ _id, fornecedor:{nome}, itens, resposta, escolhidos }]
 * (mesma revisão). Por item: preços do menor para o maior e a loja que vale
 * (a escolhida pela pessoa ou a mais barata). Por fornecedor: total só do que
 * cotou, O QUE FALTOU e o total completado com o preço das outras lojas — para
 * orçamento incompleto nunca parecer o mais barato. Produto diferente do pedido
 * não concorre até a pessoa escolher.
 */
export function quadroComparativo(cotacoes = [], { agora = new Date() } = {}) {
  const base = cotacoes.find((c) => c.itens?.length)?.itens ?? []
  const precosDe = new Map(cotacoes.map((c) => [String(c._id), new Map((c.resposta?.precos ?? []).map((p) => [p.id, p]))]))
  const velho = (c) => {
    const d = c.resposta?.orcamento?.emitido_em ?? c.resposta?.respondido_em
    return !!d && agora - new Date(d) > PRECO_VALE_DIAS * 86400000
  }
  const linhas = base.map((it) => {
    const valores = cotacoes.map((c) => {
      const p = precosDe.get(String(c._id)).get(it.id)
      const respondeu = !!c.resposta?.respondido_em
      const valor = p?.disponivel === false ? null : (p?.valor_unitario ?? null)
      return {
        cotacao_id: String(c._id), fornecedor: c.fornecedor?.nome ?? '—', valor_unitario: valor,
        disponivel: p ? p.disponivel !== false : null, observacao: p?.observacao ?? null,
        motivo: valor !== null ? null : !respondeu ? 'aguardando' : p?.disponivel === false ? 'nao_tem' : 'nao_cotou',
        alternativa: p?.alternativa === true, descricao_loja: p?.descricao_loja ?? null, antigo: valor !== null && velho(c),
        escolhida: valor !== null && (c.escolhidos ?? []).includes(it.id),
      }
    })
    const concorre = valores.filter((v) => v.valor_unitario !== null && (!v.alternativa || v.escolhida))
    const maisBarata = concorre.length ? concorre.reduce((a, b) => (b.valor_unitario < a.valor_unitario ? b : a)) : null
    const vale = valores.find((v) => v.escolhida) ?? maisBarata
    return { ...it, valores, menor: maisBarata?.valor_unitario ?? null, vale: vale?.cotacao_id ?? null, valor: vale?.valor_unitario ?? null }
  })
  const vezes = (v, it) => (it.quantidade === null || it.quantidade === undefined ? 0 : v * it.quantidade)
  const colunas = cotacoes.map((c, k) => {
    const respondeu = !!c.resposta?.respondido_em
    const frete = c.resposta?.frete ?? null
    let total = 0; let completa = 0
    const faltantes = []; const ninguem = []
    for (const l of linhas) {
      const v = l.valores[k]
      if (v.valor_unitario !== null && (!v.alternativa || v.escolhida)) { total += vezes(v.valor_unitario, l); continue }
      faltantes.push({ id: l.id, descricao: l.descricao, unidade: l.unidade, quantidade: l.quantidade, diferente: v.valor_unitario !== null })
      if (l.menor === null) ninguem.push(l.id); else completa += vezes(l.menor, l)
    }
    const totalC = total + (frete ?? 0)
    return {
      cotacao_id: String(c._id), fornecedor: c.fornecedor?.nome ?? '—', respondeu,
      respondido_em: c.resposta?.respondido_em ?? null, antigo: respondeu && velho(c),
      orcamento: c.resposta?.orcamento?.por || c.resposta?.orcamento?.numero ? c.resposta.orcamento : null,
      subtotal: respondeu ? r2(total) : null, frete, total: respondeu ? r2(totalC) : null,
      faltando: respondeu ? faltantes.length : null, faltantes: respondeu ? faltantes : [],
      total_completado: respondeu && faltantes.length && !ninguem.length ? r2(totalC + completa) : null,
      cobranca: respondeu && faltantes.length ? (() => {
        const t = textoFaltantes({ fornecedor: c.fornecedor?.nome ?? '', numero: c.resposta?.orcamento?.numero, itens: faltantes })
        return { texto: t, whatsapp: c.fornecedor?.whatsapp ? linkWhatsApp(c.fornecedor.whatsapp, t) : null }
      })() : null,
      prazo_dias: c.resposta?.prazo_dias ?? null, validade_dias: c.resposta?.validade_dias ?? null, observacao: c.resposta?.observacao ?? null,
    }
  })
  // Melhor total só entre quem cotou TODOS os itens (comparar total incompleto engana).
  const completos = colunas.filter((c) => c.respondeu && c.faltando === 0)
  const melhor = completos.length ? completos.reduce((a, b) => (b.total < a.total ? b : a)) : null
  // Compra dividida: cada item na loja que vale, mais o frete de cada loja usada.
  const usadas = new Set(linhas.map((l) => l.vale).filter(Boolean))
  const fretes = colunas.filter((c) => usadas.has(c.cotacao_id)).reduce((s, c) => s + (c.frete ?? 0), 0)
  const semPreco = linhas.filter((l) => l.valor === null)
  const totalDividido = r2(linhas.reduce((s, l) => s + (l.valor === null ? 0 : vezes(l.valor, l)), 0) + fretes)
  return {
    linhas,
    fornecedores: colunas.map((c) => ({ ...c, melhor: c.cotacao_id === melhor?.cotacao_id })),
    compra: {
      total: totalDividido, lojas: usadas.size, sem_preco: semPreco.map((l) => l.descricao),
      sem_quantidade: linhas.filter((l) => l.quantidade === null || l.quantidade === undefined).map((l) => l.descricao),
      economia: melhor && !semPreco.length && melhor.total > totalDividido ? r2(melhor.total - totalDividido) : null,
    },
  }
}
