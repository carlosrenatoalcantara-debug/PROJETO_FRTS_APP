/**
 * safiraService.js — a Safira em ação (banco + rede).
 *
 * Rodada: escolhe módulos e inversores com campo essencial faltando, procura a
 * ficha do fabricante (cadastro → web: Gemini com Google e Claude com busca),
 * lê o PDF pelo pipeline do catálogo e grava uma PROPOSTA por equipamento.
 * O catálogo só muda em `aprovarProposta`, campo a campo, com a fonte anotada.
 */
import { Equipamento } from '../models/Equipamento.js'
import { SafiraExecucao, SafiraProposta, STATUS_EXECUCAO, STATUS_PROPOSTA } from '../models/Safira.js'
import {
  escolherAlvos, montarProposta, propostaDeFalha, lacunasCobertas, resumir, motivoDeFora,
  CAMPOS_IDENTIDADE, LIMITE_POR_RODADA,
} from '../dominio/safira/safira.js'
import { mapaMarcaCerta, comMarcaCerta, propostaDeMarca, equipamentosDoProjeto } from '../dominio/safira/integridade.js'
import { chaveModelo } from '../dominio/equipamento/identidade.js'
import { buscarFicha, ErroFicha } from './fichaFabricanteService.js'
import { compararComFicha, aplicarFicha, SITUACAO } from '@fortesolar/fv-shared/equipamentos/comparacao-ficha'
import { validarFichaTexto, sucederFicha } from '../dominio/equipamento/fichaTexto.js'
import { ORIGEM_DOCUMENTO } from '../dominio/equipamento/fichaFabricante.js'

const TRAVA_HORAS = 2
const INTERVALO_MS = 8000
/** Nome sem código de série ("Módulo-590W"): nenhuma busca acha a ficha certa. */
const NOME_GENERICO = /^(m[óo]dulo|painel|placa|inversor)[\s-]*\d+\s*w?p?$/i

export class ErroSafira extends Error {
  constructor(codigo, mensagem) { super(mensagem); this.codigo = codigo }
}

async function extrairPadrao(buf, tipo) {
  const { extrairVariantesDoPdf } = await import('../controllers/datasheetMultiController.js')
  return (await extrairVariantesDoPdf(buf, { tipoEsperado: tipo })).r
}

/** Rodada em andamento (trava). Rodada parada há mais de 2 h é considerada morta. */
export async function rodadaEmAndamento() {
  const limite = new Date(Date.now() - TRAVA_HORAS * 3600000)
  await SafiraExecucao.updateMany(
    { status: STATUS_EXECUCAO.RODANDO, iniciada_em: { $lt: limite } },
    { $set: { status: STATUS_EXECUCAO.FALHOU, terminada_em: new Date(), erro: 'Interrompida (servidor reiniciou ou passou de 2 h).' } },
  )
  return SafiraExecucao.findOne({ status: STATUS_EXECUCAO.RODANDO }).lean()
}

/** Catálogo (sem os PDFs em base64) + última proposta de cada equipamento. */
async function carregarSelecao() {
  const equipamentos = await Equipamento.find({ tipo: { $in: ['modulo', 'inversor'] } })
    .select('tipo fabricante modelo ativo especificacoes qualidade.alertas').lean()
  const ultimas = await SafiraProposta.aggregate([
    { $sort: { criada_em: -1 } },
    { $group: { _id: '$equipamento_id', status: { $first: '$status' }, criada_em: { $first: '$criada_em' } } },
  ])
  return { equipamentos, ultimaProposta: new Map(ultimas.map((u) => [String(u._id), u])), marcas: mapaMarcaCerta(equipamentos) }
}

const rotuloEq = (eq) => [eq?.fabricante, eq?.modelo].filter(Boolean).join(' ') || null

/**
 * Abre uma rodada e devolve logo (com quem vai ser pesquisado e, num pedido
 * explícito, por que os outros ficaram de fora); o trabalho segue em segundo plano.
 * @param {{ gatilho: 'manual'|'agendada', por?: string, ids?: string[], limite?: number }} p
 */
export async function iniciarRodada({ gatilho, por = null, ids = null, limite = LIMITE_POR_RODADA, deps = {} }) {
  if (await rodadaEmAndamento()) throw new ErroSafira('EM_ANDAMENTO', 'A Safira já está pesquisando. Aguarde terminar e chame de novo.')
  const { equipamentos, ultimaProposta, marcas } = await carregarSelecao()
  const alvos = escolherAlvos(equipamentos, ultimaProposta, { ids, limite })
  const porId = new Map(equipamentos.map((e) => [String(e._id), e]))
  const escolhidos = new Set(alvos.map((a) => String(a.equipamento._id)))
  // Marca escrita diferente em cadastro que não vai ser pesquisado: proposta só de marca, na hora.
  const soMarca = await proporMarcas({ equipamentos, ultimaProposta, marcas, fora: escolhidos, ids })
  const comMarca = new Set(soMarca.map(String))
  const ignorados = (ids ?? []).map(String).filter((id) => !escolhidos.has(id)).map((id) => ({
    id, rotulo: rotuloEq(porId.get(id)),
    motivo: comMarca.has(id) ? 'só a marca precisa de ajuste (proposta na fila)'
      : (motivoDeFora(porId.get(id), ultimaProposta.get(id)) ?? 'pesquisado há pouco'),
  }))
  const resumoAlvos = alvos.map((a) => ({ id: String(a.equipamento._id), rotulo: rotuloEq(a.equipamento) }))
  if (!alvos.length) return { rodada: null, alvos: [], ignorados, marcas: soMarca.length }
  const execucao = await SafiraExecucao.create({ gatilho, disparada_por: por, alvos: alvos.length })
  executarRodada(execucao._id, { alvos, marcas, deps }).catch((e) => console.error('[safira] rodada falhou:', e?.message))
  return { rodada: execucao.toObject(), alvos: resumoAlvos, ignorados, marcas: soMarca.length }
}

const ABERTA = new Set([STATUS_PROPOSTA.PENDENTE, STATUS_PROPOSTA.ESCOLHER_MODELO])

/** Cria as propostas só de marca; devolve os ids atendidos. */
async function proporMarcas({ equipamentos, ultimaProposta, marcas, fora, ids }) {
  const pedidos = ids ? new Set(ids.map(String)) : null
  const feitos = []
  for (const eq of equipamentos) {
    const id = String(eq._id)
    const m = marcas.get(id)
    if (!m || fora.has(id) || (pedidos && !pedidos.has(id)) || ABERTA.has(ultimaProposta.get(id)?.status)) continue
    await SafiraProposta.create(propostaDeMarca(eq, m.canonica, m.grafias))
    feitos.push(id)
  }
  return feitos
}

/** Corpo da rodada (exportado para os checks; em produção roda em segundo plano). */
export async function executarRodada(execucaoId, { ids = null, limite = LIMITE_POR_RODADA, alvos = null, marcas = null, deps = {} } = {}) {
  const buscar = deps.buscarFicha ?? buscarFicha
  const extrair = deps.extrair ?? extrairPadrao
  try {
    if (!alvos || !marcas) {
      const sel = await carregarSelecao()
      alvos ??= escolherAlvos(sel.equipamentos, sel.ultimaProposta, { ids, limite })
      marcas ??= sel.marcas
    }
    await SafiraExecucao.updateOne({ _id: execucaoId }, { $set: { alvos: alvos.length } })

    const feitas = []
    for (const alvo of alvos) {
      // Documento completo só agora (PDF guardado em base64 pesa; não vem na seleção).
      const equipamento = (await Equipamento.findById(alvo.equipamento._id).lean()) ?? alvo.equipamento
      const proposta = comMarcaCerta(await pesquisar(equipamento, alvo, { buscar, extrair }),
        equipamento, marcas.get(String(equipamento._id))?.canonica)
      await SafiraProposta.create({ ...proposta, execucao_id: execucaoId })
      feitas.push(proposta)
      await SafiraExecucao.updateOne({ _id: execucaoId }, { $inc: { processados: 1 }, $set: { resumo: resumir(feitas) } })
      // Cota gratuita do Gemini é por minuto: um intervalo entre equipamentos evita o 429.
      if (deps.intervaloMs !== 0) await new Promise((r) => setTimeout(r, deps.intervaloMs ?? INTERVALO_MS))
    }
    await SafiraExecucao.updateOne({ _id: execucaoId }, {
      $set: { status: STATUS_EXECUCAO.CONCLUIDA, terminada_em: new Date(), resumo: resumir(feitas) },
    })
  } catch (e) {
    await SafiraExecucao.updateOne({ _id: execucaoId }, {
      $set: { status: STATUS_EXECUCAO.FALHOU, terminada_em: new Date(), erro: String(e?.message ?? e).slice(0, 500) },
    })
    throw e
  }
}

/**
 * Um equipamento. Ordem, da mais barata à mais cara:
 *   1. ficha já guardada no cadastro (sem IA, sem rede);
 *   2. PDF/link do cadastro e, se não houver, a busca na web (é o caminho
 *      normal de `buscarFicha`);
 *   3. se o documento do cadastro foi lido mas não traz o campo que falta, web.
 */
async function pesquisar(equipamento, { lacunas, semFabricante = false }, { buscar, extrair }) {
  if (NOME_GENERICO.test(String(equipamento.modelo ?? '').trim())) {
    return propostaDeFalha(equipamento, lacunas, STATUS_PROPOSTA.ESCOLHER_MODELO,
      `O cadastro chama o equipamento de "${equipamento.modelo}", sem o código da série. `
      + 'Nenhuma busca identifica a ficha certa assim: corrija o modelo no cadastro (o código da etiqueta ou da nota) e peça à Safira de novo.')
  }
  const ext = (buf) => extrair(buf, equipamento.tipo)
  try {
    const r = await buscar({ equipamento, extrair: ext })
    const proposta = montarProposta(equipamento, lacunas, r)
    const veioDaWeb = r?.origem === ORIGEM_DOCUMENTO.BUSCA_WEB
    const temNaFicha = (k) => proposta.especificacoes_ficha?.[k] != null
    const resolveu = lacunasCobertas(lacunas, proposta.campos).length > 0
      || (semFabricante && proposta.campos.some((c) => c.key === 'fabricante'))
      || ((lacunas.suspeitos?.length ?? 0) > 0 && lacunas.suspeitos.every((x) => temNaFicha(x.campo)))
    if (veioDaWeb || resolveu) return proposta
    // o documento que já tínhamos não traz o campo → web
  } catch (e) {
    if (!(e instanceof ErroFicha)) return propostaDeFalha(equipamento, lacunas, STATUS_PROPOSTA.ERRO, e?.message)
    // SEM_FICHA aqui já inclui a busca na web; só o PDF do cadastro ilegível justifica outra tentativa.
    if (e.codigo === 'BUSCA_INDISPONIVEL') return propostaDeFalha(equipamento, lacunas, STATUS_PROPOSTA.ERRO, e.message)
    if (e.codigo !== 'EXTRACAO_VAZIA') return propostaDeFalha(equipamento, lacunas, STATUS_PROPOSTA.SEM_FICHA, e.message)
  }
  try {
    const r = await buscar({ equipamento, soWeb: true, extrair: ext })
    return montarProposta(equipamento, lacunas, r)
  } catch (e) {
    const status = e instanceof ErroFicha && e.codigo !== 'BUSCA_INDISPONIVEL' ? STATUS_PROPOSTA.SEM_FICHA : STATUS_PROPOSTA.ERRO
    return propostaDeFalha(equipamento, lacunas, status, e?.message)
  }
}

/** Fila: pendentes e "escolher modelo" primeiro; depois o histórico recente. */
export async function listarPropostas({ status = null, limite = 100 } = {}) {
  const filtro = status ? { status: { $in: String(status).split(',') } } : {}
  return SafiraProposta.find(filtro).sort({ criada_em: -1 }).limit(Math.min(Number(limite) || 100, 500))
    .select('-especificacoes_ficha -ficha').lean()
}

export async function ultimaRodada() {
  return SafiraExecucao.findOne().sort({ iniciada_em: -1 }).lean()
}

/**
 * Aprova os campos escolhidos. Recompara com o cadastro ATUAL (pode ter mudado
 * desde a pesquisa) e grava pelo save() do modelo (recalcula a qualidade).
 * @param {string} id
 * @param {string[]} campos  chaves aprovadas
 */
export async function aprovarProposta(id, campos, por = null) {
  const proposta = await SafiraProposta.findById(id)
  if (!proposta) throw new ErroSafira('NAO_ENCONTRADA', 'Proposta não encontrada.')
  if (proposta.status !== STATUS_PROPOSTA.PENDENTE) throw new ErroSafira('JA_DECIDIDA', 'Esta proposta não está pendente.')
  const escolhidos = new Set((Array.isArray(campos) ? campos : []).map(String))
  if (!escolhidos.size) throw new ErroSafira('SEM_CAMPOS', 'Marque ao menos um campo para aprovar.')

  const equipamento = await Equipamento.findById(proposta.equipamento_id)
  if (!equipamento) throw new ErroSafira('EQUIPAMENTO_SUMIU', 'O equipamento desta proposta não existe mais.')

  const atual = equipamento.especificacoes || {}
  const linhas = compararComFicha(equipamento.tipo, atual, proposta.especificacoes_ficha || {})
    .map((l) => ({ ...l, marcado: escolhidos.has(l.campo.key) && l.situacao !== SITUACAO.CONFERE }))
  const origem = { url: proposta.fonte?.url ?? null, modelo: proposta.fonte?.modelo_ficha ?? null }
  const { especificacoes, fonte } = aplicarFicha(atual, linhas, { ...origem, fonte: 'safira' })

  // Marca e modelo: o valor aprovado é o da proposta, e só se o cadastro não mudou desde a pesquisa.
  for (const c of proposta.campos.filter((x) => CAMPOS_IDENTIDADE[x.key] && escolhidos.has(x.key))) {
    if (String(equipamento[c.key] ?? '') !== String(c.atual ?? '')) continue
    equipamento[c.key] = String(c.proposto).trim().slice(0, 200)
    fonte[c.key] = { fonte: 'safira', url: origem.url, modelo_datasheet: origem.modelo, em: new Date().toISOString() }
  }
  if (!Object.keys(fonte).length) throw new ErroSafira('NADA_A_APLICAR', 'O cadastro já tem esses valores (alguém atualizou depois da pesquisa).')

  equipamento.especificacoes = especificacoes
  equipamento.markModified('especificacoes')
  const fd = { ...(equipamento.fonte_dados && typeof equipamento.fonte_dados === 'object' ? equipamento.fonte_dados : {}) }
  for (const [k, v] of Object.entries(fonte)) fd[k] = { ...v, aprovado_por: por }
  equipamento.fonte_dados = fd
  equipamento.markModified('fonte_dados')
  if (proposta.ficha) {
    const v = validarFichaTexto(proposta.ficha)
    if (v.ok) {
      equipamento.ficha_fabricante = sucederFicha(equipamento.ficha_fabricante, v.ficha)
      equipamento.markModified('ficha_fabricante')
    }
  }
  await equipamento.save()

  proposta.status = STATUS_PROPOSTA.APROVADA
  proposta.decidida_em = new Date()
  proposta.decidida_por = por
  proposta.aplicados = Object.keys(fonte)
  await proposta.save()
  return { aplicados: proposta.aplicados, equipamento_id: String(equipamento._id) }
}

export async function rejeitarProposta(id, por = null) {
  const proposta = await SafiraProposta.findById(id)
  if (!proposta) throw new ErroSafira('NAO_ENCONTRADA', 'Proposta não encontrada.')
  if (![STATUS_PROPOSTA.PENDENTE, STATUS_PROPOSTA.ESCOLHER_MODELO].includes(proposta.status)) {
    throw new ErroSafira('JA_DECIDIDA', 'Esta proposta não está aberta.')
  }
  proposta.status = STATUS_PROPOSTA.REJEITADA
  proposta.decidida_em = new Date()
  proposta.decidida_por = por
  await proposta.save()
  return { ok: true }
}

/**
 * Ids do catálogo usados num projeto (botão Safira do unifilar e da homologação).
 * Item do projeto sem id é casado pelo modelo (mesma sequência de letras e números).
 */
export async function idsDoProjeto(projetoId, empresaId = null) {
  const { ProjetoFV } = await import('../models/ProjetoFV.js')
  const filtro = { _id: projetoId, ...(empresaId ? { empresa_id: empresaId } : {}) }
  const projeto = await ProjetoFV.findOne(filtro).select('equipamentos arranjos').lean()
  if (!projeto) throw new ErroSafira('NAO_ENCONTRADA', 'Projeto não encontrado.')
  const { ids, semId } = equipamentosDoProjeto(projeto)
  const existentes = new Set((await Equipamento.find({ _id: { $in: ids } }).select('_id').lean()).map((e) => String(e._id)))
  if (semId.length) {
    const chaves = new Set(semId.map((x) => chaveModelo(x.modelo)).filter((k) => k.length >= 4))
    const cat = await Equipamento.find({ tipo: { $in: ['modulo', 'inversor'] } }).select('modelo').lean()
    for (const e of cat) if (chaves.has(chaveModelo(e.modelo))) existentes.add(String(e._id))
  }
  return [...existentes]
}
