/**
 * casarMateriaisEV.js — 2026-12-08.
 *
 * O BOM do EV procura o material no Catálogo Mestre pelo MESMO casamento do
 * FV (POST /api/materiais/casar): identidade (cabo: bitola, nº de condutores,
 * isolação, condutor) ou descrição/apelido iguais. Nunca por pedaço de texto.
 *
 * Antes (substring no navegador) o casamento errava material e preço — dados
 * de produção, 08/12: cabo 6 mm² casava com o de 16 mm² ("6mm²" está dentro de
 * "16mm²"), disjuntor 40 A com o de 20 A, disjuntor 4P com o de 2P.
 *
 * Linha sem casamento fica "não cadastrada": o operador escolhe o material e a
 * descrição vira apelido dele (o próximo orçamento acerta sozinho).
 */

/** Categoria do BOM → categoria do catálogo (a 1ª é a usada no casamento). */
export const CAT_BOM_PARA_CATALOGO = Object.freeze({
  Cabos: 'cabos',
  Proteções: 'protecao_eletrica',
  Equipamentos: 'quadros_barramentos',
  Infraestrutura: 'conexoes_infraestrutura',
  Conexões: 'conexoes_infraestrutura',
  Diversos: 'fixacao',
})

/**
 * Identidade do cabo pela descrição do BOM: "Cabo Fase L1 (6mm² Cu 0,6/1kV — Preto)".
 * Os nomes dos atributos são os do template `cabos` do catálogo.
 * @returns {Array<{chave, valor}>} vazio se a descrição não traz bitola e isolação
 */
export function identidadeCabo(descricao = '') {
  const s = String(descricao)
  const bitola = s.match(/(\d+(?:[.,]\d+)?)\s*mm²/i)
  const isol = s.match(/(0[.,]6\s*\/\s*1\s*kV|450\s*\/\s*750)/i)
  if (!bitola || !isol) return []
  const condutor = /\bAl\b|alum[ií]nio/i.test(s) ? 'alumínio' : 'cobre'
  return [
    { chave: 'bitola_mm2', valor: bitola[1].replace(',', '.') },
    { chave: 'n_condutores', valor: '1' },
    { chave: 'tensao_isolamento_v', valor: isol[1].replace(/\s+/g, '').replace('.', ',').replace(/kv$/i, 'kV') },
    { chave: 'material_condutor', valor: condutor },
  ]
}

/** Itens no formato do /api/materiais/casar. */
export function itensParaCasar(materiais = []) {
  return materiais.map((m) => {
    const categoria = CAT_BOM_PARA_CATALOGO[m.categoria] ?? null
    return {
      descricao: String(m.descricao ?? ''),
      categoria,
      especificacoes: categoria === 'cabos' ? identidadeCabo(m.descricao) : [],
    }
  })
}

/**
 * Aplica a resposta do casamento às linhas (mesma ordem). A descrição do BOM
 * fica (diz o que o motor pediu); preço e id vêm do material casado.
 */
export function aplicarCasamento(materiais = [], resposta = []) {
  return materiais.map((m, i) => {
    const mat = resposta[i]?.material
    if (!mat) return { ...m, material_id: null, nao_cadastrado: true }
    const preco = mat.preco ?? null
    return { ...m, preco_unitario: preco ?? 0, material_id: mat._id, nao_cadastrado: preco == null }
  })
}
