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
 * Formulário inicial. Com política gravada, ela manda. Sem política, sugere as
 * três linhas que o operador citou (mão de obra, material, impostos) a partir
 * dos parâmetros ANTIGOS do navegador — marcados como sugestão até salvar.
 */
export function formularioInicial(politica, legado = null) {
  const p = politica && typeof politica === 'object' ? politica : {}
  const temGravada = Object.keys(p).length > 0
  if (temGravada) {
    return {
      sugestao: false,
      inflacao: txt(p.inflacao_energia_aa_pct),
      pacotePct: txt(p.pacote_pct),
      extra: Object.fromEntries(Object.entries(p.extra_estrutura_r_por_modulo ?? {}).map(([k, v]) => [k, txt(v)])),
      pagador: p.pagador_extra_estrutura ?? '',
      custos: (p.custos_adicionais ?? []).map((c) => ({ descricao: c.descricao, base: c.base, valor: txt(c.valor) })),
    }
  }
  const l = legado ?? {}
  return {
    sugestao: true,
    inflacao: txt(l.inflacaoEnergiaPct),
    pacotePct: '',
    extra: {},
    pagador: '',
    custos: [
      { descricao: 'Mão de obra (instalação)', base: 'por_modulo', valor: txt(l.precoMaoDeObra) },
      { descricao: 'Material elétrico (cabos, proteções)', base: 'fixo', valor: txt(l.precoCabosProtecao) },
      { descricao: 'Impostos', base: 'pct', valor: txt(l.impostosPct) },
    ],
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
  const politica = {
    inflacao_energia_aa_pct: inflacao,
    pacote_pct: pacote,
    extra_estrutura_r_por_modulo: extra,
    pagador_extra_estrutura: f.pagador || null,
    custos_adicionais: custos,
  }
  return { politica, erros }
}
