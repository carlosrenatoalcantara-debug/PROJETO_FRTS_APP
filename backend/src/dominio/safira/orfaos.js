/**
 * orfaos.js — placa de projeto que aponta para um cadastro que não existe mais.
 *
 * Levantamento de 22/12/2026: 480 placas em 468 projetos (quase todos vindos do
 * SolarMarket) com `equipamento_id` órfão. Sem o cadastro, a engenharia não lê
 * Voc/Isc da placa. Aqui só se SUGERE o cadastro do catálogo; quem religa é o
 * operador, e o projeto não muda em mais nada.
 *
 * Puro: sem I/O.
 */
import { chaveDoModulo, modeloLimpo, potenciaDoItem } from './modulosDosProjetos.js'

/** "HIKU CS3W-455MS (35MM)", "TALLMAX TSM-DE18", "ASTROSEMI CHSM72M-HC 555" → só o código. */
const semNomeComercial = (m) => String(m ?? '').toUpperCase().replace(/\([^)]*\)/g, ' ')
  .replace(/\b(HIKU\d*|TALLMAX|ASTROSEMI|ASTRO\s*N\d*|BIFACIAL|VERTEX|SERIES|S[ÉE]RIE)\b/g, ' ')

const wp = (e) => { const n = Number(e?.especificacoes?.potencia_wp); return Number.isFinite(n) && n > 0 ? n : null }

/**
 * Cadastro do catálogo para a placa órfã.
 *
 * @param {{marca?, modelo?, potencia_w?}} item  a placa como está no projeto
 * @param {Array} catalogo  módulos do catálogo ({ _id, fabricante, modelo, especificacoes })
 * @returns {{ equipamento: object, nivel: 'mesmo_modelo'|'provavel' } | { equipamento: null, nivel: null, candidatos?: number }}
 *   mesmo_modelo = o código do modelo é igual e a potência confere;
 *   provavel     = o código bate só sem o nome comercial (HIKU, TALLMAX…) ou um contém o outro.
 *   Mais de um candidato → nenhum (o operador escolhe, não o sistema).
 */
export function sugestaoParaOrfao(item, catalogo = []) {
  const modelo = modeloLimpo(item?.modelo, item?.marca) ?? item?.modelo
  const w = potenciaDoItem(item, item?.modelo)
  const bate = (e) => w === null || wp(e) === null || Math.abs(wp(e) - w) <= 0.5
  const k = chaveDoModulo(modelo)
  const iguais = catalogo.filter((e) => chaveDoModulo(e.modelo) === k && bate(e))
  if (iguais.length === 1) return { equipamento: iguais[0], nivel: 'mesmo_modelo' }
  if (iguais.length > 1) return { equipamento: null, nivel: null, candidatos: iguais.length }
  const k2 = chaveDoModulo(semNomeComercial(item?.modelo))
  if (k2.length < 6) return { equipamento: null, nivel: null }
  const parecidos = catalogo.filter((e) => {
    const km = chaveDoModulo(semNomeComercial(e.modelo))
    return km.length >= 6 && (km === k2 || km.includes(k2) || k2.includes(km)) && w !== null && wp(e) !== null && bate(e)
  })
  if (parecidos.length === 1) return { equipamento: parecidos[0], nivel: 'provavel' }
  return { equipamento: null, nivel: null, ...(parecidos.length ? { candidatos: parecidos.length } : {}) }
}

/**
 * Inversor (e micro) de projeto cujo cadastro sumiu (levantamento de 25/12/2026:
 * 119 modelos em 240 projetos, quase todos do SolarMarket, no campo
 * `equipamentos.inversor`).
 *
 * "SUN-8K-G03", "SUN 8K G03" e "sun-8k-g03" são o mesmo código. "TECH" (Kehua
 * TECH) e espaços/hífens não contam. O sufixo "@220" do SolarMarket (tensão
 * escolhida no projeto) sai da comparação, mas a sugestão vira "provável":
 * o operador confere a tensão antes de religar.
 */
export const chaveDoInversor = (m) => String(m ?? '').toUpperCase()
  .replace(/@\s*\d+.*$/, '').replace(/\bTECH\b/g, '').replace(/[\s\-_/().]/g, '')

/**
 * @param {{modelo?}} item  o inversor como está no projeto
 * @param {Array} catalogo  inversores do catálogo ({ _id, fabricante, modelo })
 * @returns {{ equipamento: object, nivel: 'mesmo_modelo'|'provavel' } | { equipamento: null, nivel: null, candidatos?: number }}
 *   Só o código idêntico serve; parecido não (inversores da mesma família mudam
 *   de potência e de fase por uma letra). Mais de um igual → o operador unifica antes.
 */
export function sugestaoParaInversorOrfao(item, catalogo = []) {
  const k = chaveDoInversor(item?.modelo)
  if (k.length < 4) return { equipamento: null, nivel: null }
  const iguais = catalogo.filter((e) => chaveDoInversor(e.modelo) === k)
  if (iguais.length > 1) return { equipamento: null, nivel: null, candidatos: iguais.length }
  if (!iguais.length) return { equipamento: null, nivel: null }
  return { equipamento: iguais[0], nivel: /@/.test(String(item?.modelo ?? '')) ? 'provavel' : 'mesmo_modelo' }
}
