/**
 * leituraFicha.js — 2026-12-12
 *
 * Resposta do LEITOR ÚNICO (/api/datasheet/extrair-multi e /buscar-na-web) →
 * cadastros prontos para salvar. Nunca devolve cadastro "Desconhecido/Módulo":
 * leitura sem fabricante e modelo é erro, com o motivo dito pelo servidor.
 */

const vazio = (v) => v === null || v === undefined || v === ''

/** Mensagem honesta quando a leitura não rendeu cadastro. */
export function motivoDaFalha(json, status) {
  if (json?.mensagem && json?.estado && json.estado !== 'ok') return json.mensagem
  if (json?.erro) return json.erro
  if (status && status >= 400) return `O servidor respondeu ${status}.`
  return 'Nenhum modelo identificado nesta ficha.'
}

/**
 * @param {object} json  resposta do leitor ({ ok, itens, estado, mensagem, aviso, fonte? })
 * @param {string} tipo  'modulo' | 'inversor' | ...
 * @returns {{ cadastros: Array<object>, erro: string|null, aviso: string|null }}
 */
export function cadastrosDaLeitura(json, tipo = 'modulo') {
  const itens = (Array.isArray(json?.itens) ? json.itens : []).filter((i) => i && !vazio(i.fabricante) && !vazio(i.modelo))
  if (!itens.length) return { cadastros: [], erro: motivoDaFalha(json), aviso: null }
  const cadastros = itens.map((i) => {
    const especificacoes = Object.fromEntries(Object.entries(i.especificacoes ?? {}).filter(([, v]) => !vazio(v)))
    const gp = Number(especificacoes.garantia_produto_anos)
    const gd = Number(especificacoes.garantia_performance_anos)
    return {
      tipo,
      fabricante: String(i.fabricante).trim(),
      modelo: String(i.modelo).trim(),
      especificacoes,
      preco_sugerido: 0,
      ...(Number.isFinite(gp) && gp > 0 ? { garantia_produto: { value: gp, unit: 'anos' } } : {}),
      ...(Number.isFinite(gd) && gd > 0 ? { garantia_performance: { value: gd, unit: 'anos' } } : {}),
      ...(json?.fonte?.url ? { datasheet_url: json.fonte.url } : {}),
    }
  })
  return { cadastros, erro: null, aviso: json?.aviso ?? null }
}
