/**
 * resumoLote.js — o que o upload rápido fez com cada modelo, em frases.
 * Antes só aparecia "Inversor cadastrado ⚠ verifique os dados".
 */
const v = (x) => (Array.isArray(x) ? x.join('/') : String(x))

/** @returns {string[]} avisos para o operador (vazio = nada a revisar) */
export function avisosDoLote(loteJson) {
  const d = loteJson?.detalhe ?? {}
  const out = []
  for (const a of d.atualizados ?? []) {
    if (a.divergencias?.length) {
      const lista = a.divergencias.slice(0, 4).map((x) => `${x.campo}: cadastro ${v(x.cadastro)} × PDF ${v(x.pdf)}`).join('; ')
      out.push(`${a.modelo}: já estava cadastrado — ${a.divergencias.length} valor(es) diferente(s) NÃO aplicado(s) (${lista}${a.divergencias.length > 4 ? '…' : ''}). Para decidir: Editar → Buscar na ficha do fabricante.`)
    }
  }
  for (const c of d.criados ?? []) {
    if (c.fabricante_deduzido) out.push(`${c.modelo}: o PDF não diz o fabricante; usado "${c.fabricante}" (${c.fabricante_deduzido === 'catalogo' ? 'do cadastro do mesmo modelo' : 'pelo nome do modelo'}). Confira.`)
  }
  for (const f of d.falhas ?? []) out.push(`${f.modelo ?? 'Modelo sem nome'}: não gravado — ${f.erro}`)
  return out
}
