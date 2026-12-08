/**
 * Lista de material DA OBRA — 2026-12-08. Domínio puro (sem I/O).
 *
 * Nasce da lista congelada no Projeto Executivo e o instalador ajusta pelo
 * link durante a obra: muda a quantidade real (o previsto fica registrado),
 * acrescenta o que não estava previsto (descrição, unidade, quantidade,
 * valor). Só texto — leve no celular. Ao terminar, ele FECHA: a lista congela
 * (hash) e entra no As-Built. A engenharia pode reabrir.
 */
import crypto from 'node:crypto'

export const MAX_ITENS = 300
const MAX_QTD = 100000
const MAX_VALOR = 1e7

export class ErroListaObra extends Error {
  constructor(status, codigo, mensagem) { super(mensagem); this.status = status; this.codigo = codigo }
}

const texto = (v, max) => { const t = String(v ?? '').trim().replace(/\s+/g, ' '); return t ? t.slice(0, max) : null }

/** Número do celular: "30", "2,5", "" → null. Negativo ou absurdo = erro. */
export function numeroCampo(v, campo, max) {
  if (v === null || v === undefined || String(v).trim() === '') return null
  const t = String(v).trim()
  // "1.234,5" (pt-BR) ou "2.5"/"2,5": com vírgula, ponto é milhar; sem vírgula, ponto é decimal.
  const n = typeof v === 'number' ? v : Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t)
  if (!Number.isFinite(n) || n < 0 || n > max) throw new ErroListaObra(400, 'NUMERO_INVALIDO', `${campo} inválido: "${v}".`)
  return Math.round(n * 1000) / 1000
}

/** Itens do Executivo (formato do link) → lista da obra, real = previsto. */
export function listaObraInicial(listaCampo, revisao = null) {
  const itens = (listaCampo?.itens ?? []).slice(0, MAX_ITENS).map((i, k) => ({
    id: `p${k + 1}`,
    origem: 'projeto',
    grupo: i.grupo ?? 'Outros',
    descricao: i.descricao,
    unidade: i.unidade ?? 'un',
    qtd_projeto: i.quantidade ?? null,
    qtd_real: i.quantidade ?? null,
    valor_unitario: null,
    nota: i.nota ?? null,
    kit: i.kit === true,
  }))
  return { revisao, itens, fechada: null, atualizado_em: null, atualizado_por: null, historico: [] }
}

/**
 * Aplica a edição do instalador. Item do projeto: só quantidade real e valor
 * (descrição é do projeto). Item novo: descrição obrigatória. Item do projeto
 * não some — quem não usou põe 0.
 * @returns {{ itens, mudancas: string[] }}
 */
export function aplicarEdicao(atual, edicao = []) {
  if (atual?.fechada) throw new ErroListaObra(409, 'LISTA_FECHADA', 'A lista já foi fechada. Peça à engenharia para reabrir.')
  if (!Array.isArray(edicao)) throw new ErroListaObra(400, 'EDICAO_INVALIDA', 'Lista inválida.')
  if (edicao.length > MAX_ITENS) throw new ErroListaObra(400, 'LISTA_GRANDE', `No máximo ${MAX_ITENS} itens.`)
  const porId = new Map((atual?.itens ?? []).map((i) => [i.id, i]))
  const mudancas = []
  const saida = []
  const vistos = new Set()
  let novos = (atual?.itens ?? []).filter((i) => i.origem === 'adicionado').length

  for (const e of edicao) {
    const velho = e?.id ? porId.get(String(e.id)) : null
    const qtd = numeroCampo(e?.qtd_real, 'Quantidade', MAX_QTD)
    const valor = numeroCampo(e?.valor_unitario, 'Valor', MAX_VALOR)
    if (velho) {
      if (vistos.has(velho.id)) continue
      vistos.add(velho.id)
      if (velho.origem === 'adicionado' && e?.removido === true) { mudancas.push(`removeu ${velho.descricao}`); continue }
      const descricao = velho.origem === 'projeto' ? velho.descricao : (texto(e?.descricao, 120) ?? velho.descricao)
      const unidade = velho.origem === 'projeto' ? velho.unidade : (texto(e?.unidade, 10) ?? velho.unidade)
      if ((velho.qtd_real ?? null) !== qtd) mudancas.push(`${descricao}: ${velho.qtd_real ?? '—'} → ${qtd ?? '—'} ${unidade}`)
      if ((velho.valor_unitario ?? null) !== valor) mudancas.push(`${descricao}: valor ${velho.valor_unitario ?? '—'} → ${valor ?? '—'}`)
      saida.push({ ...velho, descricao, unidade, qtd_real: qtd, valor_unitario: valor })
      continue
    }
    if (e?.removido === true) continue
    const descricao = texto(e?.descricao, 120)
    if (!descricao) throw new ErroListaObra(400, 'SEM_DESCRICAO', 'Item novo sem descrição.')
    if (qtd === null) throw new ErroListaObra(400, 'SEM_QUANTIDADE', `Informe a quantidade de "${descricao}".`)
    novos += 1
    const item = { id: `a${novos}-${Date.now().toString(36)}`, origem: 'adicionado', grupo: texto(e?.grupo, 30) ?? 'Adicionado na obra',
      descricao, unidade: texto(e?.unidade, 10) ?? 'un', qtd_projeto: null, qtd_real: qtd, valor_unitario: valor, nota: null }
    mudancas.push(`acrescentou ${descricao}: ${qtd} ${item.unidade}`)
    saida.push(item)
  }
  // Item que não veio na edição continua como estava: só sai o acrescentado com `removido: true`.
  for (const i of atual?.itens ?? []) if (!vistos.has(i.id)) saida.push(i)
  const ordem = (i) => (i.origem === 'projeto' ? Number(i.id.slice(1)) : 1e6)
  saida.sort((a, b) => ordem(a) - ordem(b))
  return { itens: saida, mudancas }
}

export function hashLista(itens = []) {
  const base = itens.map((i) => [i.id, i.descricao, i.unidade, i.qtd_projeto, i.qtd_real, i.valor_unitario])
  return crypto.createHash('sha256').update(JSON.stringify(base)).digest('hex')
}

/** Fecha (congela). Item com quantidade em branco precisa ser resolvido antes. */
export function fecharLista(atual, { por, agora = new Date() } = {}) {
  if (!atual) throw new ErroListaObra(409, 'SEM_LISTA', 'Não há lista para fechar.')
  if (atual.fechada) throw new ErroListaObra(409, 'LISTA_FECHADA', 'A lista já está fechada.')
  const sem = atual.itens.filter((i) => i.qtd_real === null || i.qtd_real === undefined)
  if (sem.length) {
    throw new ErroListaObra(409, 'QUANTIDADE_EM_BRANCO',
      `Informe a quantidade usada de: ${sem.slice(0, 5).map((i) => i.descricao).join('; ')}${sem.length > 5 ? '…' : ''} (0 se não usou).`)
  }
  return { ...atual, fechada: { em: agora, por: por ?? null, hash: hashLista(atual.itens) } }
}

/** Resumo previsto × real para a engenharia. */
export function resumoLista(lista) {
  if (!lista) return null
  const itens = lista.itens ?? []
  return {
    itens: itens.length,
    adicionados: itens.filter((i) => i.origem === 'adicionado').length,
    alterados: itens.filter((i) => i.origem === 'projeto' && (i.qtd_real ?? null) !== (i.qtd_projeto ?? null)).length,
    total_valor: itens.reduce((s, i) => s + (i.valor_unitario != null && i.qtd_real != null ? i.valor_unitario * i.qtd_real : 0), 0),
  }
}
