/**
 * Resposta do distribuidor ao pedido de kit — P1-COT-RESP-01.
 *
 * Duas entradas (link sem login e anexo de quem está logado), um só caminho:
 * `receberArquivo`. Ele não sabe de onde veio além do rótulo `origem`, então um
 * canal novo (WhatsApp oficial) só precisa chamar a mesma função.
 *
 * Ler nunca aprova. Aprovar nunca cria equipamento no catálogo. Nada sai do
 * servidor: a leitura é feita aqui, sem IA externa.
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import mongoose from 'mongoose'
import { CotacaoMaterial } from '../models/CotacaoMaterial.js'
import { Fornecedor } from '../models/Fornecedor.js'
import { RespostaKit } from '../models/RespostaKit.js'
import { ArquivoCotacao } from '../models/ArquivoCotacao.js'
import { ProjetoFV } from '../models/ProjetoFV.js'
import { Equipamento } from '../models/Equipamento.js'
import { Notificacao } from '../models/Notificacao.js'
import { Empresa } from '../models/Empresa.js'
import User from '../models/User.js'
import { requireSecret } from '../security/requireSecret.js'
import { hashToken } from './mailService.js'
import { doProjeto, projetoDoPedido } from './cotacaoKitService.js'
import { catalogoDe } from './kitNoProjetoService.js'
import { lerIsolado } from './leituraIsolada.js'
import { extrairPecasImagem, encerrarOCRImagem } from '../ai/ocrImagem.js'
import { ErroCotacao } from '../dominio/cotacao/cotacaoMaterial.js'
import { tipoReal } from '../dominio/arquivos/tipoReal.js'
import { potenciaDoCatalogo, tipoDoCatalogo } from '../dominio/cotacao/kitNoProjeto.js'
import { mudancasDesdeOPedido, requisitosDoKit } from '@fortesolar/fv-shared/projeto/cotacao-kit'
import {
  EDITAVEIS, avisosDaProposta, confirmacoesNecessarias, contasDaProposta, faltaParaAprovar, mesmoKit, normalizarProposta,
} from '@fortesolar/fv-shared/projeto/resposta-kit'

export const LIMITE_MB = 10
const MAX_ARQUIVOS = 10           // por pedido
const MAX_RESPOSTAS = 30
const LINK_ARQUIVO_MS = 10 * 60 * 1000
const LEITURA_PRESA_MS = 6 * 60 * 1000
const APLICACAO_PRESA_MS = 2 * 60 * 1000
const oid = (x) => (/^[a-f0-9]{24}$/i.test(String(x ?? '')) ? new mongoose.Types.ObjectId(String(x)) : null)
const emp = (e) => e ?? null
const erro = (status, codigo, msg, mais = {}) => Object.assign(new ErroCotacao(status, codigo, msg), mais)

// ─── Link do distribuidor ───────────────────────────────────────────────────
/** Inválido, vencido, revogado ou de outro tipo: a mesma recusa, sem dizer qual. */
export async function pedidoPorToken(raw) {
  const t = String(raw ?? '')
  const c = /^[a-f0-9]{64}$/.test(t) && await CotacaoMaterial.findOne({
    token_hash: hashToken(t), tipo: 'kit_fv', revogado_em: null, expira_em: { $gt: new Date() }, 'kit.estado': { $ne: 'cancelado' },
  }).lean()
  if (!c) throw erro(404, 'LINK_INVALIDO', 'Este link não vale mais. Peça um novo a quem enviou.')
  return c
}

/** O que a página sem login mostra: só o pedido técnico. Não grava nada (a prévia do WhatsApp abre o link). */
export async function pedidoPublico(raw) {
  const { kit: k, expira_em, empresa_id } = await pedidoPorToken(raw)
  const e = empresa_id ? await Empresa.findById(empresa_id).select('nome').lean() : null
  return {
    empresa: e?.nome || 'Forte Solar', codigo: k.codigo, expira_em,
    requisitos: { kwp: k.requisitos.kwp, fases: k.requisitos.fases, tensao_v: k.requisitos.tensao_v, telhado: k.requisitos.telhado },
    topologias: k.topologias, kwp_min: k.kwp_min, kwp_max: k.kwp_max, marca: k.marca, aceita_equivalente: k.aceita_equivalente, cidade: k.cidade, uf: k.uf,
    limite_mb: LIMITE_MB,
  }
}

// ─── Recebimento ────────────────────────────────────────────────────────────
async function criarResposta(cotacao, campos) {
  for (let i = 0; i < 6; i++) {
    const [ultima] = await RespostaKit.find({ cotacao_id: cotacao._id }).sort({ versao: -1 }).limit(1).select('versao').lean()
    if ((ultima?.versao ?? 0) >= MAX_RESPOSTAS) throw erro(429, 'RESPOSTAS_DEMAIS', 'Este pedido já tem respostas demais. Faça um pedido novo.')
    try {
      return { nova: true, r: (await RespostaKit.create({ empresa_id: cotacao.empresa_id ?? null, cotacao_id: cotacao._id, versao: (ultima?.versao ?? 0) + 1, ...campos })).toObject() }
    } catch (e) {
      if (e?.code !== 11000) throw e
      const ja = await RespostaKit.findOne({ cotacao_id: cotacao._id, chave: campos.chave }).lean()
      if (ja) return { nova: false, r: ja }
    }
  }
  throw erro(409, 'TENTE_DE_NOVO', 'Outro envio chegou ao mesmo tempo. Tente de novo.')
}

const marcarRespondido = (cotacao, por) => CotacaoMaterial.updateOne(
  { _id: cotacao._id, 'kit.estado': { $nin: ['respondido', 'cancelado'] } },
  { $set: { 'kit.estado': 'respondido' }, $push: { 'kit.historico': { estado: 'respondido', em: new Date(), por } } })

/** O caminho único: confere, guarda e põe na fila. Não espera a leitura. */
export async function receberArquivo({ cotacao, buffer, origem, por = null }) {
  if (cotacao.kit.estado === 'cancelado') throw erro(409, 'PEDIDO_CANCELADO', 'Este pedido foi cancelado.')
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw erro(400, 'SEM_ARQUIVO', 'Escolha o arquivo do orçamento.')
  if (buffer.length > LIMITE_MB * 1024 * 1024) throw erro(413, 'ARQUIVO_GRANDE', `O arquivo passa de ${LIMITE_MB} MB.`)
  const tipo = tipoReal(buffer)
  if (!tipo) throw erro(415, 'TIPO_INVALIDO', 'Mande PDF, foto (JPG ou PNG) ou planilha XLSX.')
  const hash = createHash('sha256').update(buffer).digest('hex')
  const chave = `${hash}#1`
  const ja = await RespostaKit.findOne({ cotacao_id: cotacao._id, chave }).lean()
  if (ja) return { nova: false, r: ja }
  if (tipo.ext === 'xlsx') await lerIsolado('abas', { dados: buffer }, { limiteMs: 15000 }).catch((e) => { throw erro(415, e.codigo ?? 'XLSX_INVALIDO', e.message) })
  if (await ArquivoCotacao.countDocuments({ cotacao_id: cotacao._id }) >= MAX_ARQUIVOS) throw erro(429, 'ARQUIVOS_DEMAIS', `Este pedido já recebeu ${MAX_ARQUIVOS} arquivos. Faça um pedido novo.`)

  let arq
  try {
    arq = await ArquivoCotacao.create({ empresa_id: cotacao.empresa_id ?? null, cotacao_id: cotacao._id, hash, ...tipo, nome: `${cotacao.kit.codigo}-${hash.slice(0, 8)}.${tipo.ext}`, tamanho: buffer.length, dados: buffer })
  } catch (e) {
    if (e?.code !== 11000) throw e
    arq = await ArquivoCotacao.findOne({ cotacao_id: cotacao._id, hash }).lean()
  }
  const { nova, r } = await criarResposta(cotacao, { origem, arquivo_id: arq._id, chave, estado: 'recebida' })
  if (nova) {
    await marcarRespondido(cotacao, por ?? 'distribuidor')
    if (origem === 'link') avisarNoSino(cotacao).catch((e) => console.warn('[resposta-kit] aviso falhou:', e?.message))
  }
  acordarFila()
  return { nova, r }
}

async function avisarNoSino(cotacao) {
  const p = await ProjetoFV.findById(cotacao.projeto_id).select('empresa_id vendedor_id').lean()
  if (!p) return
  const { resolverDestinatarios } = await import('./NotificacaoService.js')
  const dono = cotacao.criado_por ? await User.findOne({ empresa_id: p.empresa_id ?? null, ativo: { $ne: false },
    ...(oid(cotacao.criado_por) ? { _id: oid(cotacao.criado_por) } : { email: cotacao.criado_por }) }).select('_id').lean() : null
  const ids = dono ? [String(dono._id)] : await resolverDestinatarios({ projeto: p, share: null, config: { modo: 'vendedor' } })
  await Notificacao.insertMany(ids.map((usuario_id) => ({
    usuario_id, empresa_id: p.empresa_id ?? null, tipo: 'resposta_kit', projeto_id: p._id,
    titulo: `${cotacao.fornecedor.nome} respondeu o pedido ${cotacao.kit.codigo}`.slice(0, 200),
    mensagem: 'Confira os dados lidos antes de aprovar.', link: `/fv/projetos/${p._id}/orcamentos`,
  })))
}

// ─── Leitura em segundo plano ───────────────────────────────────────────────
let rodando = null
/** Uma leitura por vez neste servidor. Quem trouxer trabalho chama; repetir não faz mal. */
export function acordarFila() {
  rodando ??= (async () => { while (await lerProxima()) { /* até esvaziar */ } })()
    .catch((e) => console.error('[resposta-kit] fila:', e?.message)).finally(() => { rodando = null })
  return rodando
}

const comPrazo = (promessa, ms) => {
  let t
  return Promise.race([promessa, new Promise((_, nao) => { t = setTimeout(() => nao(new Error('demorou')), ms) })]).finally(() => clearTimeout(t))
}
async function pecasDaImagem(folha, menor, coluna) {
  try {
    return await comPrazo(extrairPecasImagem(folha, menor, coluna), 90000)
  } catch (e) { await encerrarOCRImagem().catch(() => {}); throw e }
}

const DPI_OCR = 250
async function linhasDoArquivo({ dados, ext, mime }) {
  if (ext === 'xlsx') {
    const { abas, paginas } = await lerIsolado('planilha', { dados })
    return { paginas, linhas: abas.flatMap((a, i) => a.linhas.map((l) => ({ pagina: i + 1, texto: l.filter(Boolean).join('\t') }))) }
  }
  let paginas = 1
  if (ext === 'pdf') {
    const r = await lerIsolado('linhasKit', { dados, mime })
    if (r.linhas.map((l) => l.texto).join('').replace(/\s/g, '').length >= 80) return r
    paginas = r.paginas
  }
  const folhas = []
  let coluna = null
  for (let p = 1; p <= Math.min(paginas, 3); p++) {
    const pedir = (reducao) => lerIsolado('pagina', { dados, mime, pagina: p, dpi: DPI_OCR, paraOcr: true, reducao })
    const [folha, menor] = [await pedir(1), await pedir(0.8)]
    if (!folha) { folhas.push([]); continue }
    const r = await pecasDaImagem(folha, menor, coluna)
    coluna = r.coluna
    folhas.push(r.pecas)
  }
  return { paginas, linhas: await lerIsolado('montar', { folhas }), ocr: true }
}

const reduzir = (e) => ({ _id: String(e._id), fabricante: e.fabricante, modelo: e.modelo, potencia: potenciaDoCatalogo(e), tipo: e.tipo === 'inversor' ? tipoDoCatalogo(e) : null })
async function catalogoReduzido() {
  const l = await Equipamento.find({ tipo: { $in: ['modulo', 'inversor'] }, ativo: { $ne: false } }).select('tipo fabricante modelo especificacoes').lean()
  return { modulos: l.filter((e) => e.tipo === 'modulo').map(reduzir), inversores: l.filter((e) => e.tipo === 'inversor').map(reduzir) }
}

async function lerProxima() {
  const agora = new Date()
  const r = await RespostaKit.findOneAndUpdate(
    { $or: [{ estado: 'recebida' }, { estado: 'processando', lendo_desde: { $lt: new Date(agora.getTime() - LEITURA_PRESA_MS) } }] },
    { $set: { estado: 'processando', lendo_desde: agora }, $inc: { tentativas: 1 } }, { sort: { criado_em: 1 }, returnDocument: 'after' }).lean()
  if (!r) return false
  const falhou = (motivo) => ({ estado: 'falha_leitura', motivo })
  let fim
  if (r.tentativas > 3) fim = falhou('Não consegui ler este arquivo. Digite os dados olhando o arquivo.')
  else {
    try {
      const arq = await ArquivoCotacao.findById(r.arquivo_id).select('+dados').lean()
      if (!arq) fim = falhou('O arquivo não foi encontrado.')
      else {
        const { linhas, paginas, ocr } = await linhasDoArquivo({ ...arq, dados: arq.dados.buffer ?? arq.dados })
        const lido = await lerIsolado('kit', { linhas, ocr, catalogo: await catalogoReduzido() })
        // A mesma validação da tela: número fora do esperado vira vazio, não palpite.
        const { dados, erros } = normalizarProposta(lido.dados)
        fim = { dados, paginas, lido: { origens: lido.origens, avisos: [...lido.avisos, ...erros] },
          ...(lido.achou ? { estado: 'em_conferencia', motivo: null } : falhou('Não reconheci equipamento nem preço neste arquivo. Digite os dados olhando o arquivo.')) }
      }
    } catch (e) {
      // Sem o conteúdo no log: o arquivo pode ter dado do cliente.
      console.warn(`[resposta-kit] leitura falhou (${r._id}):`, e?.codigo ?? e?.name)
      fim = falhou(e?.codigo ? `${e.message} Digite os dados olhando o arquivo.` : 'Não consegui ler este arquivo. Digite os dados olhando o arquivo.')
    }
  }
  await RespostaKit.updateOne({ _id: r._id, estado: 'processando', lendo_desde: agora }, { $set: { ...fim, lendo_desde: null } })
  return true
}

// ─── Arquivo: link temporário ───────────────────────────────────────────────
const assinar = (texto) => createHmac('sha256', createHmac('sha256', requireSecret('JWT_SECRET')).update('arquivo-cotacao').digest()).update(texto).digest('hex')
export function linkDoArquivo(arquivoId, agora = Date.now()) {
  // Validade arredondada: recarregar a tela não troca o endereço da imagem a cada vez.
  const t = `${arquivoId}.${Math.ceil(agora / 60000) * 60000 + LINK_ARQUIVO_MS}`
  return `/api/publico/arquivo-kit/${t}.${assinar(t)}`
}
export async function arquivoAssinado(assinado, { pagina = null } = {}) {
  const m = /^([a-f0-9]{24})\.(\d{13})\.([a-f0-9]{64})$/.exec(String(assinado ?? ''))
  const vale = m && timingSafeEqual(Buffer.from(assinar(`${m[1]}.${m[2]}`)), Buffer.from(m[3])) && Number(m[2]) > Date.now()
  const arq = vale && await ArquivoCotacao.findById(m[1]).select('+dados').lean()
  if (!arq) throw erro(404, 'LINK_INVALIDO', 'Este link do arquivo venceu. Recarregue a página.')
  const dados = Buffer.from(arq.dados.buffer ?? arq.dados)
  if (pagina === null) return { dados, mime: arq.mime, nome: arq.nome }
  const jpg = arq.ext === 'xlsx' ? null : await lerIsolado('pagina', { dados, mime: arq.mime, pagina: Number(pagina), dpi: 130, jpeg: true }).catch(() => null)
  if (!jpg) throw erro(404, 'SEM_PREVIA', 'Não consegui mostrar este arquivo.')
  return { dados: Buffer.from(jpg), mime: 'image/jpeg', nome: null }
}

// ─── Conferência ────────────────────────────────────────────────────────────
const chaveModelo = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '')
const rotuloEq = (e) => `${e.fabricante} ${e.modelo}`

/** Liga sozinho só quando marca e modelo são iguais aos de UM equipamento do catálogo. */
function ligarExatos(dados, cat) {
  const ligar = (i, lista) => {
    if (i.equipamento_id || !i.modelo) return i
    const iguais = lista.filter((e) => chaveModelo(e.modelo) === chaveModelo(i.modelo) && (!i.marca || chaveModelo(e.fabricante) === chaveModelo(i.marca)))
    return iguais.length === 1 ? { ...i, equipamento_id: iguais[0]._id, marca: i.marca ?? iguais[0].fabricante } : i
  }
  return { ...dados, modulos: dados.modulos.map((m) => ligar(m, cat.modulos)), inversores: dados.inversores.map((i) => ligar(i, cat.inversores)) }
}
/** Parecidos do catálogo, para a pessoa escolher. Só sugestão. */
function parecidos(item, lista, potencia) {
  const marca = chaveModelo(item.marca); const pedacos = String(item.modelo ?? '').toUpperCase().split(/[^A-Z0-9]+/).filter((p) => p.length >= 2)
  return lista.map((e) => {
    const m = chaveModelo(e.modelo)
    return { e, n: (marca && chaveModelo(e.fabricante) === marca ? 3 : 0) + (potencia && e.potencia === potencia ? 2 : 0) + pedacos.filter((p) => m.includes(p)).length }
  }).filter((x) => x.n >= 3).sort((a, b) => b.n - a.n || rotuloEq(a.e).localeCompare(rotuloEq(b.e))).slice(0, 15)
    .map(({ e }) => ({ id: e._id, nome: rotuloEq(e), marca: e.fabricante, modelo: e.modelo, potencia: e.potencia }))
}

/** O que a pessoa escolheu no catálogo existe, é do tipo certo e tem a mesma potência? */
function errosDeLigacao(dados, cat) {
  const erros = []
  for (const [itens, lista, campo, un] of [[dados.modulos, cat.modulos, 'potencia_wp', 'W'], [dados.inversores, cat.inversores, 'potencia_kw', 'kW']]) {
    for (const i of itens.filter((x) => x.equipamento_id)) {
      const e = lista.find((x) => x._id === String(i.equipamento_id))
      if (!e) erros.push(`${i.marca ?? ''} ${i.modelo ?? ''}: o equipamento escolhido não está mais no catálogo.`.trim())
      else if (i[campo] && e.potencia && Math.abs(e.potencia - i[campo]) > e.potencia * 0.005) erros.push(`${rotuloEq(e)} tem ${String(e.potencia).replace('.', ',')} ${un} no catálogo, e a proposta diz ${String(i[campo]).replace('.', ',')} ${un}. Escolha outro ou corrija.`)
    }
  }
  return erros
}

const pedidoDe = (c) => ({ topologias: c.kit.topologias, kwp_min: c.kit.kwp_min, kwp_max: c.kit.kwp_max, requisitos: c.kit.requisitos })

const vale = (r) => r.estado !== 'rejeitada' && !r.substituida_por
const doMesmo = (a, b, cotacoes) => {
  const de = (r) => String(cotacoes.find((c) => c._id.equals(r.cotacao_id))?.fornecedor?.fornecedor_id ?? '')
  return de(a) !== '' && de(a) === de(b)
}
/** Proposta anterior do mesmo distribuidor com os mesmos equipamentos: pode ser só preço novo. A pessoa decide. */
function igualMaisAntiga(r, valem, cotacoes, vivas) {
  if (!vale(r) || !r.dados) return null
  const usada = (x) => x.aplicada?.em && vivas.has(String(x.aplicada.projeto_id))
  const i = valem.find((x) => String(x._id) < String(r._id) && !usada(x) && !x.aplicada?.inicio && doMesmo(x, r, cotacoes) && mesmoKit(x.dados, r.dados))
  return i ? { _id: String(i._id), codigo: cotacoes.find((c) => c._id.equals(i.cotacao_id)).kit.codigo, versao: i.versao, recebida_em: i.recebida_em, valor: contasDaProposta(i.dados).valor } : null
}

function vista(r, { cotacao: c, atuais, cat, arquivo, atual, igual, vivas }) {
  const edita = EDITAVEIS.includes(r.estado)
  const { dados } = normalizarProposta({ ...r.dados, modulos: r.dados?.modulos, inversores: r.dados?.inversores })
  const comSugestao = (itens, lista, campo) => itens.map((i) => {
    const e = i.equipamento_id ? lista.find((x) => x._id === i.equipamento_id) : null
    return { ...i, catalogo: e ? rotuloEq(e) : null, ...(edita && !e ? { parecidos: parecidos(i, lista, i[campo]) } : {}) }
  })
  return {
    _id: String(r._id), cotacao_id: String(c._id), codigo: c.kit.codigo, distribuidor: c.fornecedor.nome, versao: r.versao, parte: r.parte, origem: r.origem,
    estado: r.estado, motivo: r.motivo, recebida_em: r.recebida_em, atual, igual, substituida: !!r.substituida_por,
    arquivo: arquivo ? { ext: arquivo.ext, nome: arquivo.nome, paginas: arquivo.ext === 'xlsx' ? 0 : Math.min(r.paginas ?? 1, 10), url: linkDoArquivo(arquivo._id) } : null,
    dados: { ...dados, modulos: comSugestao(dados.modulos, cat.modulos, 'potencia_wp'), inversores: comSugestao(dados.inversores, cat.inversores, 'potencia_kw') },
    origens: r.lido?.origens ?? {}, lidos: r.lido?.avisos ?? [],
    contas: contasDaProposta(dados), avisos: avisosDaProposta(dados, pedidoDe(c)), falta: faltaParaAprovar(dados),
    confirmar: confirmacoesNecessarias({ dados, mudou: c.kit.estado === 'cancelado' ? [] : mudancasDesdeOPedido(c.kit.requisitos, atuais), recebida_em: r.recebida_em }),
    sem_cadastro: [...dados.modulos.filter((m) => !cat.modulos.some((e) => e._id === m.equipamento_id)), ...dados.inversores.filter((i) => !cat.inversores.some((e) => e._id === i.equipamento_id))]
      .map((i) => [i.marca, i.modelo].filter(Boolean).join(' ')).filter(Boolean),
    aprovada_em: r.aprovada?.em ?? null,
    aplicada: r.aplicada?.em && vivas.has(String(r.aplicada.projeto_id)) ? { em: r.aplicada.em, projeto_id: String(r.aplicada.projeto_id), rotulo: r.aplicada.rotulo } : null,
  }
}

async function contexto({ projetoId, empresaId }) {
  const p = await projetoDoPedido({ projetoId, empresaId })
  return { p, atuais: requisitosDoKit(p), cotacoes: await CotacaoMaterial.find(doProjeto(p, empresaId)).lean() }
}

/** Opção excluída não conta: a proposta volta a poder ser usada. */
async function opcoesVivas(respostas) {
  const ids = respostas.map((r) => r.aplicada?.projeto_id).filter(Boolean)
  return ids.length ? new Set((await ProjetoFV.find({ _id: { $in: ids }, excluido: { $ne: true } }).select('_id').lean()).map((p) => String(p._id))) : new Set()
}

export async function listarRespostas({ projetoId, empresaId }) {
  const { atuais, cotacoes } = await contexto({ projetoId, empresaId })
  const respostas = cotacoes.length ? await RespostaKit.find({ cotacao_id: { $in: cotacoes.map((c) => c._id) }, empresa_id: emp(empresaId) }).sort({ criado_em: -1 }).lean() : []
  if (!respostas.length) return { respostas: [] }
  if (respostas.some((r) => ['recebida', 'processando'].includes(r.estado))) acordarFila()   // servidor reiniciou no meio: retoma
  const [cat, vivas, arquivos] = await Promise.all([catalogoReduzido(), opcoesVivas(respostas), ArquivoCotacao.find({ _id: { $in: respostas.map((r) => r.arquivo_id).filter(Boolean) } }).lean()])
  // Cada arquivo é uma proposta: o distribuidor pode mandar string e micro. Só sai da lista o que foi rejeitado ou substituído.
  const valem = respostas.filter(vale)
  return {
    respostas: respostas.map((r) => vista(r, {
      cotacao: cotacoes.find((c) => c._id.equals(r.cotacao_id)), atuais, cat, vivas, atual: vale(r), igual: igualMaisAntiga(r, valem, cotacoes, vivas),
      arquivo: arquivos.find((a) => r.arquivo_id && a._id.equals(r.arquivo_id)),
    })),
  }
}

async function umaResposta({ projetoId, empresaId, respostaId }) {
  const ctx = await contexto({ projetoId, empresaId })
  const r = oid(respostaId) && await RespostaKit.findOne({ _id: oid(respostaId), empresa_id: emp(empresaId), cotacao_id: { $in: ctx.cotacoes.map((c) => c._id) } }).lean()
  if (!r) throw erro(404, 'RESPOSTA_NAO_ENCONTRADA', 'Resposta não encontrada.')
  return { ...ctx, r, cotacao: ctx.cotacoes.find((c) => c._id.equals(r.cotacao_id)) }
}
async function umPedido({ projetoId, empresaId, cotacaoId }) {
  const { cotacoes } = await contexto({ projetoId, empresaId })
  const c = cotacoes.find((x) => String(x._id) === String(cotacaoId))
  if (!c) throw erro(404, 'COTACAO_NAO_ENCONTRADA', 'Pedido não encontrado.')
  if (c.kit.estado === 'cancelado') throw erro(409, 'PEDIDO_CANCELADO', 'Este pedido foi cancelado.')
  return c
}

export async function anexarResposta({ buffer, por, ...onde }) {
  const { nova, r } = await receberArquivo({ cotacao: await umPedido(onde), buffer, origem: 'anexo', por })
  return { resposta_id: String(r._id), repetida: !nova }
}
/** Distribuidor respondeu por texto: a pessoa digita. `chave` é do formulário, contra toque duplo. */
export async function digitarResposta({ chave, por, ...onde }) {
  if (!/^[\w.-]{8,80}$/.test(String(chave ?? ''))) throw erro(400, 'SEM_CHAVE', 'Recarregue a página e tente de novo.')
  const cotacao = await umPedido(onde)
  const { nova, r } = await criarResposta(cotacao, { origem: 'digitada', chave: `d:${chave}`, estado: 'em_conferencia' })
  if (nova) await marcarRespondido(cotacao, por)
  return { resposta_id: String(r._id) }
}
/** Kit da lista de preços: entra como proposta para conferir, com os valores COPIADOS. Lista nova não mexe nela. */
export async function respostaDaLista({ cotacao, dados, chave, recebida_em }) {
  const cat = await catalogoReduzido()
  const { r } = await criarResposta(cotacao, { origem: 'lista', chave, estado: 'em_conferencia', dados: ligarExatos(normalizarProposta(dados).dados, cat), recebida_em })
  return { resposta_id: String(r._id) }
}
/** O mesmo arquivo traz outro kit (ex.: string e micro): mais uma proposta, preenchida à mão. */
export async function outroKitDoArquivo(onde) {
  const { r, cotacao } = await umaResposta(onde)
  if (!r.arquivo_id) throw erro(409, 'SEM_ARQUIVO', 'Esta resposta não tem arquivo. Use "Digitar resposta".')
  const partes = await RespostaKit.find({ cotacao_id: cotacao._id, arquivo_id: r.arquivo_id }).select('parte').lean()
  const parte = Math.max(...partes.map((x) => x.parte)) + 1
  const arq = await ArquivoCotacao.findById(r.arquivo_id).select('hash').lean()
  const { r: nova } = await criarResposta(cotacao, { origem: r.origem, arquivo_id: r.arquivo_id, parte, chave: `${arq.hash}#${parte}`, estado: 'em_conferencia', paginas: r.paginas, recebida_em: r.recebida_em })
  return { resposta_id: String(nova._id) }
}

const mudou = () => erro(409, 'JA_MUDOU', 'Esta resposta já mudou de situação. Recarregue a página.')

async function dadosConferidos(corpo) {
  const n = normalizarProposta(corpo)
  if (n.erros.length) throw erro(400, 'DADOS_INVALIDOS', n.erros[0], { erros: n.erros })
  const cat = await catalogoReduzido()
  const dados = ligarExatos(n.dados, cat)
  const erros = errosDeLigacao(dados, cat)
  if (erros.length) throw erro(422, 'EQUIPAMENTO_DIFERENTE', erros[0], { erros })
  return dados
}

export async function conferirResposta({ dados, ...onde }) {
  const { r } = await umaResposta(onde)
  const novo = await RespostaKit.updateOne({ _id: r._id, estado: { $in: EDITAVEIS } }, { $set: { dados: await dadosConferidos(dados), estado: 'em_conferencia' } })
  if (!novo.matchedCount) throw mudou()
  return {}
}

/** Situações que só valem com o "sim" da pessoa. O servidor recalcula: a tela não decide. */
function exigirConfirmacao({ dados, r, cotacao, atuais, confirmou }) {
  const precisa = confirmacoesNecessarias({ dados, mudou: mudancasDesdeOPedido(cotacao.kit.requisitos, atuais), recebida_em: r.recebida_em })
  const ditas = Array.isArray(confirmou) ? confirmou : []
  const falta = precisa.filter((x) => !ditas.includes(x.codigo))
  if (falta.length) throw erro(409, 'PRECISA_CONFIRMAR', falta.map((x) => x.texto).join(' '), { confirmar: falta })
  return precisa.map((x) => x.codigo)
}

export async function aprovarResposta({ dados: corpo, confirmou, por, ...onde }) {
  const { r, cotacao, atuais } = await umaResposta(onde)
  if (!EDITAVEIS.includes(r.estado) || r.substituida_por) throw mudou()
  if (cotacao.kit.estado === 'cancelado') throw erro(409, 'PEDIDO_CANCELADO', 'O pedido foi cancelado.')
  const dados = await dadosConferidos(corpo)
  const falta = faltaParaAprovar(dados)
  if (falta.length) throw erro(422, 'PROPOSTA_INCOMPLETA', falta[0], { erros: falta })
  const aceitas = exigirConfirmacao({ dados, r, cotacao, atuais, confirmou })
  const ok = await RespostaKit.updateOne({ _id: r._id, estado: { $in: EDITAVEIS }, substituida_por: null }, { $set: { dados, estado: 'aprovada', aprovada: { em: new Date(), por, confirmou: aceitas } } })
  if (!ok.matchedCount) throw mudou()
  return {}
}

export async function rejeitarResposta(onde) {
  const { r } = await umaResposta(onde)
  const ok = await RespostaKit.updateOne({ _id: r._id, estado: { $in: [...EDITAVEIS, 'aprovada'] }, 'aplicada.inicio': null }, { $set: { estado: 'rejeitada' } })
  if (!ok.matchedCount) throw mudou()
  return {}
}
/** "É o mesmo kit com preço novo": a antiga sai da comparação. Nada é apagado; a já usada no projeto não sai. */
export async function substituirResposta({ antigaId, ...onde }) {
  const { r, cotacoes } = await umaResposta(onde)
  const antiga = (await umaResposta({ ...onde, respostaId: antigaId })).r
  if (!vale(r)) throw mudou()
  if (antiga._id.equals(r._id) || !doMesmo(antiga, r, cotacoes)) throw erro(422, 'NAO_SUBSTITUI', 'Só dá para substituir outra proposta do mesmo distribuidor.')
  const ok = await RespostaKit.updateOne({ _id: antiga._id, estado: { $in: [...EDITAVEIS, 'aprovada'] }, substituida_por: null, 'aplicada.inicio': null }, { $set: { substituida_por: r._id } })
  if (!ok.matchedCount) throw mudou()
  return {}
}
/** Volta para a conferência. Já aplicada ao projeto não volta. */
export async function reabrirResposta(onde) {
  const { r } = await umaResposta(onde)
  const ok = await RespostaKit.updateOne({ _id: r._id, $or: [{ estado: { $in: ['aprovada', 'rejeitada'] } }, { substituida_por: { $ne: null } }], 'aplicada.inicio': null }, { $set: { estado: 'em_conferencia', substituida_por: null, aprovada: { em: null, por: null, confirmou: [] } } })
  if (!ok.matchedCount) throw mudou()
  return {}
}

export async function textoDaPlanilha(onde) {
  const { r } = await umaResposta(onde)
  const arq = r.arquivo_id && await ArquivoCotacao.findOne({ _id: r.arquivo_id, ext: 'xlsx' }).select('+dados').lean()
  if (!arq) throw erro(404, 'SEM_PREVIA', 'Esta resposta não tem planilha.')
  const { abas } = await lerIsolado('planilha', { dados: Buffer.from(arq.dados.buffer ?? arq.dados) })
  return { abas: abas.map((a) => ({ nome: a.nome, linhas: a.linhas.filter((l) => l.some(Boolean)).slice(0, 300) })) }
}

// ─── Aplicar ao projeto ─────────────────────────────────────────────────────
/** Reserva a aplicação: o segundo toque não cria a segunda opção. */
export async function reservarAplicacao({ confirmou, por, ...onde }) {
  const { r, cotacao, atuais, p } = await umaResposta(onde)
  if (r.aplicada?.em) {
    if ((await opcoesVivas([r])).size) return { pronta: true, r }
    await RespostaKit.updateOne({ _id: r._id, 'aplicada.em': r.aplicada.em }, { $set: { aplicada: { inicio: null, em: null, por: null, projeto_id: null, rotulo: null } } })
  }
  if (r.estado !== 'aprovada' || r.substituida_por) throw erro(409, 'NAO_APROVADA', 'Aprove a proposta antes de usar no projeto.')
  exigirConfirmacao({ dados: r.dados, r, cotacao, atuais, confirmou: [...(Array.isArray(confirmou) ? confirmou : [])] })
  const agora = new Date()
  const meu = await RespostaKit.findOneAndUpdate({ _id: r._id, estado: 'aprovada', substituida_por: null, 'aplicada.em': null,
    $or: [{ 'aplicada.inicio': null }, { 'aplicada.inicio': { $lt: new Date(agora.getTime() - APLICACAO_PRESA_MS) } }] },
  { $set: { 'aplicada.inicio': agora, 'aplicada.por': por } }, { returnDocument: 'after' }).lean()
  if (!meu) throw erro(409, 'APLICANDO', 'Já estou aplicando esta proposta. Aguarde e recarregue a página.')
  const contas = contasDaProposta(meu.dados)
  const loja = cotacao.fornecedor.fornecedor_id ? await Fornecedor.findOne({ _id: cotacao.fornecedor.fornecedor_id, empresa_id: emp(onde.empresaId) }).select('retencao_margem_pct').lean() : null
  return {
    pronta: false, r: meu, p, inicio: agora,
    catalogo: await catalogoDe([...meu.dados.modulos, ...meu.dados.inversores].map((i) => i.equipamento_id)),
    kit: { resposta_id: meu._id, cotacao_id: cotacao._id, codigo: cotacao.kit.codigo, distribuidor: cotacao.fornecedor.nome,
      valor_r: contas.valor, valor_prazo_r: contas.prazo, valor_avista_r: contas.avista, retencao_pct: loja?.retencao_margem_pct ?? null, frete_informado: !contas.frete_em_aberto, validade_em: meu.dados.validade_em ?? null, aplicado_em: agora },
  }
}
const SEM_EQUIPAMENTO = {
  arranjos: { $not: { $elemMatch: { tipo: { $ne: 'existente' }, somente_leitura: { $ne: true }, $or: [{ 'paineis.0': { $exists: true } }, { 'inversores.0': { $exists: true } }] } } },
  'equipamentos.paineis.0': { $exists: false }, 'proposta_aceite.aceita': { $ne: true },
}
/** Opção do cliente ainda sem equipamento, ou a que esta resposta já tinha reservado. Atômico. */
export async function reservarOpcaoVazia({ r, p, kit, empresaId }) {
  const base = { empresa_id: emp(empresaId), excluido: { $ne: true }, ...(p.proposta_grupo_id ? { proposta_grupo_id: p.proposta_grupo_id } : { _id: p._id }) }
  const ja = await ProjetoFV.findOne({ ...base, 'kit_cotado.resposta_id': r._id }).lean()
  if (ja) return ja
  const { Orcamento } = await import('../models/Orcamento.js')
  const vazias = await ProjetoFV.find({ ...base, ...SEM_EQUIPAMENTO, kit_cotado: null }).sort({ opcao_numero: 1 }).select('_id').lean()
  for (const v of vazias) {
    if (await Orcamento.exists({ projeto_ref: v._id })) continue
    const meu = await ProjetoFV.findOneAndUpdate({ _id: v._id, ...base, ...SEM_EQUIPAMENTO, kit_cotado: null }, { $set: { kit_cotado: kit } }, { returnDocument: 'after' }).lean()
    if (meu) return meu
  }
  return null
}
export const marcarOpcaoDoKit = ({ projetoId, empresaId, kit }) => ProjetoFV.findOneAndUpdate({ _id: oid(projetoId), empresa_id: emp(empresaId), kit_cotado: null }, { $set: { kit_cotado: kit } }, { returnDocument: 'after' }).lean()
export const concluirAplicacao = ({ r, inicio, projeto }) => RespostaKit.updateOne({ _id: r._id, 'aplicada.inicio': inicio },
  { $set: { 'aplicada.em': new Date(), 'aplicada.projeto_id': projeto._id, 'aplicada.rotulo': projeto.opcao_rotulo ?? 'Opção 01' } })
export const soltarAplicacao = ({ r, inicio }) => RespostaKit.updateOne({ _id: r._id, 'aplicada.inicio': inicio, 'aplicada.em': null }, { $set: { 'aplicada.inicio': null } })
