/**
 * fichaAproximada.js — 2027-01-01
 *
 * Equipamento antigo sem ficha na internet às vezes é cadastrado com a ficha de
 * um modelo parecido. Ajuda no estudo, mas os valores não são os dele: a
 * concessionária exige o modelo exato, então a homologação para até trocar.
 */
export const ehAproximada = (eq) => !!(eq?.ficha_aproximada && typeof eq.ficha_aproximada === 'object')

export function marcaAproximada({ modeloDaFicha = null, por = null, agora = new Date() } = {}) {
  const m = typeof modeloDaFicha === 'string' ? modeloDaFicha.trim().slice(0, 200) : ''
  return { modelo_da_ficha: m || null, por: por ?? null, em: agora }
}

const nome = (eq) => [eq?.fabricante, eq?.modelo].filter(Boolean).join(' ') || 'equipamento sem nome'

/** Bloqueio da folha de homologação; null se nenhum equipamento usa ficha aproximada. */
export function bloqueioAproximada(equipamentos = []) {
  const nomes = [...new Set((equipamentos ?? []).filter(ehAproximada).map(nome))]
  if (!nomes.length) return null
  return {
    codigo: 'FICHA_APROXIMADA', campos: [],
    texto: `${nomes.join(', ')}: os dados do catálogo vieram da ficha de um modelo parecido. Para homologar é preciso o modelo exato: `
      + 'anexe a ficha certa no cadastro e desmarque "ficha aproximada", ou troque o equipamento do projeto.',
  }
}
