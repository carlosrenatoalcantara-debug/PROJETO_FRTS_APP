/**
 * telhado.js — telhado da instalação, informado na Necessidade — P1-FV-LOCAL-01.
 *
 * O telhado é condicionante do projeto: o kit se adapta a ele, nunca o contrário.
 * Por isso deixou de ser escolhido dentro de cada opção e passou a ser do GRUPO
 * de opções (um cliente, um telhado). São dois fatos separados:
 *
 *   tipo    onde o módulo fica (Cerâmico, Fibrocimento, Metálico, Laje, Solo, Outro)
 *   apoio   sobre o que o telhado é montado (madeira, perfil metálico, concreto)
 *
 * Fonte: `ProjetoFV.local_instalacao`. `equipamentos.estrutura` vira ESPELHO do
 * tipo — preço, proposta, contrato e memorial continuam lendo o mesmo texto.
 * "Madeira" era um tipo de telhado; aqui é apoio. Projeto antigo gravado assim
 * não é convertido: aparece como está até alguém escolher a cobertura.
 *
 * Puro: sem React, sem Mongoose, sem I/O.
 */
import { TIPOS_ESTRUTURA, daEquipamentos, exigeDescricao, rotuloDaEstrutura, validarEstrutura } from './estrutura.js'

const TIPO_LEGADO_MADEIRA = 'Madeira'

export const TIPOS_TELHADO = Object.freeze(TIPOS_ESTRUTURA.filter((t) => t.valor !== TIPO_LEGADO_MADEIRA))

export const APOIOS_TELHADO = Object.freeze([
  Object.freeze({ valor: 'madeira',         rotulo: 'Madeira' }),
  Object.freeze({ valor: 'perfil_metalico', rotulo: 'Perfil metálico' }),
  Object.freeze({ valor: 'concreto',        rotulo: 'Concreto' }),
])

/** Convenção de obra, só como sugestão na tela — quem decide é a pessoa. */
const APOIO_USUAL = Object.freeze({ 'Cerâmico': 'madeira', Fibrocimento: 'madeira', Laje: 'concreto' })

const texto = (v) => (typeof v === 'string' ? v.trim() : '')

/** Solo não é montado sobre telhado nenhum. */
export const pedeApoio = (tipo) => texto(tipo) !== '' && texto(tipo) !== 'Solo'
export const apoioSugerido = (tipo) => APOIO_USUAL[texto(tipo)] ?? null
export const rotuloDoApoio = (apoio) => APOIOS_TELHADO.find((a) => a.valor === apoio)?.rotulo ?? null

/** Forma gravada: textos aparados; apoio só onde faz sentido; ausência é null. */
export function normalizarTelhado(dados) {
  const tipo = texto(dados?.tipo)
  return { tipo, descricao: texto(dados?.descricao), apoio: pedeApoio(tipo) ? (texto(dados?.apoio) || null) : null }
}

/**
 * @param {object} dados
 * @param {string|null} tipoGravado  tipo já gravado no projeto: valor antigo fora
 *   da lista ("Mini Trilho") pode ser mantido, mas não pode ser inventado.
 */
export function validarTelhado(dados, tipoGravado = null) {
  const t = normalizarTelhado(dados)
  const erros = []
  const lacunas = []
  if (t.tipo === '') erros.push('Escolha o tipo de telhado.')
  else if (!TIPOS_TELHADO.some((x) => x.valor === t.tipo) && t.tipo !== texto(tipoGravado)) {
    erros.push(`Tipo de telhado desconhecido: "${t.tipo}".`)
  }
  erros.push(...validarEstrutura(t).erros)
  if (t.apoio !== null && rotuloDoApoio(t.apoio) === null) erros.push(`Apoio desconhecido: "${t.apoio}".`)
  if (t.tipo !== '' && pedeApoio(t.tipo) && t.apoio === null) lacunas.push('sobre o que o telhado é montado')
  return { valido: erros.length === 0, erros, lacunas, telhado: t }
}

/**
 * Telhado do projeto. Sem `local_instalacao`, lê o que a opção já tinha em
 * `equipamentos.estrutura`; `origem: 'opcao'` diz que ainda não foi confirmado.
 * "Madeira" antiga vira apoio madeira com a cobertura a definir (`legado`).
 */
export function telhadoDoProjeto(projeto) {
  const l = projeto?.local_instalacao
  const e = daEquipamentos(projeto?.equipamentos)
  // Espelho diferente da fonte = a opção foi editada com a chave desligada. Vale o
  // que o preço está usando, e pede confirmação de novo.
  if (texto(l?.tipo) !== '' && (e.tipo === '' || e.tipo === texto(l.tipo))) {
    return { ...normalizarTelhado(l), legado: null, origem: 'local' }
  }
  if (e.tipo === '') return { tipo: '', descricao: '', apoio: null, legado: null, origem: null }
  if (e.tipo === TIPO_LEGADO_MADEIRA) {
    return { tipo: '', descricao: e.descricao, apoio: 'madeira', legado: e.tipo, origem: 'opcao' }
  }
  return { ...e, apoio: null, legado: null, origem: 'opcao' }
}

/** Espelho em `equipamentos.estrutura`: mesmos textos que o preço usa como chave. */
export const estruturaDoTelhado = (telhado) => ({ tipo: texto(telhado?.tipo), descricao: texto(telhado?.descricao) })

/** Campos que a gravação do telhado escreve no projeto — sempre os dois juntos. */
export function camposDoTelhado(dados) {
  const telhado = normalizarTelhado(dados)
  return { local_instalacao: telhado, 'equipamentos.estrutura': estruturaDoTelhado(telhado) }
}

/** "Telhado cerâmico sobre madeira" · "Solo" · "Outro (descrição)"; null sem tipo. */
export function textoDoTelhado(telhado) {
  const t = normalizarTelhado(telhado)
  if (t.tipo === '') return null
  const base = exigeDescricao(t.tipo) && t.descricao ? `${t.tipo} (${t.descricao})` : rotuloDaEstrutura(t.tipo)
  const apoio = rotuloDoApoio(t.apoio)
  return apoio ? `${base} sobre ${apoio.toLowerCase()}` : base
}
