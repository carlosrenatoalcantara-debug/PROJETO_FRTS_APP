/**
 * cotacaoKit.js — pedido de cotação de kit FV a distribuidor — P1-COT-KIT-01.
 *
 * O pedido leva o que o distribuidor precisa para montar o kit: potência (a da
 * Necessidade, que já tem a sobra), rede, telhado e cidade. Nada do cliente
 * entra — nem no pedido gravado, nem na mensagem. Faces, orientação e sombra
 * também não: já estão nas perdas da Necessidade.
 *
 * A tela (prévia) e o servidor (gravação) usam ESTAS funções: a mensagem que a
 * pessoa confere é a que sai.
 *
 * Puro: sem React, sem Mongoose, sem I/O.
 */
import { resolverTensaoRede } from '../engenharia/tensaoRede.js'
import { telhadoDoProjeto, textoDoTelhado } from '../equipamentos/telhado.js'

export const TOPOLOGIAS_KIT = Object.freeze([
  Object.freeze({ valor: 'string', rotulo: 'String' }),
  Object.freeze({ valor: 'micro',  rotulo: 'Microinversor' }),
])

export const UFS = Object.freeze(['AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA',
  'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO'])

const texto = (v, max = 120) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const semAcento = (v) => texto(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const r2 = (n) => Math.round(n * 100) / 100
const kwpBr = (n) => `${n.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} kWp`

/** '' → null; "9,5" → 9.5; texto que não é número → NaN (quem valida recusa). */
function numero(v) {
  if (v === null || v === undefined || v === '') return null
  if (typeof v === 'number') return v
  return typeof v === 'string' && /^\d+([.,]\d+)?$/.test(v.trim()) ? Number(v.trim().replace(',', '.')) : NaN
}

// ─── O que sai do projeto ───────────────────────────────────────────────────
const LIGACOES = [['trifas', 'trifásica'], ['bifas', 'bifásica'], ['monofas', 'monofásica']]

/** Requisitos técnicos lidos do projeto. Ausente é null: nada é suposto. */
export function requisitosDoKit(projeto) {
  const fe = projeto?.fatura_extracao ?? {}
  const kwp = projeto?.dimensionamento?.potencia_kwp
  const ligacao = semAcento(fe.tipo_ligacao)
  const tensao = resolverTensaoRede({
    tensao: fe.tensao_v, tipoLigacao: fe.tipo_ligacao, concessionaria: fe.concessionaria, uf: projeto?.localizacao?.estado,
  }).valor
  const t = telhadoDoProjeto(projeto)
  return {
    kwp: typeof kwp === 'number' && Number.isFinite(kwp) && kwp > 0 ? r2(kwp) : null,
    fases: LIGACOES.find(([k]) => ligacao.includes(k))?.[1] ?? null,
    tensao_v: tensao === null ? null : Number(tensao),
    telhado: t.tipo === '' ? null : { tipo: t.tipo, descricao: t.descricao, apoio: t.apoio },
  }
}

/** O que falta no projeto para poder pedir, e onde preencher. */
export function pendenciasDoKit(requisitos) {
  const r = requisitos ?? {}
  return [
    !r.kwp && 'Potência (kWp): calcule e salve a Necessidade.',
    !r.telhado && 'Tipo de telhado: informe no quadro do telhado.',
    !r.fases && 'Tipo de ligação (mono, bi ou trifásica): informe no Cadastro do projeto.',
    !r.tensao_v && 'Tensão da rede: informe no Cadastro do projeto.',
  ].filter(Boolean)
}

// ─── O que a pessoa escolhe ─────────────────────────────────────────────────
/** @returns {{ok: boolean, erros: string[], pedido: object}} */
export function validarPedidoKit(dados, requisitos) {
  const d = dados ?? {}
  const erros = [...pendenciasDoKit(requisitos)]
  const pedidas = Array.isArray(d.topologias) ? d.topologias : []
  const topologias = TOPOLOGIAS_KIT.map((t) => t.valor).filter((t) => pedidas.includes(t))
  if (topologias.length === 0) erros.push('Escolha string, microinversor ou os dois.')

  const min = numero(d.kwp_min)
  const max = numero(d.kwp_max)
  const invalido = (n) => n !== null && !(Number.isFinite(n) && n > 0 && n < 100000)
  if (invalido(min) || invalido(max)) erros.push('Faixa de kWp: use só números maiores que zero.')
  else if (requisitos?.kwp) {
    if (min !== null && min > requisitos.kwp) erros.push(`O mínimo aceito não pode passar de ${kwpBr(requisitos.kwp)}.`)
    if (max !== null && max < requisitos.kwp) erros.push(`O máximo aceito não pode ser menor que ${kwpBr(requisitos.kwp)}.`)
  }

  const cidade = texto(d.cidade, 80)
  const uf = texto(d.uf, 2).toUpperCase()
  if (!cidade) erros.push('Informe a cidade de entrega.')
  if (!UFS.includes(uf)) erros.push('Informe a UF de entrega.')

  const marca = texto(d.marca, 80) || null
  return {
    ok: erros.length === 0,
    erros,
    pedido: {
      topologias, kwp_min: invalido(min) ? null : min, kwp_max: invalido(max) ? null : max,
      marca, aceita_equivalente: marca === null || d.aceita_equivalente !== false, cidade, uf,
    },
  }
}

// ─── Distribuidor ───────────────────────────────────────────────────────────
/** Texto "Deye, Growatt" ou lista → nomes únicos. */
export function listaDeMarcas(v) {
  const vistos = new Map()
  for (const m of (Array.isArray(v) ? v : String(v ?? '').split(/[,;]/))) {
    const t = texto(m, 40)
    if (t && !vistos.has(semAcento(t))) vistos.set(semAcento(t), t)
  }
  return [...vistos.values()].slice(0, 40)
}

/**
 * Este distribuidor atende o pedido? Lista de UFs ou marcas vazia = não
 * informada, e não impede. Quem vende só um dos tipos recebe só aquele.
 */
export function compatibilidadeDoDistribuidor(distribuidor, pedido) {
  const vende = distribuidor?.topologias ?? []
  const topologias = (pedido?.topologias ?? []).filter((t) => vende.includes(t))
  const nao = (motivo) => ({ compativel: false, topologias: [], motivo })
  if (!distribuidor?.whatsapp) return nao('Sem WhatsApp cadastrado.')
  if (topologias.length === 0) {
    return nao(pedido?.topologias?.length ? `Não vende ${pedido.topologias.map(nomeDaTopologia).join(' nem ')}.` : 'Escolha string ou microinversor.')
  }
  const ufs = distribuidor.ufs ?? []
  if (pedido.uf && ufs.length && !ufs.includes(pedido.uf)) return nao(`Não atende ${pedido.uf}.`)
  const marcas = (distribuidor.marcas ?? []).map(semAcento)
  if (pedido.marca && !pedido.aceita_equivalente && marcas.length
    && !listaDeMarcas(pedido.marca).some((m) => marcas.includes(semAcento(m)))) return nao(`Não vende ${pedido.marca}.`)
  return { compativel: true, topologias, motivo: null }
}

// ─── Mensagem ───────────────────────────────────────────────────────────────
export const nomeDaTopologia = (t) => (t === 'micro' ? 'microinversor' : 'string')

/** "KIT-1042-A": número do pedido + letra do distribuidor. */
export const MAX_DISTRIBUIDORES = 26
export const codigoDoKit = (numeroPedido, indice) => `KIT-${numeroPedido}-${String.fromCharCode(65 + indice)}`

function faixa({ kwp_min: min, kwp_max: max }) {
  const n = (v) => v.toLocaleString('pt-BR', { maximumFractionDigits: 2 })
  if (min !== null && max !== null) return `aceito de ${n(min)} a ${kwpBr(max)}`
  if (min !== null) return `aceito a partir de ${kwpBr(min)}`
  if (max !== null) return `aceito até ${kwpBr(max)}`
  return 'pode ser o kit mais próximo'
}

export function mensagemDoKit({ codigo, distribuidor, requisitos: r, pedido: p, topologias = p.topologias }) {
  const ola = texto(distribuidor?.contato).split(' ')[0] || texto(distribuidor?.nome)
  const doisTipos = topologias.length > 1
  const telhado = textoDoTelhado(r.telhado)
  return [
    `Olá${ola ? `, ${ola}` : ''}! Cotação ${codigo}.`,
    `Kit FV ${topologias.map(nomeDaTopologia).join(' e ')}, ${kwpBr(r.kwp)} (${faixa(p)}).${doisTipos ? ' Mande um preço para cada tipo.' : ''}`,
    `Rede: ${r.fases}, ${r.tensao_v} V. Instalação: ${telhado.charAt(0).toLowerCase()}${telhado.slice(1)}.`,
    `Entrega: ${p.cidade}/${p.uf}. Marca: ${p.marca ?? 'sem preferência'}.${p.marca ? ` Equivalente: ${p.aceita_equivalente ? 'sim' : 'não'}.` : ''}`,
    'Informe módulos, inversor, estrutura, cabos, proteções, preço total, frete, prazo e validade.',
  ].join('\n')
}

// ─── Situação do pedido ─────────────────────────────────────────────────────
export const ESTADOS_KIT = Object.freeze({
  rascunho:           'Falta enviar',
  whatsapp_aberto:    'WhatsApp aberto: você enviou?',
  enviado_confirmado: 'Enviado, aguardando resposta',
  respondido:         'Respondeu',
  sem_resposta:       'Não respondeu',
  recusado:           'Não vai cotar',
  cancelado:          'Cancelado',
})

/** Abrir o WhatsApp não prova envio: `enviado_confirmado` é sempre a pessoa que diz. */
const DESTINOS = Object.freeze({
  rascunho:           ['whatsapp_aberto', 'enviado_confirmado', 'cancelado'],
  whatsapp_aberto:    ['enviado_confirmado', 'cancelado'],
  enviado_confirmado: ['respondido', 'sem_resposta', 'recusado', 'cancelado'],
  sem_resposta:       ['respondido', 'recusado', 'cancelado'],
  respondido:         ['enviado_confirmado', 'cancelado'],   // desfazer toque errado
  recusado:           ['enviado_confirmado', 'cancelado'],
  cancelado:          [],
})
export const destinosDoEstado = (estado) => DESTINOS[estado] ?? []
export const origensDoEstado = (novo) => Object.keys(DESTINOS).filter((e) => DESTINOS[e].includes(novo))

/** O que mudou no projeto desde o pedido. Vazio = em dia. Cidade e marca não contam. */
export function mudancasDesdeOPedido(pedidos, atuais) {
  const a = pedidos ?? {}
  const b = atuais ?? {}
  const t = (x) => [x?.tipo ?? '', x?.descricao ?? '', x?.apoio ?? ''].join('|')
  return [
    (a.kwp ?? null) !== (b.kwp ?? null) && 'potência',
    t(a.telhado) !== t(b.telhado) && 'telhado',
    (a.fases ?? null) !== (b.fases ?? null) && 'fases',
    (a.tensao_v ?? null) !== (b.tensao_v ?? null) && 'tensão',
  ].filter(Boolean)
}
