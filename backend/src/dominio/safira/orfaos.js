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
import { chaveDoModulo, modeloLimpo, potenciaDoItem, itemParaPesquisa } from './modulosDosProjetos.js'
import { chaveModelo } from '../equipamento/identidade.js'
import { STATUS_PROPOSTA } from '../../models/Safira.js'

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

/** Nome do projeto sem código de modelo ("SOLIS 50K", "Inversor 8kW"): nenhuma busca acha a ficha. */
const SO_POTENCIA = /^(inversor|micro)?\d+(?:[.,]\d+)?K?W?(TL)?$/i
export function inversorSemCodigo(fabricante, modelo) {
  const semMarca = String(modelo ?? '').replace(new RegExp(`^${String(fabricante ?? '').replace(/[^A-Za-z0-9]/g, '.?')}\\s*`, 'i'), '')
  return SO_POTENCIA.test(chaveModelo(semMarca))
}

/** Chave que liga a proposta ao equipamento do projeto (`fonte.chave_projeto`); null = sem código. */
export function chaveDoOrfao(tipo, o) {
  if (tipo !== 'inversor') return itemParaPesquisa(o)?.chave ?? null
  const chave = `inv:${chaveModelo(o?.modelo)}`
  return chave.length >= 6 ? chave : null
}

const dia = (d) => { const t = new Date(d ?? NaN); return Number.isNaN(t.getTime()) ? null : t.toLocaleDateString('pt-BR', { timeZone: 'America/Fortaleza' }) }

/**
 * Por que este equipamento de projeto ainda está sem cadastro e o que falta fazer
 * (2027-01-01: a lista só dizia "precisam da ficha", sem dizer se já procurou).
 * @param {'modulo'|'inversor'} tipo
 * @param {object} o        item de listarOrfaos
 * @param {object} [ultima] última proposta da chave ({ status, criada_em, decidida_em, mensagem })
 * @param {Array} [catalogo] cadastros do tipo, inclusive desativados
 * @returns {{ codigo: string, texto: string, pesquisavel: boolean }}
 *   pesquisavel = pedir a busca agora faz sentido
 */
export function situacaoDoOrfao(tipo, o, ultima = null, catalogo = []) {
  if (o.sugestao) return { codigo: 'religar', texto: 'Já está no catálogo: toque em Religar.', pesquisavel: false }
  if (o.candidatos) return { codigo: 'repetido', texto: `${o.candidatos} cadastros iguais no catálogo: unifique antes.`, pesquisavel: false }
  const chave = chaveDoOrfao(tipo, o)
  const naFila = ultima?.status === STATUS_PROPOSTA.PENDENTE ? { codigo: 'na_fila', texto: 'Ficha lida: confira e aprove em "Para você decidir".', pesquisavel: false }
    : ultima?.status === STATUS_PROPOSTA.ESCOLHER_MODELO ? { codigo: 'escolher', texto: 'Espera você dizer o modelo em "Para você decidir".', pesquisavel: !(tipo === 'inversor' && inversorSemCodigo(o.marca, o.modelo)) } : null
  if (naFila) return naFila
  if (!chave || (tipo === 'inversor' && inversorSemCodigo(o.marca, o.modelo))) {
    return { codigo: 'sem_codigo', texto: 'O projeto não diz o código do modelo ou a marca: a busca não funciona. Anexe a ficha ou escolha no catálogo.', pesquisavel: false }
  }
  if (tipo !== 'inversor') {
    const base = itemParaPesquisa(o).base
    const igual = catalogo.find((e) => [base, chaveDoModulo(o.modelo)].includes(chaveDoModulo(e.modelo)))
    if (igual) {
      return { codigo: 'outro_no_catalogo', pesquisavel: false,
        texto: igual.ativo === false ? `${igual.modelo} está no catálogo, mas desativado: reative o cadastro.`
          : `O catálogo tem ${igual.modelo} com ${wp(igual) ?? '?'} W; o projeto usa ${potenciaDoItem(o, o.modelo) ?? '?'} W. Confira e escolha no catálogo.` }
    }
  }
  const em = dia(ultima?.decidida_em ?? ultima?.criada_em)
  const porque = ultima?.mensagem ? ` ${ultima.mensagem}` : ''
  switch (ultima?.status) {
    case undefined: return { codigo: 'nunca', texto: 'Ainda não pesquisado.', pesquisavel: true }
    case STATUS_PROPOSTA.SEM_FICHA: return { codigo: 'sem_ficha', texto: `Não achei a ficha${em ? ` em ${em}` : ''}.${porque}`, pesquisavel: true }
    case STATUS_PROPOSTA.ERRO: return { codigo: 'erro', texto: `A pesquisa falhou${em ? ` em ${em}` : ''} e vou tentar de novo.${porque}`, pesquisavel: true }
    case STATUS_PROPOSTA.REJEITADA: return { codigo: 'rejeitada', texto: `Proposta rejeitada${em ? ` em ${em}` : ''}: não pesquiso de novo sozinha.`, pesquisavel: true }
    default: return { codigo: 'outro', texto: 'Pesquisado, mas o projeto ainda não aponta para um cadastro. Escolha no catálogo ou anexe a ficha.', pesquisavel: true }
  }
}
