/**
 * revisaoLimites.js — o mesmo nome comercial pode ter limites diferentes por
 * revisão/data de fabricação (2026-12-19). Cada revisão é um cadastro próprio.
 *
 *   limites_dependem_revisao  'sim' quando o fabricante declara limites por revisão
 *   revisao_fabricacao        a que revisão/data os limites DESTE cadastro se aplicam
 *
 * Dependem e não está dito qual → os limites de corrente não são usados: o
 * motor declara "não avaliado" em vez de escolher uma revisão.
 */
const _txt = (v) => (v === null || v === undefined ? '' : String(v).trim())
const _sim = (v) => v === true || /^(sim|s|true|1)$/i.test(_txt(v))

/** @returns {{ revisao: string|null, depende: boolean, pendente: boolean, motivo: string|null }} */
export function situacaoRevisao(especificacoes) {
  const revisao = _txt(especificacoes?.revisao_fabricacao) || null
  const depende = _sim(especificacoes?.limites_dependem_revisao)
  const pendente = depende && revisao === null
  return { revisao, depende, pendente, motivo: pendente
    ? 'O fabricante declara limites diferentes por revisão deste modelo e o cadastro não diz a qual se aplica. '
      + 'Falta: revisão ou data de fabricação.' : null }
}

const _pos = (v) => (v === null || v === undefined || v === '' || !(Number(v) > 0) ? null : Number(v))

/**
 * Limites que só entram na conta quando o fabricante os declara, nos nomes do
 * motor de compatibilidade. `c` = `lerInversor(...)`. Fonte única dos dois
 * chamadores (tela de MPPT e busca de compatíveis).
 */
export function limitesComplementares(c) {
  const rev = situacaoRevisao(c)
  const kwp = _pos(c?.potencia_max_entrada_cc)
  const kw = _pos(c?.potencia_kw)
  return {
    strings_max_mppt: _pos(c?.strings_max_mppt),
    corrente_max_por_entrada: _pos(c?.corrente_max_por_entrada),
    corrente_isc_max_entrada: _pos(c?.corrente_isc_max_entrada),
    // Mais de 10× a potência CA é valor em W gravado no campo de kWp: não avalia.
    potencia_max_entrada_kwp: kwp !== null && (kw === null || kwp <= kw * 10) ? kwp : null,
    revisao_pendente: rev.pendente,
    revisao_motivo: rev.motivo,
  }
}

/** Dois cadastros do mesmo modelo que são revisões distintas — não podem ser unificados. */
export function revisoesDistintas(espA, espB) {
  const a = situacaoRevisao(espA); const b = situacaoRevisao(espB)
  if (a.revisao && b.revisao) return a.revisao.toLowerCase() !== b.revisao.toLowerCase()
  return (a.depende || b.depende) && a.revisao !== b.revisao
}
