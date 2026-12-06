/**
 * pacoteAssinatura.js — envio e assinatura do contrato (2026-12-06).
 *
 * O pacote que vai ao cliente é o contrato nº N (gerado pelo sistema) mais os
 * documentos da concessionária que ele também assina (procuração, formulário).
 * Os da concessionária vêm do portal: aqui só se registra que foram assinados.
 *
 * Passos do contrato: gerado → enviado → assinado. Assinado presencialmente
 * pula o envio (o envio fica registrado como "presencial"). Gerar um contrato
 * novo substitui o anterior ainda não assinado. Cada passo vira um evento; o
 * último passo pode ser desfeito (erro de clique), nunca apagado.
 *
 * Puro: sem banco. O controller aplica o resultado com trava pela situação.
 */

export const CANAIS_ENVIO = Object.freeze([
  { chave: 'whatsapp', rotulo: 'WhatsApp' },
  { chave: 'email', rotulo: 'E-mail' },
  { chave: 'presencial', rotulo: 'Em mãos' },
  { chave: 'plataforma', rotulo: 'Plataforma de assinatura' },
  { chave: 'correio', rotulo: 'Correio' },
])

export const FORMAS_ASSINATURA = Object.freeze([
  { chave: 'fisica', rotulo: 'Assinatura no papel' },
  { chave: 'gov_br', rotulo: 'gov.br' },
  { chave: 'plataforma', rotulo: 'Plataforma de assinatura (certificado/eletrônica)' },
  { chave: 'outra', rotulo: 'Outra' },
])

/** Documentos da concessionária que o titular costuma assinar. Editáveis por contrato. */
export const ITENS_PADRAO = Object.freeze([
  { id: 'procuracao', nome: 'Procuração para a concessionária' },
  { id: 'formulario_acesso', nome: 'Formulário de solicitação de acesso' },
])

export class ErroPacote extends Error {
  constructor(status, mensagem, codigo) { super(mensagem); this.status = status; this.codigo = codigo }
}

const chaves = (lista) => lista.map((x) => x.chave)
const texto = (v, max = 300) => {
  if (v === null || v === undefined) return null
  const t = String(v).trim()
  return t === '' ? null : t.slice(0, max)
}

/** Data informada (o envio/assinatura pode ter sido ontem) ou agora; nunca no futuro. */
function dataDoPasso(valor, agora) {
  if (valor === null || valor === undefined || valor === '') return agora
  const d = new Date(valor)
  if (Number.isNaN(d.getTime())) throw new ErroPacote(400, 'Data inválida.', 'DATA_INVALIDA')
  if (d.getTime() > agora.getTime() + 5 * 60 * 1000) throw new ErroPacote(400, 'A data não pode ser no futuro.', 'DATA_FUTURA')
  return d
}

/** Itens do pacote como estão no documento — o padrão quando nunca foram editados. */
export function itensDoPacote(doc) {
  if (Array.isArray(doc?.itens_pacote)) return doc.itens_pacote
  return ITENS_PADRAO.map((i) => ({ ...i, assinado: false, assinado_em: null }))
}

/** Contrato assinado e todos os itens da concessionária assinados. */
export function pacoteCompleto(doc) {
  return doc?.situacao === 'assinado' && itensDoPacote(doc).every((i) => i.assinado === true)
}

function exigirAtivo(doc) {
  if (doc.situacao === 'substituido') {
    throw new ErroPacote(409, 'Este contrato foi substituído por um mais novo.', 'CONTRATO_SUBSTITUIDO')
  }
}

/**
 * Registrar o envio: gerado → enviado.
 * @returns {{ de, set, evento }}
 */
export function registrarEnvio(doc, dados = {}, { por = null, nome = null, agora = new Date() } = {}) {
  exigirAtivo(doc)
  if (doc.situacao !== 'gerado') {
    throw new ErroPacote(409, doc.situacao === 'enviado' ? 'O envio já foi registrado.' : 'O contrato já está assinado.', 'PASSO_INVALIDO')
  }
  if (!chaves(CANAIS_ENVIO).includes(dados.canal)) throw new ErroPacote(400, 'Escolha o canal de envio.', 'CANAL_INVALIDO')
  const envio = {
    canal: dados.canal, destinatario: texto(dados.destinatario, 200), observacao: texto(dados.observacao),
    em: dataDoPasso(dados.em, agora), registrado_por: por, registrado_por_nome: nome, registrado_em: agora,
  }
  return {
    de: 'gerado',
    set: { situacao: 'enviado', envio },
    evento: { em: agora, por, nome, acao: 'enviado', detalhe: rotulo(CANAIS_ENVIO, envio.canal) + (envio.destinatario ? ` · ${envio.destinatario}` : '') },
  }
}

/**
 * Registrar a assinatura: gerado|enviado → assinado. Sem envio prévio, o envio
 * fica como "presencial" com a mesma data (assinou em mãos).
 */
export function registrarAssinatura(doc, dados = {}, { por = null, nome = null, agora = new Date() } = {}) {
  exigirAtivo(doc)
  if (doc.situacao === 'assinado') throw new ErroPacote(409, 'A assinatura já foi registrada.', 'PASSO_INVALIDO')
  if (!chaves(FORMAS_ASSINATURA).includes(dados.forma)) throw new ErroPacote(400, 'Escolha a forma de assinatura.', 'FORMA_INVALIDA')
  const em = dataDoPasso(dados.em, agora)
  if (doc.envio?.em && em.getTime() < new Date(doc.envio.em).getTime()) {
    throw new ErroPacote(400, 'A assinatura não pode ser anterior ao envio.', 'DATA_ANTES_DO_ENVIO')
  }
  const assinatura = {
    forma: dados.forma, referencia: texto(dados.referencia, 500), observacao: texto(dados.observacao),
    em, registrado_por: por, registrado_por_nome: nome, registrado_em: agora,
  }
  const set = { situacao: 'assinado', assinatura }
  if (doc.situacao === 'gerado') {
    set.envio = { canal: 'presencial', destinatario: null, observacao: 'Assinado em mãos (sem envio registrado).', em,
      registrado_por: por, registrado_por_nome: nome, registrado_em: agora }
  }
  return {
    de: doc.situacao,
    set,
    evento: { em: agora, por, nome, acao: 'assinado', detalhe: rotulo(FORMAS_ASSINATURA, assinatura.forma) + (assinatura.referencia ? ` · ${assinatura.referencia}` : '') },
  }
}

/** Desfaz o último passo (assinado → enviado → gerado). O histórico registra o desfazer. */
export function desfazerPasso(doc, { motivo = null } = {}, { por = null, nome = null, agora = new Date() } = {}) {
  exigirAtivo(doc)
  const m = texto(motivo)
  if (!m) throw new ErroPacote(400, 'Diga por que está desfazendo.', 'MOTIVO_OBRIGATORIO')
  if (doc.situacao === 'assinado') {
    const envioPresencialAutomatico = doc.envio?.canal === 'presencial' && /sem envio registrado/.test(doc.envio?.observacao ?? '')
    return {
      de: 'assinado',
      set: envioPresencialAutomatico ? { situacao: 'gerado', assinatura: null, envio: null } : { situacao: 'enviado', assinatura: null },
      evento: { em: agora, por, nome, acao: 'desfeito', detalhe: `assinatura desfeita: ${m}` },
    }
  }
  if (doc.situacao === 'enviado') {
    return { de: 'enviado', set: { situacao: 'gerado', envio: null }, evento: { em: agora, por, nome, acao: 'desfeito', detalhe: `envio desfeito: ${m}` } }
  }
  throw new ErroPacote(409, 'Não há passo para desfazer.', 'PASSO_INVALIDO')
}

/**
 * Itens da concessionária: lista completa enviada pela tela (nome + assinado).
 * Nome vazio é descartado; ids estáveis para os padrões, gerados para os novos.
 */
export function salvarItens(doc, itens, { por = null, nome = null, agora = new Date() } = {}) {
  exigirAtivo(doc)
  if (!Array.isArray(itens)) throw new ErroPacote(400, 'Lista de itens inválida.', 'ITENS_INVALIDOS')
  if (itens.length > 20) throw new ErroPacote(400, 'No máximo 20 itens no pacote.', 'ITENS_DEMAIS')
  const antes = new Map(itensDoPacote(doc).map((i) => [i.id, i]))
  const vistos = new Set()
  const novos = []
  for (const [n, i] of itens.entries()) {
    const nomeItem = texto(i?.nome, 120)
    if (!nomeItem) continue
    let id = texto(i?.id, 60) ?? `item_${n + 1}_${agora.getTime().toString(36)}`
    if (vistos.has(id)) id = `${id}_${n + 1}`
    vistos.add(id)
    const assinado = i?.assinado === true
    const anterior = antes.get(id)
    novos.push({
      id, nome: nomeItem, assinado,
      // Mantém a data original se já estava assinado; marca agora se acabou de assinar.
      assinado_em: assinado ? (anterior?.assinado && anterior.assinado_em ? anterior.assinado_em : agora) : null,
    })
  }
  const marcados = novos.filter((i) => i.assinado && !antes.get(i.id)?.assinado).map((i) => i.nome)
  const desmarcados = novos.filter((i) => !i.assinado && antes.get(i.id)?.assinado).map((i) => i.nome)
  const partes = [
    marcados.length ? `assinado: ${marcados.join(', ')}` : null,
    desmarcados.length ? `desmarcado: ${desmarcados.join(', ')}` : null,
  ].filter(Boolean)
  return {
    set: { itens_pacote: novos },
    evento: { em: agora, por, nome, acao: 'itens', detalhe: partes.join(' · ') || 'lista do pacote atualizada' },
  }
}

function rotulo(lista, chave) { return lista.find((x) => x.chave === chave)?.rotulo ?? chave }
