/**
 * safiraService.js — a Safira em ação (banco + rede).
 *
 * Rodada: escolhe módulos e inversores com campo essencial faltando, procura a
 * ficha do fabricante (cadastro → web: Gemini com Google e Claude com busca),
 * lê o PDF pelo pipeline do catálogo e grava uma PROPOSTA por equipamento.
 * O catálogo só muda em `aprovarProposta`, campo a campo, com a fonte anotada.
 */
import { createHash } from 'node:crypto'
import { Equipamento } from '../models/Equipamento.js'
import { SafiraExecucao, SafiraProposta, STATUS_EXECUCAO, STATUS_PROPOSTA } from '../models/Safira.js'
import {
  escolherAlvos, montarProposta, propostaDeFalha, lacunasCobertas, resumir, motivoDeFora, duvidasDosPares,
  CAMPOS_IDENTIDADE, LIMITE_POR_RODADA, TIPOS_SAFIRA, prioridade,
  alertasDaFicha, propostaNova, comArvoreMppt, valorRevisado, pendenciasDoCadastro, urlDaSerie, propostaDeCorrecao,
} from '../dominio/safira/safira.js'
import { resolverFabricante, acharExistente } from '../dominio/equipamento/loteCatalogo.js'
import { fabricanteAusente } from '../dominio/equipamento/identidade.js'
import { mapaMarcaCerta, comMarcaCerta, propostaDeMarca, equipamentosDoProjeto } from '../dominio/safira/integridade.js'
import { temDadoEletrico } from '../dominio/leitura/leituraVazia.js'
import { ESTADOS_TEMPORARIOS, mensagemDoEstado } from '../dominio/leitura/estadoLeitura.js'
import { chaveModelo, chaveFabricante, versaoLVDiferente } from '../dominio/equipamento/identidade.js'
import { CAMPOS_HISTORICO } from '../dominio/safira/projetoHistorico.js'
import { modulosForaDoCatalogo, escolherModulosNovos, motivosParaRevisar, moduloDaFicha, potenciaForaDaFicha, potenciaDoItem, modeloLimpo } from '../dominio/safira/modulosDosProjetos.js'
import { inversorSemCodigo, chaveDoOrfao } from '../dominio/safira/orfaos.js'
import { vereditoDaProposta } from '../dominio/safira/veredito.js'
import { buscarFicha, ErroFicha } from './fichaFabricanteService.js'
import { lerCota } from './cotaBuscaGemini.js'
import { getGoogleKey } from '../ai/aiKeys.js'
import { perguntarMpptsNaWeb } from './buscaWebFicha.js'
import { confrontarMppts, lerRespostaMppt, alertaDoConfronto } from '../dominio/safira/confrontoMppt.js'
import { sincronizarGruposMppt, validarGruposMppt, gruposDoLegado } from '../equipamentos/inversores/index.js'
import { registrarCaso, registrarDecisaoPlacar } from './leitorAprendizado.js'
import { compararComFicha, aplicarFicha, SITUACAO, CAMPOS_COBERTOS_POR_GRUPOS } from '@fortesolar/fv-shared/equipamentos/comparacao-ficha'
import { validarFichaTexto, sucederFicha, montarFichaTexto } from '../dominio/equipamento/fichaTexto.js'
import { marcaAproximada } from '../dominio/equipamento/fichaAproximada.js'
import { ORIGEM_DOCUMENTO } from '../dominio/equipamento/fichaFabricante.js'

const TRAVA_HORAS = 2
const INTERVALO_MS = 8000
/** Nome sem código de série ("Módulo-590W"): nenhuma busca acha a ficha certa. */
const NOME_GENERICO = /^(m[óo]dulo|painel|placa|inversor)[\s-]*\d+\s*w?p?$/i

/** Busca ou leitura por IA fora do ar: os próximos equipamentos falhariam igual — para a rodada (tenta em 6 h). */
export const PARA_A_RODADA = new Set(['BUSCA_INDISPONIVEL', 'LEITURA_INDISPONIVEL'])

export class ErroSafira extends Error {
  constructor(codigo, mensagem) { super(mensagem); this.codigo = codigo }
}

export async function extrairPadrao(buf, tipo, fabricante = null) {
  const { extrairVariantesDoPdf } = await import('../controllers/datasheetMultiController.js')
  return (await extrairVariantesDoPdf(buf, { tipoEsperado: tipo, fabricante })).r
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

/** Quem assina o cadastro que nasceu sem o operador. */
export const POR_AUTOMATICO = 'Safira (automático)'

const TENTOU = [STATUS_PROPOSTA.SEM_FICHA, STATUS_PROPOSTA.ERRO]
/** Acumuladores da última proposta; `tentativas` = buscas sem resultado nos últimos 30 dias (espera crescente). */
const ULTIMA = () => ({
  status: { $first: '$status' }, criada_em: { $first: '$criada_em' }, decidida_em: { $first: '$decidida_em' },
  mensagem: { $first: '$mensagem' }, buscadores: { $first: '$fonte.buscadores' }, modelo: { $first: '$modelo' },
  equipamento_id: { $first: '$equipamento_id' }, opcoes: { $first: '$fonte.opcoes.modelo' },
  tentativas: { $sum: { $cond: [{ $and: [{ $in: ['$status', TENTOU] }, { $gte: ['$criada_em', new Date(Date.now() - 30 * 86400000)] }] }, 1, 0] } },
})

/** Última proposta de cada equipamento de projeto fora do catálogo: Map(chave_projeto → proposta). */
export async function ultimasDosProjetos() {
  const ultimas = await SafiraProposta.aggregate([
    { $match: { 'fonte.chave_projeto': { $type: 'string' } } },
    { $sort: { criada_em: -1 } },
    { $group: { _id: '$fonte.chave_projeto', ...ULTIMA() } },
  ])
  return new Map(ultimas.map((u) => [u._id, u]))
}

/**
 * Módulos usados em projeto e ausentes do catálogo (2026-12-21), já sem os que
 * esperam. O vínculo com o projeto fica em `fonte.chave_projeto` da proposta.
 */
export async function modulosDosProjetos(equipamentos, { todos = false } = {}) {
  const { ProjetoFV } = await import('../models/ProjetoFV.js')
  const projetos = await ProjetoFV.find({ excluido: { $ne: true } })
    .select({ 'equipamentos.paineis': 1, 'arranjos.paineis': 1, ...CAMPOS_HISTORICO }).lean()
  const { faltando } = modulosForaDoCatalogo(projetos, equipamentos)
  if (!faltando.length || todos) return faltando
  return escolherModulosNovos(faltando, await ultimasDosProjetos(), { geminiDisponivel: !!getGoogleKey() })
}

/**
 * Inversores (e micros) usados em projeto cujo cadastro não existe e que não têm
 * par no catálogo para "Religar" (2026-12-31): antes a Safira só procurava os
 * módulos; os inversores ficavam em "precisam da ficha" para sempre. Mesma
 * espera dos módulos (chave "inv:<modelo>" em `fonte.chave_projeto`).
 */
export async function inversoresDosProjetos({ deps = {}, todos = false } = {}) {
  const orfaos = await (deps.listarOrfaos ?? (async (o) => (await import('./safiraUnificar.js')).listarOrfaos(o)))({ tipo: 'inversor' })
  const faltando = []
  const vistos = new Set()
  for (const o of orfaos) {
    if (o.sugestao || o.candidatos || !o.modelo) continue
    const chave = `inv:${chaveModelo(o.modelo)}`
    if (chave.length < 6) continue
    // Mesmo modelo em cadastros sumidos diferentes: um alvo, todos os ids (aprovar religa todos).
    if (vistos.has(chave)) { const f = faltando.find((x) => x.chave === chave); f.orfaos.push(o.id); f.usos += o.projetos ?? 1; f.historico &&= !!o.historico; continue }
    vistos.add(chave)
    const kw = Number(o.potencia_w) > 0 ? Number(o.potencia_w) / 1000 : null
    faltando.push({ chave, fabricante: o.marca ?? null, modelo: o.modelo, potencia_kw: kw, usos: o.projetos ?? 1, historico: !!o.historico, orfaos: [o.id].filter(Boolean) })
  }
  if (!faltando.length || todos) return faltando
  const ultimas = [...(await ultimasDosProjetos()).values()]
  // "Escolher modelo" só com opções de outra versão (LV × sem LV, gravada antes
  // de 2026-12-31): não era a ficha deste modelo — pesquisa de novo.
  const valem = ultimas.filter((u) => !(u.status === STATUS_PROPOSTA.ESCOLHER_MODELO && u.opcoes?.length
    && u.opcoes.every((m) => versaoLVDiferente(m, u.modelo))))
  return escolherModulosNovos(faltando, new Map(valem.map((u) => [u._id, u])), { geminiDisponivel: !!getGoogleKey() })
}

/**
 * Pesquisa um inversor de projeto fora do catálogo. Sempre vira PROPOSTA (o
 * operador aprova o cadastro): inversor não nasce sozinho, por segurança.
 */
/**
 * Inversores do catálogo que podem ser o do projeto: mesma marca e potência
 * (±5%). Servem para "Religar" quando o projeto não traz o código do modelo.
 */
export async function candidatosDoCatalogo({ fabricante, potencia_kw: kw }) {
  const k = Number(kw)
  if (!fabricante || !(Number.isFinite(k) && k > 0)) return []
  const marca = chaveFabricante(fabricante)
  const lista = await Equipamento.find({ tipo: 'inversor', ativo: { $ne: false } })
    .select('fabricante modelo especificacoes.potencia_kw utilizavel_em_projeto').lean()
  return lista.filter((e) => chaveFabricante(e.fabricante) === marca && Math.abs(Number(e.especificacoes?.potencia_kw) - k) <= k * 0.05)
    .slice(0, 12)
    .map((e) => ({ _id: String(e._id), fabricante: e.fabricante, modelo: e.modelo, potencia_kw: e.especificacoes.potencia_kw, utilizavel: !!e.utilizavel_em_projeto }))
}

export async function pesquisarNovoInversor(inv, { buscar, extrair, deps = {} }) {
  const equipamento = { tipo: 'inversor', fabricante: inv.fabricante, modelo: inv.modelo, especificacoes: inv.potencia_kw ? { potencia_kw: inv.potencia_kw } : {} }
  const vinculo = { chave_projeto: inv.chave, usos: inv.usos, orfaos: inv.orfaos ?? [], potencia_kw: inv.potencia_kw ?? null, ...(inv.modelo_projeto ? { modelo_projeto: inv.modelo_projeto } : {}) }
  const semCodigo = inversorSemCodigo(inv.fabricante, inv.modelo)
  if (semCodigo && !inv.comFicha) {
    // Sem código não há busca possível: oferece os do catálogo da mesma marca e
    // potência (religar) e deixa digitar o modelo certo para pesquisar.
    const catalogo = await candidatosDoCatalogo(inv).catch(() => [])
    return { ...propostaDeFalha(equipamento, {}, STATUS_PROPOSTA.ESCOLHER_MODELO,
      `O projeto chama o inversor de "${[inv.fabricante, inv.modelo].filter(Boolean).join(' ')}", sem o código do modelo. `
      + (catalogo.length ? 'Escolha abaixo o do catálogo (mesma marca e potência) ou digite' : 'Digite abaixo')
      + ' o código da etiqueta ou da nota para a Safira pesquisar.'), novo: true, fonte: { ...vinculo, catalogo } }
  }
  let r
  try {
    r = await buscar({ equipamento, soWeb: true, extrair: (buf) => extrair(buf, 'inversor', inv.fabricante) })
  } catch (e) {
    const semBusca = e instanceof ErroFicha && PARA_A_RODADA.has(e.codigo)
    const status = e instanceof ErroFicha && !semBusca ? STATUS_PROPOSTA.SEM_FICHA : STATUS_PROPOSTA.ERRO
    return { ...propostaDeFalha(equipamento, {}, status, e?.message, e?.codigo ?? null), novo: true, fonte: vinculo, _semBusca: semBusca }
  }
  // Outra potência = outro inversor ("50K" está contido em "S5-GC150K"): o operador escolhe.
  const kwFicha = Number(r?.especificacoes?.potencia_kw)
  const kwProjeto = Number(inv.potencia_kw)
  const mesmoNome = !!r?.modelo_ficha && chaveModelo(r.modelo_ficha) === chaveModelo(inv.modelo)
  const outraPotencia = kwFicha > 0 && kwProjeto > 0 && Math.abs(kwFicha - kwProjeto) > kwProjeto * 0.05
  if (outraPotencia && !mesmoNome && (semCodigo || r.itens?.length > 1)) {
    r = { ...r, especificacoes: null, ficha: null, modelo_ficha: null, motivo: `A ficha traz ${r.modelo_ficha} com ${kwFicha} kW e o projeto usa ${kwProjeto} kW. Escolha qual é o modelo.`,
      itens: r.itens?.length ? r.itens : [{ modelo: r.modelo_ficha, fabricante: r.fabricante_ficha ?? null, especificacoes: r.especificacoes }] }
  }
  // Nome só com a potência: o cadastro nasce com o código da ficha.
  if (r?.modelo_ficha && (semCodigo || mesmoNome)) equipamento.modelo = r.modelo_ficha
  if (inv.comFicha && fabricanteAusente(equipamento.fabricante)) equipamento.fabricante = r?.fabricante_ficha ?? null
  const proposta = propostaNova({ ...equipamento, especificacoes: r?.especificacoes ?? {} }, {
    fonte: { origem: r?.origem ?? null, url: r?.url ?? null, buscadores: r?.buscadores ?? null, modelo_ficha: r?.modelo_ficha ?? null, fabricante_ficha: r?.fabricante_ficha ?? null, ...vinculo },
    ficha: r?.ficha ?? null, variantes: r?.variantes ?? [],
    alertas: r?.especificacoes ? alertasDaFicha('inversor', r.especificacoes, r?.texto ?? '') : [],
  })
  if (!r?.especificacoes && r?.itens?.length) { proposta.fonte.opcoes = r.itens; proposta.mensagem = r.motivo ?? proposta.mensagem }
  if (outraPotencia && r.especificacoes) proposta.alertas.push(`o projeto usa ${kwProjeto} kW e a ficha diz ${kwFicha} kW`)
  if (r?.especificacoes && semCodigo) proposta.alertas.push(`o projeto chama de "${inv.modelo}"; a ficha, de "${r.modelo_ficha}". Confira antes de aprovar`)
  await conferirMpptsNaWeb(equipamento, proposta, deps)
  return proposta
}

/** Pesquisa um módulo de projeto; cadastra sozinha só o que se prova, o resto vira proposta. */
export async function pesquisarNovo(modulo, { buscar, extrair }) {
  const equipamento = {
    tipo: 'modulo', fabricante: modulo.fabricante, modelo: modulo.modelo,
    especificacoes: modulo.potencia_wp ? { potencia_wp: modulo.potencia_wp } : {},
  }
  const vinculo = { chave_projeto: modulo.chave, usos: modulo.usos, ...(modulo.orfaos?.length ? { orfaos: modulo.orfaos } : {}) }
  let r
  try {
    r = await buscar({ equipamento, soWeb: true, extrair: (buf) => extrair(buf, 'modulo', modulo.fabricante) })
  } catch (e) {
    const semBusca = e instanceof ErroFicha && PARA_A_RODADA.has(e.codigo)
    const status = e instanceof ErroFicha && !semBusca ? STATUS_PROPOSTA.SEM_FICHA : STATUS_PROPOSTA.ERRO
    return {
      proposta: { ...propostaDeFalha(equipamento, {}, status, e?.message, e?.codigo ?? null), novo: true, fonte: vinculo },
      semBusca, automatico: false,
    }
  }
  // Mesmo código com outra pontuação: fica a grafia do fabricante.
  // Projeto sem o código ("Módulo-590W") e ficha anexada pelo operador: nasce com o nome da ficha.
  if (r?.modelo_ficha && (modulo.semCodigo || chaveModelo(r.modelo_ficha) === chaveModelo(modulo.modelo))) equipamento.modelo = r.modelo_ficha
  if (modulo.semCodigo && fabricanteAusente(equipamento.fabricante)) equipamento.fabricante = r?.fabricante_ficha ?? null
  const proposta = propostaNova({ ...equipamento, especificacoes: r?.especificacoes ?? {} }, {
    fonte: {
      origem: r?.origem ?? null, url: r?.url ?? null, buscadores: r?.buscadores ?? null,
      modelo_ficha: r?.modelo_ficha ?? null, fabricante_ficha: r?.fabricante_ficha ?? null, ...vinculo,
    },
    ficha: r?.ficha ?? null, variantes: r?.variantes ?? [],
  })
  const itens = r?.itens ?? []
  // Só o nome difere e a potência do projeto aparece uma única vez na ficha: já
  // deixa os dados à vista, com o aviso do nome — sem obrigar a escolher de uma lista de um.
  if (!r?.especificacoes && modulo.potencia_wp) {
    const daPotencia = itens.filter((i) => Math.abs(Number(i.especificacoes?.potencia_wp) - modulo.potencia_wp) <= 0.5)
    if (daPotencia.length === 1) {
      const [i] = daPotencia
      const lido = { ...r, modelo_ficha: i.modelo, fabricante_ficha: i.fabricante, especificacoes: i.especificacoes }
      const ficha = montarFichaTexto({
        fabricante: i.fabricante || modulo.fabricante, modelo: i.modelo, especificacoes: i.especificacoes, variantes: r.variantes,
        fonte: { origem: r.origem, url: r.url, lido_em: new Date().toISOString() },
      })
      if (modulo.semCodigo) { equipamento.modelo = i.modelo; if (fabricanteAusente(equipamento.fabricante)) equipamento.fabricante = i.fabricante ?? null }
      const p = propostaNova({ ...equipamento, especificacoes: i.especificacoes }, { fonte: { ...proposta.fonte, modelo_ficha: i.modelo, fabricante_ficha: i.fabricante }, ficha, variantes: r.variantes ?? [] })
      const catalogo = await Equipamento.find({ tipo: 'modulo' }).select('tipo ativo especificacoes').lean()
      const motivos = motivosParaRevisar(modulo, lido, p, catalogo)
      // O leitor não teve certeza do modelo: sempre confirma com o operador.
      return { proposta: { ...p, alertas: motivos.length ? motivos : [`a ficha chama o modelo de "${i.modelo}"`] }, itens, semBusca: false, automatico: false }
    }
  }
  if (!r?.especificacoes) {
    const fora = potenciaForaDaFicha(modulo, itens)
    return {
      proposta: {
        ...proposta, mensagem: fora ?? r?.motivo ?? proposta.mensagem,
        ...(fora ? { status: STATUS_PROPOSTA.SEM_FICHA } : { fonte: { ...proposta.fonte, opcoes: itens } }),
      },
      itens, semBusca: false, automatico: false,
    }
  }
  const catalogo = await Equipamento.find({ tipo: 'modulo' }).select('tipo ativo especificacoes').lean()
  const motivos = motivosParaRevisar(modulo, r, proposta, catalogo)
  return { proposta: { ...proposta, alertas: motivos }, itens, semBusca: false, automatico: proposta.status === STATUS_PROPOSTA.PENDENTE && !motivos.length }
}

/** Grava a proposta do módulo novo e, se provada, cria o cadastro na hora. */
async function gravarNovo({ proposta, automatico }, execucaoId) {
  const doc = await SafiraProposta.create({ ...proposta, execucao_id: execucaoId })
  if (!automatico) return doc._id
  try {
    await aprovarProposta(doc._id, doc.campos.map((c) => c.key), POR_AUTOMATICO)
    proposta.status = STATUS_PROPOSTA.APROVADA
  } catch (e) {
    // Não cadastrou (ex.: alguém criou o mesmo modelo agora): fica na fila com o motivo.
    await SafiraProposta.updateOne({ _id: doc._id }, { $push: { alertas: `Não cadastrei sozinha: ${e?.message ?? e}` } })
  }
  return doc._id
}

/** Catálogo (sem os PDFs em base64) + última proposta de cada equipamento. */
async function carregarSelecao() {
  const equipamentos = await Equipamento.find({ tipo: { $in: [...TIPOS_SAFIRA] } })
    .select('tipo fabricante modelo ativo especificacoes qualidade.alertas fonte_dados ficha_fabricante.especificacoes').lean()
  const ultimas = await SafiraProposta.aggregate([
    { $sort: { criada_em: -1 } },
    { $group: { _id: '$equipamento_id', origem: { $first: '$fonte.origem' }, ...ULTIMA() } },
  ])
  return {
    equipamentos, ultimaProposta: new Map(ultimas.map((u) => [String(u._id), u])), marcas: mapaMarcaCerta(equipamentos),
    fichasDeSerie: await fichasDeSerie(),
  }
}

/** Fichas da web já lidas (com a lista de modelos do PDF): servem aos irmãos da mesma série. */
async function fichasDeSerie() {
  const ps = await SafiraProposta.find({
    status: { $in: [STATUS_PROPOSTA.APROVADA, STATUS_PROPOSTA.PENDENTE, STATUS_PROPOSTA.SEM_NOVIDADE] },
    'fonte.url': { $ne: null }, 'variantes.1': { $exists: true },
  }).sort({ criada_em: -1 }).select('tipo fonte.url variantes').limit(500).lean()
  return ps.map((p) => ({ tipo: p.tipo, url: p.fonte.url, variantes: p.variantes }))
}

const rotuloEq = (eq) => [eq?.fabricante, eq?.modelo].filter(Boolean).join(' ') || null

/**
 * Abre uma rodada e devolve logo (com quem vai ser pesquisado e, num pedido
 * explícito, por que os outros ficaram de fora); o trabalho segue em segundo plano.
 * @param {{ gatilho: 'manual'|'agendada', por?: string, ids?: string[], limite?: number,
 *   faltantes?: { tipo: 'modulo'|'inversor', ids?: string[] } }} p
 *   `faltantes`: só os equipamentos de projeto sem cadastro (todos ou estes), sem esperar o prazo.
 */
export async function iniciarRodada({ gatilho, por = null, ids = null, faltantes = null, limite = LIMITE_POR_RODADA, deps = {} }) {
  if (await rodadaEmAndamento()) throw new ErroSafira('EM_ANDAMENTO', 'A Safira já está pesquisando. Aguarde terminar e chame de novo.')
  const { equipamentos, ultimaProposta, marcas, fichasDeSerie: fichas } = await carregarSelecao()
  if (faltantes) {
    const { alvosFaltantes } = await import('./safiraFaltantes.js')
    const { alvos, ignorados } = await alvosFaltantes({ ...faltantes, equipamentos, deps })
    const resumo = alvos.map((a) => ({ id: null, rotulo: rotuloEq(a.novo ?? a.novoInversor) }))
    if (!alvos.length) return { rodada: null, alvos: [], ignorados, marcas: 0 }
    const execucao = await SafiraExecucao.create({ gatilho, disparada_por: por, alvos: alvos.length })
    executarRodada(execucao._id, { alvos, marcas, fichas, deps }).catch((e) => console.error('[safira] rodada falhou:', e?.message))
    return { rodada: execucao.toObject(), alvos: resumo, ignorados, marcas: 0 }
  }
  // Inversor de sistema que não existe na região só entra com folga na cota grátis de busca (2026-12-31).
  const { folgaParaBaixaPrioridade: folgaNaCota } = await (deps.lerCota ?? lerCota)()
  let alvos = escolherAlvos(equipamentos, ultimaProposta, { ids, limite, fichasDeSerie: fichas, folgaNaCota, geminiDisponivel: !!getGoogleKey() })
  if (!ids?.length) {
    // O que trava cálculo primeiro; depois os módulos dos projetos; por último, dado complementar
    // e, no fim, os inversores fora da rede da região.
    const novos = (await modulosDosProjetos(equipamentos)).map((modulo) => ({ novo: modulo }))
    // Inversores dos projetos fora do catálogo (2026-12-31): projeto parado sem eles.
    const invs = (await inversoresDosProjetos({ deps })).map((inv) => ({ novoInversor: inv }))
    const travam = alvos.filter((a) => prioridade(a) === 0 && !a.foraDaRegiao)
    // Vaga garantida (2027-01-01): até 2/3 da rodada para o que os projetos usam e o catálogo
    // não tem — antes, 15 cadastros incompletos sem ficha na web tomavam todas as rodadas.
    // Projeto atual antes do arquivo do SolarMarket, que só enriquece o catálogo.
    const doArquivo = (a) => Number(!!(a.novo ?? a.novoInversor).historico)
    const projetos = [...invs, ...novos].sort((a, b) => doArquivo(a) - doArquivo(b))
    const antes = Math.max(0, limite - Math.min(projetos.length, Math.ceil((limite * 2) / 3)))
    alvos = [...travam.slice(0, antes), ...projetos, ...travam.slice(antes), ...alvos.filter((a) => !travam.includes(a))].slice(0, Math.max(0, limite))
  }
  const porId = new Map(equipamentos.map((e) => [String(e._id), e]))
  const escolhidos = new Set(alvos.filter((a) => a.equipamento).map((a) => String(a.equipamento._id)))
  // Marca escrita diferente em cadastro que não vai ser pesquisado: proposta só de marca, na hora.
  const soMarca = await proporMarcas({ equipamentos, ultimaProposta, marcas, fora: escolhidos, ids })
  const comMarca = new Set(soMarca.map(String))
  const ignorados = (ids ?? []).map(String).filter((id) => !escolhidos.has(id)).map((id) => ({
    id, rotulo: rotuloEq(porId.get(id)),
    motivo: comMarca.has(id) ? 'só a marca precisa de ajuste (proposta na fila)'
      : (motivoDeFora(porId.get(id), ultimaProposta.get(id)) ?? 'pesquisado há pouco'),
  }))
  const resumoAlvos = alvos.map((a) => ({ id: a.equipamento ? String(a.equipamento._id) : null, rotulo: rotuloEq(a.novo ?? a.novoInversor ?? a.equipamento) }))
  if (!alvos.length) return { rodada: null, alvos: [], ignorados, marcas: soMarca.length }
  const execucao = await SafiraExecucao.create({ gatilho, disparada_por: por, alvos: alvos.length })
  executarRodada(execucao._id, { alvos, marcas, fichas, deps }).catch((e) => console.error('[safira] rodada falhou:', e?.message))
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
export async function executarRodada(execucaoId, { ids = null, limite = LIMITE_POR_RODADA, alvos = null, marcas = null, fichas = null, deps = {} } = {}) {
  const buscar = deps.buscarFicha ?? buscarFicha
  const extrair = deps.extrair ?? extrairPadrao
  try {
    if (!alvos || !marcas || !fichas) {
      const sel = await carregarSelecao()
      const { folgaParaBaixaPrioridade: folgaNaCota } = await (deps.lerCota ?? lerCota)()
      alvos ??= escolherAlvos(sel.equipamentos, sel.ultimaProposta, { ids, limite, fichasDeSerie: sel.fichasDeSerie, folgaNaCota, geminiDisponivel: !!getGoogleKey() })
      marcas ??= sel.marcas
      fichas ??= sel.fichasDeSerie
    }
    await SafiraExecucao.updateOne({ _id: execucaoId }, { $set: { alvos: alvos.length } })

    const feitas = []
    let semBusca = null
    // Busca fora do ar para a rodada na hora. Leitura fora do ar só na 2ª seguida: uma ficha
    // que a IA não consegue ler não pode travar a fila inteira (2027-01-01).
    let semLeitura = 0
    const parar = (falhou, p) => {
      if (!falhou) { semLeitura = 0; return }
      if (p.codigo === 'LEITURA_INDISPONIVEL' && ++semLeitura < 2) return
      semBusca = p.mensagem
    }
    const daFamilia = new Set()   // módulos resolvidos pela ficha de um irmão nesta rodada
    for (const alvo of alvos) {
      if (alvo.novo && daFamilia.has(alvo.novo.chave)) continue
      if (alvo.novoInversor) {
        if (semBusca) continue
        const { _semBusca, ...proposta } = await pesquisarNovoInversor(alvo.novoInversor, { buscar, extrair, deps })
        await SafiraProposta.create({ ...proposta, execucao_id: execucaoId })
        feitas.push(proposta)
        parar(_semBusca, proposta)
        await SafiraExecucao.updateOne({ _id: execucaoId }, { $inc: { processados: 1 }, $set: { resumo: resumir(feitas) } })
        if (deps.intervaloMs !== 0) await new Promise((r) => setTimeout(r, deps.intervaloMs ?? INTERVALO_MS))
        continue
      }
      // Busca na web sem cota: os que dependem dela ficam para a próxima rodada
      // (sem gravar "erro" em cada um); correção interna segue, não usa busca.
      if (semBusca && !alvo.correcoes?.length) continue
      if (alvo.novo) {
        const achado = await pesquisarNovo(alvo.novo, { buscar, extrair })
        await gravarNovo(achado, execucaoId)
        feitas.push(achado.proposta)
        // A mesma ficha costuma trazer outras potências que os projetos usam.
        if (achado.itens?.length > 1 && achado.proposta.fonte?.url) {
          const irmaos = await fichaDosProjetos({ itens: achado.itens, menos: alvo.novo.chave, url: achado.proposta.fonte.url, origem: ORIGEM_DOCUMENTO.BUSCA_WEB, execucaoId })
          for (const p of irmaos) { daFamilia.add(p.fonte.chave_projeto); feitas.push(p) }
        }
        parar(achado.semBusca, achado.proposta)
        await SafiraExecucao.updateOne({ _id: execucaoId }, { $inc: { processados: 1 }, $set: { resumo: resumir(feitas) } })
        if (deps.intervaloMs !== 0) await new Promise((r) => setTimeout(r, deps.intervaloMs ?? INTERVALO_MS))
        continue
      }
      // Documento completo só agora (PDF guardado em base64 pesa; não vem na seleção).
      const equipamento = (await Equipamento.findById(alvo.equipamento._id).lean()) ?? alvo.equipamento
      const { _semBusca, ...bruta } = await pesquisar(equipamento, alvo, { buscar, extrair, fichas })
      const proposta = comMarcaCerta(bruta, equipamento, marcas.get(String(equipamento._id))?.canonica)
      await conferirMpptsNaWeb(equipamento, proposta, deps)
      await SafiraProposta.create({ ...proposta, execucao_id: execucaoId })
      feitas.push(proposta)
      if (proposta.fonte?.origem !== 'correcao_interna') parar(_semBusca, proposta)
      await SafiraExecucao.updateOne({ _id: execucaoId }, { $inc: { processados: 1 }, $set: { resumo: resumir(feitas) } })
      // Cota gratuita do Gemini é por minuto: um intervalo entre equipamentos evita o 429.
      if (proposta.fonte?.origem !== 'correcao_interna' && deps.intervaloMs !== 0) await new Promise((r) => setTimeout(r, deps.intervaloMs ?? INTERVALO_MS))
    }
    const parados = semBusca ? Math.max(0, alvos.length - feitas.length) : 0
    await SafiraExecucao.updateOne({ _id: execucaoId }, {
      $set: {
        status: STATUS_EXECUCAO.CONCLUIDA, terminada_em: new Date(), resumo: resumir(feitas),
        ...(parados ? { erro: `Parou a busca: ${semBusca} ${parados} equipamento(s) ficaram para a próxima rodada.`.slice(0, 500) } : {}),
      },
    })
    // Aprova os verdes (se ligado e medido) e avisa no sino o que sobrou.
    await (deps.aposRodada ?? (await import('./safiraAutomatico.js')).aposRodada)(feitas)
  } catch (e) {
    await SafiraExecucao.updateOne({ _id: execucaoId }, {
      $set: { status: STATUS_EXECUCAO.FALHOU, terminada_em: new Date(), erro: String(e?.message ?? e).slice(0, 500) },
    })
    throw e
  }
}

/**
 * Segunda fonte para os MPPTs (2026-12-31): depois de ler a ficha do inversor,
 * pergunta à busca web, sem mostrar a leitura, e compara (fabricante, ou 2+
 * distribuidores que não destoem dos parecidos do catálogo). Nunca corrige:
 * divergência vira alerta e, se a ficha só confirmava o cadastro, a proposta
 * volta para a fila de decisão. Sem chave, sem cota ou sem grupos: não pergunta.
 * Muta `proposta` (confronto_mppt, alertas, status).
 */
async function conferirMpptsNaWeb(equipamento, proposta, deps = {}) {
  if (equipamento?.tipo !== 'inversor' || proposta?.fonte?.origem === 'correcao_interna') return
  if (![STATUS_PROPOSTA.PENDENTE, STATUS_PROPOSTA.SEM_NOVIDADE].includes(proposta.status)) return
  const c = await confrontoDoInversor(equipamento, proposta.especificacoes_ficha, deps)
  if (!c) return
  proposta.confronto_mppt = { ...c, em: new Date() }
  const alerta = alertaDoConfronto(c)
  if (!alerta) return
  proposta.alertas = [...(proposta.alertas ?? []), alerta]
  if (proposta.status === STATUS_PROPOSTA.SEM_NOVIDADE) {
    proposta.status = STATUS_PROPOSTA.PENDENTE
    proposta.mensagem = 'A ficha confirma o cadastro, mas a conferência na web diverge nos MPPTs. Confira no PDF; se o cadastro estiver errado, corrija nele e rejeite esta proposta.'
  }
}

/** Tabela de MPPTs das especificações (ou montada dos campos antigos); null = não há. */
export function gruposDoInversor(equipamento, esp = equipamento?.especificacoes) {
  if (!esp) return null
  const g = Array.isArray(esp.grupos_mppt) ? esp.grupos_mppt : sincronizarGruposMppt(esp, { fabricante: equipamento.fabricante, modelo: equipamento.modelo }).especificacoes?.grupos_mppt
  return Array.isArray(g) && g.length ? g : null
}

/** Compara a tabela de MPPTs com o que a web diz; null = nada a comparar ou a busca não respondeu. */
export async function confrontoDoInversor(equipamento, esp, deps = {}) {
  const ctx = { fabricante: equipamento.fabricante, modelo: equipamento.modelo }
  const grupos = gruposDoInversor(equipamento, esp)
  if (!grupos) return null
  let resp = null
  try { resp = await (deps.perguntarMppts ?? perguntarMpptsNaWeb)(ctx) } catch (e) { console.warn('[safira] confronto web falhou:', e?.message) }
  if (!resp) return null
  // Parecidos do catálogo (mesmo fabricante, potência a ±50 %): referência quando só distribuidores confirmam.
  const kw = Number(esp.potencia_kw ?? equipamento.especificacoes?.potencia_kw)
  let pares = []
  if (Number.isFinite(kw) && kw > 0) {
    const doFabricante = await Equipamento.find({ tipo: 'inversor', fabricante: equipamento.fabricante, ativo: { $ne: false }, ...(equipamento._id ? { _id: { $ne: equipamento._id } } : {}) })
      .select('especificacoes.potencia_kw especificacoes.grupos_mppt').lean()
    pares = doFabricante.filter((e) => { const p = Number(e.especificacoes?.potencia_kw); return p > 0 && Math.abs(p - kw) / kw <= 0.5 && Array.isArray(e.especificacoes?.grupos_mppt) })
      .map((e) => e.especificacoes.grupos_mppt)
  }
  return confrontarMppts(grupos, lerRespostaMppt(resp.texto), { fabricante: equipamento.fabricante, fontes: resp.fontes, pares })
}

/**
 * Um equipamento. Ordem, da mais barata à mais cara:
 *   1. ficha já guardada no cadastro (sem IA, sem rede);
 *   2. PDF/link do cadastro e, se não houver, a busca na web (é o caminho
 *      normal de `buscarFicha`);
 *   3. se o documento do cadastro foi lido mas não traz o campo que falta, web.
 */
async function pesquisar(equipamento, { lacunas, semFabricante = false, correcoes = [] }, { buscar, extrair, fichas = [] }) {
  // O próprio cadastro prova o valor certo (unidade trocada, entradas coladas): sem busca.
  if (correcoes.length) return propostaDeCorrecao(equipamento, lacunas, correcoes)
  if (NOME_GENERICO.test(String(equipamento.modelo ?? '').trim())) {
    return propostaDeFalha(equipamento, lacunas, STATUS_PROPOSTA.ESCOLHER_MODELO,
      `O cadastro chama o equipamento de "${equipamento.modelo}", sem o código da série. `
      + 'Nenhuma busca identifica a ficha certa assim: corrija o modelo no cadastro (o código da etiqueta ou da nota) e peça à Safira de novo.')
  }
  const ext = (buf) => extrair(buf, equipamento.tipo, equipamento.fabricante)
  // 0. ficha da série já achada para um irmão (mesmo PDF lista este modelo).
  const daSerie = urlDaSerie(equipamento, fichas)
  if (daSerie) {
    try {
      const r = await buscar({ equipamento, url: daSerie, extrair: ext })
      if (r?.especificacoes) {
        const proposta = montarProposta(equipamento, lacunas, r)
        proposta.fonte = { ...(proposta.fonte ?? {}), origem: 'ficha_da_serie' }
        return proposta
      }
    } catch { /* link caiu ou não lê: segue o caminho normal */ }
  }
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
    if (PARA_A_RODADA.has(e.codigo)) return { ...propostaDeFalha(equipamento, lacunas, STATUS_PROPOSTA.ERRO, e.message, e.codigo), _semBusca: true }
    if (e.codigo !== 'EXTRACAO_VAZIA') return propostaDeFalha(equipamento, lacunas, STATUS_PROPOSTA.SEM_FICHA, e.message, e.codigo)
  }
  try {
    const r = await buscar({ equipamento, soWeb: true, extrair: ext })
    return montarProposta(equipamento, lacunas, r)
  } catch (e) {
    const indisponivel = e instanceof ErroFicha && PARA_A_RODADA.has(e.codigo)
    const status = e instanceof ErroFicha && !indisponivel ? STATUS_PROPOSTA.SEM_FICHA : STATUS_PROPOSTA.ERRO
    return { ...propostaDeFalha(equipamento, lacunas, status, e?.message, e?.codigo ?? null), ...(indisponivel ? { _semBusca: true } : {}) }
  }
}

/** Fila: pendentes e "escolher modelo" primeiro; depois o histórico recente. */
/**
 * Proposta de cadastro NOVO cujo modelo entrou no catálogo depois (2026-12-31:
 * SOFAR 1100TL-G3 lido em 26/12, cadastrado por outro caminho — "Aprovar"
 * dava "Já existe" e a proposta ficava presa). Vira proposta de completar o
 * cadastro existente, com a mesma leitura da ficha. Devolve true se converteu.
 */
async function converterSeJaExiste(proposta, existentes = null) {
  if (!proposta?.novo || ![STATUS_PROPOSTA.PENDENTE, STATUS_PROPOSTA.ESCOLHER_MODELO].includes(proposta.status)) return false
  const lista = existentes ?? await Equipamento.find({ tipo: proposta.tipo }).select('tipo fabricante modelo').lean()
  const igual = acharExistente({ tipo: proposta.tipo, fabricante: proposta.fabricante, modelo: proposta.modelo }, lista)
  if (!igual) return false
  const eq = await Equipamento.findById(igual._id).lean()
  if (!eq) return false
  const doc = proposta instanceof SafiraProposta ? proposta : await SafiraProposta.findById(proposta._id)
  if (!doc) return false
  const f = doc.fonte ?? {}
  const nova = montarProposta(eq, pendenciasDoCadastro(eq).lacunas, {
    especificacoes: doc.especificacoes_ficha && Object.keys(doc.especificacoes_ficha).length ? doc.especificacoes_ficha : null,
    origem: f.origem ?? null, url: f.url ?? null, modelo_ficha: f.modelo_ficha ?? doc.modelo, fabricante_ficha: f.fabricante_ficha ?? null,
    variantes: doc.variantes ?? [], ficha: doc.ficha ?? null,
  })
  for (const k of ['equipamento_id', 'fabricante', 'modelo', 'status', 'campos', 'confere', 'lacunas', 'mensagem']) {
    if (nova[k] !== undefined) doc[k] = nova[k]
  }
  doc.novo = false
  doc.fonte = { ...f, ...(nova.fonte ?? {}), arquivo: f.arquivo ?? null }
  doc.alertas = [`o catálogo já tem ${eq.fabricante} ${eq.modelo}: esta proposta passou a completar o cadastro existente`, ...(doc.alertas ?? [])]
  doc.markModified('fonte')
  await doc.save()
  return true
}

/** Pendentes lidas antes da árvore de MPPTs: troca os campos soltos pela tabela. */
async function arvoreNasPendentes() {
  const ps = await SafiraProposta.find({ tipo: 'inversor', status: STATUS_PROPOSTA.PENDENTE,
    $and: [{ 'campos.key': { $in: ['strings_por_mppt', ...CAMPOS_COBERTOS_POR_GRUPOS] } }, { 'campos.key': { $ne: 'grupos_mppt' } }] }).select('-ficha').lean()
  for (const p of ps) {
    const eq = p.equipamento_id ? await Equipamento.findById(p.equipamento_id).select('especificacoes').lean() : null
    const n = comArvoreMppt(p, eq?.especificacoes)
    if (n !== p) await SafiraProposta.updateOne({ _id: p._id, status: STATUS_PROPOSTA.PENDENTE }, { $set: { campos: n.campos, especificacoes_ficha: n.especificacoes_ficha, alertas: n.alertas } })
  }
}

export async function listarPropostas({ status = null, limite = 100 } = {}) {
  // Antes de listar: cadastro novo cujo modelo já entrou no catálogo vira "completar".
  const novas = await SafiraProposta.find({ novo: true, status: { $in: [STATUS_PROPOSTA.PENDENTE, STATUS_PROPOSTA.ESCOLHER_MODELO] } })
  if (novas.length) {
    const porTipo = {}
    for (const p of novas) {
      porTipo[p.tipo] ??= await Equipamento.find({ tipo: p.tipo }).select('tipo fabricante modelo').lean()
      await converterSeJaExiste(p, porTipo[p.tipo]).catch((e) => console.warn('Safira: não converteu proposta', String(p._id), e?.message))
    }
  }
  const filtro = status ? { status: { $in: String(status).split(',') } } : {}
  const maximo = Math.min(Number(limite) || 100, 500)
  await arvoreNasPendentes().catch((e) => console.warn('Safira: não montei a árvore de MPPTs', e?.message))
  const ler = (f, n) => SafiraProposta.find(f).sort({ criada_em: -1 }).limit(n).select('-ficha.especificacoes -fonte.opcoes.especificacoes').lean()
  let propostas = await ler(filtro, maximo)
  if (!status) {
    // O que espera decisão nunca sai da lista por causa do histórico (módulos dos projetos, 2026-12-21).
    const abertas = await ler({ status: { $in: [...ABERTA] } }, 500)
    const ja = new Set(abertas.map((p) => String(p._id)))
    propostas = [...abertas, ...propostas.filter((p) => !ja.has(String(p._id)))].sort((a, b) => new Date(b.criada_em) - new Date(a.criada_em))
  }
  // Valor proposto comparado com equipamentos parecidos (só módulos, só pendentes).
  let catalogo = []
  if (propostas.some((p) => p.tipo === 'modulo' && p.status === STATUS_PROPOSTA.PENDENTE)) {
    catalogo = await Equipamento.find({ tipo: 'modulo' }).select('tipo ativo especificacoes').lean()
    for (const p of propostas) if (p.tipo === 'modulo' && p.status === STATUS_PROPOSTA.PENDENTE) p.campos = duvidasDosPares(p, catalogo)
  }
  // Resposta pronta em linguagem simples; a leitura bruta fica no servidor.
  for (const p of propostas) {
    try { p.veredito = vereditoDaProposta(p, { catalogo }) } catch (e) { console.warn('Safira: sem veredito', String(p._id), e?.message); p.veredito = null }
    delete p.especificacoes_ficha
    delete p.ficha
    if (p.antes) { p.desfazer = p.decidida_por === POR_AUTOMATICO && p.status === STATUS_PROPOSTA.APROVADA; delete p.antes }
  }
  return propostas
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
/**
 * Ficha enviada pelo operador (o leitor comum não cadastrou, ou para conferir).
 * Lê pelo MESMO pipeline do cadastro e gera uma proposta por modelo do PDF:
 * modelo já no catálogo → proposta de completar/corrigir; fora → cadastro novo.
 * `soProjetos` (módulos, 2026-12-21): de uma ficha de família, só os modelos usados
 * em projeto e fora do catálogo; o que a ficha comprova é cadastrado na hora.
 * @returns {Promise<{propostas: object[]}>}
 */
export async function propostasPorFicha({ buffer, arquivo = null, tipo = 'inversor', soProjetos = false, origem = 'ficha_enviada', url = null, soNovidade = false, avisos = () => [], deps = {} }) {
  if (!TIPOS_SAFIRA.includes(tipo)) throw new ErroSafira('TIPO_INVALIDO', 'Tipo deve ser módulo, inversor ou bateria.')
  if (!buffer?.length) throw new ErroSafira('SEM_ARQUIVO', 'Envie o PDF da ficha.')
  const ler = deps.extrair ?? (async (buf, t) => {
    const { extrairVariantesDoPdf } = await import('../controllers/datasheetMultiController.js')
    const x = await extrairVariantesDoPdf(buf, { tipoEsperado: t })
    return { r: x.r, texto: x.textoOCR }
  })
  const { r, texto } = await ler(buffer, tipo)
  const itens = (r?.itens ?? []).filter((i) => String(i?.modelo ?? '').trim())
  // IA fora do ar ou sem cota não é "ficha errada": quem enviou só precisa tentar depois.
  if (!itens.length && ESTADOS_TEMPORARIOS.has(r?.estado)) throw new ErroSafira('LEITURA_INDISPONIVEL', mensagemDoEstado(r.estado))
  if (!itens.length) throw new ErroSafira('EXTRACAO_VAZIA', 'A Safira não identificou nenhum modelo nesta ficha. Confira se é a ficha técnica (datasheet) do equipamento.')

  const existentes = await Equipamento.find({ tipo }).select('tipo fabricante modelo').lean()
  if (soProjetos && tipo === 'modulo') return { propostas: await fichaDosProjetos({ itens, arquivo, buffer, texto }) }
  const feitas = []
  const sha256 = createHash('sha256').update(buffer).digest('hex')
  // Projetos que esperam estes modelos: aprovar religa, e o cartão antigo sai da fila.
  const { vinculoDoModelo } = await import('./safiraFaltantes.js')
  const { listarOrfaos } = await import('./safiraUnificar.js')
  // Bateria de projeto é digitada à mão: não há cadastro sumido para religar.
  const orfaos = tipo === 'bateria' ? [] : await listarOrfaos({ tipo }).catch((e) => { console.warn('[safira] projetos sem cadastro não lidos:', e?.message); return [] })
  for (const bruto of itens) {
    const item = { ...bruto, tipo }
    const { fabricante } = resolverFabricante({ ...item, modelo: String(item.modelo).trim() }, existentes)
    const alertas = [...avisos(item), ...alertasDaFicha(tipo, item.especificacoes || {}, texto)]
    const igual = acharExistente({ tipo, fabricante, modelo: String(item.modelo).trim() }, existentes)
    const vinculo = vinculoDoModelo(tipo, { ...item, fabricante }, orfaos)
    const ficha = montarFichaTexto({
      fabricante: item.fabricante || fabricante, modelo: item.modelo, especificacoes: item.especificacoes || {}, variantes: itens.map((v) => v.modelo),
      fonte: { origem: origem === 'ficha_enviada' ? ORIGEM_DOCUMENTO.ENVIADO : origem, url, sha256, tamanho_bytes: buffer.length, lido_em: new Date().toISOString() },
    })
    let proposta
    if (igual) {
      const eq = await Equipamento.findById(igual._id).lean()
      const { lacunas } = pendenciasDoCadastro(eq)
      proposta = montarProposta(eq, lacunas, {
        especificacoes: item.especificacoes || {}, origem, url,
        modelo_ficha: item.modelo, fabricante_ficha: item.fabricante ?? null, ficha,
      })
      proposta.fonte = { ...(proposta.fonte ?? {}), arquivo, ...vinculo }
      proposta.alertas = alertas
    } else {
      proposta = propostaNova({ ...item, fabricante }, { alertas, ficha, variantes: itens.map((v) => v.modelo),
        fonte: { origem, url, arquivo, modelo_ficha: item.modelo ?? null, fabricante_ficha: item.fabricante ?? null, ...vinculo } })
    }
    // Ficha que ninguém enviou (distribuidor): só entra na fila o que traz novidade e não foi visto.
    if (soNovidade && (proposta.status === STATUS_PROPOSTA.SEM_NOVIDADE || await SafiraProposta.exists({ tipo, modelo: proposta.modelo,
      ...(igual ? { equipamento_id: igual._id, status: { $in: [...ABERTA] } } : { novo: true, fabricante: proposta.fabricante, status: { $in: [...ABERTA, STATUS_PROPOSTA.REJEITADA] } }) }))) continue
    const doc = await SafiraProposta.create(proposta)
    const { especificacoes_ficha: _e, ficha: _f, ...leve } = doc.toObject()
    feitas.push(leve)
  }
  return { propostas: feitas }
}

/** Modelos da ficha (enviada ou achada na web) que os projetos usam e o catálogo não tem. */
async function fichaDosProjetos({ itens, arquivo = null, buffer = null, texto = '', url = null, origem = 'ficha_enviada', menos = null, execucaoId = null }) {
  const enviada = origem === 'ficha_enviada'
  const existentes = await Equipamento.find({ tipo: 'modulo' }).select('tipo fabricante modelo').lean()
  const faltando = (await modulosDosProjetos(existentes, { todos: true })).filter((m) => m.chave !== menos)
  const catalogo = await Equipamento.find({ tipo: 'modulo' }).select('tipo ativo especificacoes').lean()
  const sha256 = buffer ? createHash('sha256').update(buffer).digest('hex') : null
  const feitas = []
  for (const item of itens) {
    const i = faltando.indexOf(moduloDaFicha(item, faltando))
    if (i < 0) continue
    const [modulo] = faltando.splice(i, 1)
    // Mesma placa em dois PDFs da pasta: a primeira leitura já está na fila.
    // Ficha da web não passa por cima de nada já proposto ou rejeitado; o PDF do operador, só do próprio envio.
    const naFila = await SafiraProposta.exists(enviada
      ? { 'fonte.chave_projeto': modulo.chave, 'fonte.origem': 'ficha_enviada', status: STATUS_PROPOSTA.PENDENTE }
      : { 'fonte.chave_projeto': modulo.chave, status: { $in: [...ABERTA, STATUS_PROPOSTA.REJEITADA, STATUS_PROPOSTA.APROVADA] } })
    if (naFila) continue
    const especificacoes = item.especificacoes || {}
    if (!temDadoEletrico(especificacoes)) {
      // Cartão vazio na fila não ajuda ninguém: diz a quem enviou.
      if (enviada && itens.length === 1) throw new ErroSafira('EXTRACAO_VAZIA', `Li o nome (${item.modelo}), mas nenhum valor elétrico desta ficha. Tente de novo ou cadastre pela tela de módulos.`)
      continue
    }
    const ficha = montarFichaTexto({
      fabricante: item.fabricante || modulo.fabricante, modelo: item.modelo, especificacoes, variantes: itens.map((v) => v.modelo),
      fonte: { origem: enviada ? ORIGEM_DOCUMENTO.ENVIADO : origem, url, sha256, tamanho_bytes: buffer?.length ?? null, lido_em: new Date().toISOString() },
    })
    const proposta = propostaNova({
      tipo: 'modulo', fabricante: modulo.fabricante, especificacoes,
      modelo: chaveModelo(item.modelo) === chaveModelo(modulo.modelo) ? String(item.modelo).trim() : modulo.modelo,
    }, {
      ficha, variantes: itens.map((v) => v.modelo),
      fonte: {
        origem, url, arquivo, modelo_ficha: item.modelo, fabricante_ficha: item.fabricante ?? null,
        chave_projeto: modulo.chave, usos: modulo.usos,
      },
    })
    // PDF escolhido pelo operador: sem o nome do fabricante no texto, vale o código do modelo.
    const lido = { ...item, modelo_ficha: item.modelo, fabricante_ficha: enviada && fabricanteAusente(item.fabricante) ? modulo.fabricante : item.fabricante, especificacoes }
    const alertas = [...new Set([...motivosParaRevisar(modulo, lido, proposta, catalogo), ...alertasDaFicha('modulo', especificacoes, texto)])]
    const id = await gravarNovo({ proposta: { ...proposta, alertas }, automatico: proposta.status === STATUS_PROPOSTA.PENDENTE && !alertas.length }, execucaoId)
    feitas.push(await SafiraProposta.findById(id).select('-especificacoes_ficha -ficha').lean())
  }
  return feitas
}

/** Valores corrigidos na revisão entram por cima do que a ficha disse (só chaves da proposta). */
const MPPT_SOLTOS = new Set(['strings_por_mppt', ...CAMPOS_COBERTOS_POR_GRUPOS])
function comRevisao(proposta, valores) {
  const base = { ...(proposta.especificacoes_ficha || {}) }
  const chaves = new Set(proposta.campos.map((c) => c.key))
  for (const [k, v] of Object.entries(valores && typeof valores === 'object' ? valores : {})) {
    if (!chaves.has(k) || CAMPOS_IDENTIDADE[k]) continue
    const val = valorRevisado(k, v)
    if (val !== null) base[k] = val
  }
  // Tela aberta antes da árvore manda os campos soltos: remonta a tabela com eles, nunca ignora.
  const soltos = Object.keys(valores && typeof valores === 'object' ? valores : {}).filter((k) => !chaves.has(k) && MPPT_SOLTOS.has(k))
  if (chaves.has('grupos_mppt') && soltos.length && !valores.grupos_mppt) {
    const { grupos_mppt: _g, ...antes } = base
    base.grupos_mppt = gruposDoLegado({ ...antes, ...Object.fromEntries(soltos.map((k) => [k, valorRevisado(k, valores[k])])) }).grupos
  }
  return base
}

/**
 * Aprovado por uma pessoa: os projetos que esperavam este equipamento passam a apontar
 * para o cadastro. Cadastro que nasceu sozinho não mexe em projeto (fica a sugestão "Religar").
 * @returns {Promise<number>} projetos religados
 */
async function religarOsProjetos(proposta, paraId, por) {
  if (por === POR_AUTOMATICO || !proposta.fonte?.chave_projeto) return 0
  const { orfaos } = await vinculoDaProposta(proposta).catch(() => ({ orfaos: [] }))
  if (!orfaos.length) return 0
  const { religar } = await import('./safiraUnificar.js')
  let religados = 0
  for (const de of orfaos) {
    try { religados += (await religar({ deId: de, paraId, simular: false, por })).trocados } catch (e) { console.warn('Safira: não religou', de, e?.message) }
  }
  return religados
}

/** Aprovação de cadastro NOVO: cria o equipamento só com os campos marcados. */
async function aprovarNovo(proposta, escolhidos, { valores, identidade, aproximada }, por) {
  const fabricante = String(identidade?.fabricante ?? proposta.fabricante ?? '').trim().slice(0, 200)
  const modelo = String(identidade?.modelo ?? proposta.modelo ?? '').trim().slice(0, 200)
  if (fabricanteAusente(fabricante)) throw new ErroSafira('SEM_FABRICANTE', 'Informe o fabricante antes de aprovar.')
  if (!modelo) throw new ErroSafira('SEM_MODELO', 'Informe o modelo antes de aprovar.')
  const existentes = await Equipamento.find({ tipo: proposta.tipo }).select('tipo fabricante modelo').lean()
  const ja = acharExistente({ tipo: proposta.tipo, fabricante, modelo }, existentes)
  if (ja) {
    // Entrou no catálogo depois da leitura: vira "completar o cadastro existente" (sem reenviar a ficha).
    if (await converterSeJaExiste(proposta, existentes)) {
      throw new ErroSafira('CONVERTIDA', `${ja.fabricante} ${ja.modelo} já está no catálogo: a proposta virou "completar o cadastro existente". Confira os campos e aprove de novo.`)
    }
    throw new ErroSafira('JA_EXISTE', `Já existe no catálogo: ${ja.fabricante} ${ja.modelo}. Rejeite esta proposta e envie a ficha de novo para completar o cadastro existente.`)
  }

  const linhas = compararComFicha(proposta.tipo, {}, comRevisao(proposta, valores))
    .map((l) => ({ ...l, marcado: escolhidos.has(l.campo.key) }))
  const { especificacoes, fonte } = aplicarFicha({}, linhas, { url: proposta.fonte?.url ?? null, modelo: proposta.fonte?.modelo_ficha ?? modelo, fonte: 'safira' })
  if (!Object.keys(especificacoes).length) throw new ErroSafira('SEM_CAMPOS', 'Marque ao menos um campo técnico para cadastrar.')
  const fd = {}
  for (const [k, v] of Object.entries(fonte)) fd[k] = { ...v, arquivo: proposta.fonte?.arquivo ?? null, aprovado_por: por }
  const url = proposta.fonte?.url ?? null
  const ficha = proposta.ficha ? validarFichaTexto(proposta.ficha) : null
  const novo = new Equipamento({
    ...(url ? { datasheet_url: url } : {}), ...(ficha?.ok ? { ficha_fabricante: ficha.ficha } : {}),
    ...(aproximada === true ? { ficha_aproximada: marcaAproximada({ modeloDaFicha: proposta.fonte?.modelo_ficha, por }) } : {}),
    tipo: proposta.tipo, fabricante, modelo, especificacoes, preco_sugerido: 0, fonte_dados: fd,
    origem: { tipo: 'manual', fonte: url ? `Safira — ${url}`.slice(0, 500) : `Safira — ficha enviada${proposta.fonte?.arquivo ? `: ${proposta.fonte.arquivo}` : ''}`, em: new Date() },
  })
  await novo.save()
  proposta.equipamento_id = novo._id
  proposta.fabricante = fabricante
  proposta.modelo = modelo
  proposta.status = STATUS_PROPOSTA.APROVADA
  proposta.decidida_em = new Date()
  proposta.decidida_por = por
  proposta.aplicados = Object.keys(fonte)
  await proposta.save()
  // Inversor de projeto cujo cadastro sumiu: o novo cadastro passa a responder pelos projetos.
  const religados = await religarOsProjetos(proposta, novo._id, por)
  return { aplicados: proposta.aplicados, equipamento_id: String(novo._id), criado: true, religados }
}

export async function aprovarProposta(id, campos, por = null, { valores = null, identidade = null, aproximada = false } = {}) {
  const proposta = await SafiraProposta.findById(id)
  if (!proposta) throw new ErroSafira('NAO_ENCONTRADA', 'Proposta não encontrada.')
  if (proposta.status !== STATUS_PROPOSTA.PENDENTE) throw new ErroSafira('JA_DECIDIDA', 'Esta proposta não está pendente.')
  const escolhidos = new Set((Array.isArray(campos) ? campos : []).map(String))
  if (!escolhidos.size) throw new ErroSafira('SEM_CAMPOS', 'Marque ao menos um campo para aprovar.')
  if (proposta.campos.some((c) => c.key === 'grupos_mppt') && [...escolhidos].some((k) => MPPT_SOLTOS.has(k))) escolhidos.add('grupos_mppt')
  if (escolhidos.has('grupos_mppt') && !validarGruposMppt(comRevisao(proposta, valores).grupos_mppt).ok) throw new ErroSafira('SEM_CAMPOS', 'Preencha quantas strings tem cada MPPT antes de aprovar.')
  if (proposta.novo) return aprovarNovo(proposta, escolhidos, { valores, identidade, aproximada }, por)

  const equipamento = await Equipamento.findById(proposta.equipamento_id)
  if (!equipamento) throw new ErroSafira('EQUIPAMENTO_SUMIU', 'O equipamento desta proposta não existe mais.')

  const atual = equipamento.especificacoes || {}
  const linhas = compararComFicha(equipamento.tipo, atual, comRevisao(proposta, valores))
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
  if (aproximada === true) {
    equipamento.ficha_aproximada = marcaAproximada({ modeloDaFicha: origem.modelo, por })
    equipamento.markModified('ficha_aproximada')
  }
  await equipamento.save()
  // Etapa 4: ficha com link + valores aprovados por uma pessoa = caso do placar do leitor.
  // Ficha de modelo parecido não é gabarito deste modelo.
  if (proposta.fonte?.url && por !== POR_AUTOMATICO && !equipamento.ficha_aproximada) {
    registrarCaso(equipamento, { url: proposta.fonte.url, sha256: proposta.ficha?.fonte?.sha256 ?? null })
      .catch((e) => console.warn('[safira] caso do placar não registrado:', e?.message))
  }

  proposta.status = STATUS_PROPOSTA.APROVADA
  proposta.decidida_em = new Date()
  proposta.decidida_por = por
  proposta.aplicados = Object.keys(fonte)
  await proposta.save()
  await registrarDecisaoPlacar(proposta, proposta.aplicados).catch((e) => console.warn('[safira] decisão do placar não registrada:', e?.message))
  const religados = await religarOsProjetos(proposta, equipamento._id, por)
  return { aplicados: proposta.aplicados, equipamento_id: String(equipamento._id), religados }
}

/**
 * "A ficha traz N modelos e nenhum corresponde sem dúvida": o operador diz qual é
 * (2026-12-21 — a tela mandava escolher e não tinha onde). A proposta passa a
 * pendente com os dados daquele modelo; o catálogo ainda depende da aprovação.
 */
export async function escolherModelo(id, modelo, { deps = {} } = {}) {
  const proposta = await SafiraProposta.findById(id)
  if (!proposta) throw new ErroSafira('NAO_ENCONTRADA', 'Proposta não encontrada.')
  if (proposta.status !== STATUS_PROPOSTA.ESCOLHER_MODELO) throw new ErroSafira('JA_DECIDIDA', 'Esta proposta não espera escolha de modelo.')
  const alvo = String(modelo ?? '').trim()
  if (!alvo) throw new ErroSafira('SEM_MODELO', 'Escolha um modelo da ficha.')
  const url = proposta.fonte?.url ?? null
  let itens = proposta.fonte?.opcoes ?? []
  if (!itens.length) {
    // Proposta antiga guardava só os nomes: lê o PDF de novo.
    if (!url) throw new ErroSafira('SEM_FICHA', 'Esta proposta não tem ficha para ler. Envie o PDF em "Cadastrar por ficha".')
    const r = await (deps.buscarFicha ?? buscarFicha)({
      equipamento: { tipo: proposta.tipo, fabricante: proposta.fabricante, modelo: proposta.modelo }, url, variante: alvo,
      extrair: (buf) => (deps.extrair ?? extrairPadrao)(buf, proposta.tipo, proposta.fabricante),
    }).catch((e) => { throw new ErroSafira('LEITURA_FALHOU', e?.message ?? 'Não consegui ler a ficha agora. Tente de novo.') })
    itens = r?.itens ?? []
  }
  const item = itens.find((i) => i.modelo === alvo)
  if (!item || !Object.keys(item.especificacoes ?? {}).length) throw new ErroSafira('SEM_MODELO', `A ficha não trouxe os dados de "${alvo}". Envie o PDF em "Cadastrar por ficha".`)

  const { opcoes: _o, ...fonteBase } = proposta.fonte ?? {}
  const fonte = { ...fonteBase, modelo_ficha: item.modelo, fabricante_ficha: item.fabricante ?? null, escolhido_pelo_operador: true }
  const ficha = montarFichaTexto({
    fabricante: item.fabricante || proposta.fabricante, modelo: item.modelo, especificacoes: item.especificacoes,
    variantes: itens.map((v) => v.modelo), fonte: { origem: fonte.origem, url, lido_em: new Date().toISOString() },
  })
  let nova
  if (proposta.novo) {
    const potencia = potenciaDoItem({}, proposta.modelo)
    const wp = Number(item.especificacoes.potencia_wp)
    const outra = proposta.tipo === 'modulo' && potencia && Number.isFinite(wp) && Math.abs(wp - potencia) > 0.5
    // Outra potência = outra placa: entra com o nome da ficha e não responde pelo módulo do projeto.
    if (outra) { delete fonte.chave_projeto; delete fonte.usos; delete fonte.orfaos }
    // "SOLIS 50K" não é código: o cadastro nasce com o nome da ficha.
    const semCodigo = proposta.tipo === 'inversor' ? inversorSemCodigo(proposta.fabricante, proposta.modelo) : proposta.tipo === 'modulo' && !modeloLimpo(proposta.modelo)
    nova = propostaNova({ tipo: proposta.tipo, fabricante: proposta.fabricante, modelo: outra || semCodigo ? item.modelo : proposta.modelo, especificacoes: item.especificacoes }, { fonte, ficha, variantes: proposta.variantes })
    nova.alertas = [
      ...(outra ? [`Você escolheu ${wp} W; o projeto usa ${potencia} W. Será cadastrada como outra placa`]
        : chaveModelo(item.modelo) !== chaveModelo(proposta.modelo) ? [`a ficha chama o modelo de "${item.modelo}"; o projeto, de "${proposta.modelo}". Confira o nome antes de aprovar`] : []),
      ...alertasDaFicha(proposta.tipo, item.especificacoes),
    ]
  } else {
    const eq = await Equipamento.findById(proposta.equipamento_id).lean()
    if (!eq) throw new ErroSafira('EQUIPAMENTO_SUMIU', 'O equipamento desta proposta não existe mais.')
    nova = montarProposta(eq, pendenciasDoCadastro(eq).lacunas, {
      especificacoes: item.especificacoes, origem: fonte.origem, url, modelo_ficha: item.modelo,
      fabricante_ficha: item.fabricante ?? null, variantes: proposta.variantes, ficha,
    })
    nova.fonte = { ...nova.fonte, escolhido_pelo_operador: true }
  }
  for (const k of ['modelo', 'status', 'campos', 'confere', 'especificacoes_ficha', 'ficha', 'fonte', 'lacunas', 'mensagem', 'alertas']) {
    if (nova[k] !== undefined) proposta[k] = nova[k]
  }
  await proposta.save()
  return { status: proposta.status }
}

/**
 * Projetos (cadastros sumidos) por trás de uma proposta de inversor de projeto.
 * Proposta gravada antes de 2026-12-31 não guardava os ids nem a potência:
 * recalcula pela chave.
 */
async function vinculoDaProposta(proposta) {
  const f = proposta.fonte ?? {}
  if (f.orfaos?.length || !f.chave_projeto) return { orfaos: f.orfaos ?? [], potencia_kw: f.potencia_kw ?? null }
  const { listarOrfaos } = await import('./safiraUnificar.js')
  const daChave = (await listarOrfaos({ tipo: proposta.tipo })).filter((o) => chaveDoOrfao(proposta.tipo, o) === f.chave_projeto)
  const w = daChave.map((o) => Number(o.potencia_w)).find((x) => Number.isFinite(x) && x > 0)
  return { orfaos: daChave.map((o) => o.id), potencia_kw: f.potencia_kw ?? (w ? w / 1000 : null) }
}

/** Opções do catálogo (mesma marca e potência) para religar os projetos desta proposta. */
export async function catalogoDaProposta(id) {
  const proposta = await SafiraProposta.findById(id).lean()
  if (!proposta) throw new ErroSafira('NAO_ENCONTRADA', 'Proposta não encontrada.')
  if (proposta.tipo !== 'inversor' || !proposta.novo) return []
  const { potencia_kw } = await vinculoDaProposta(proposta)
  return candidatosDoCatalogo({ fabricante: proposta.fabricante, potencia_kw })
}

const ABERTAS_NOVO = new Set([STATUS_PROPOSTA.ESCOLHER_MODELO, STATUS_PROPOSTA.SEM_FICHA, STATUS_PROPOSTA.ERRO])

/**
 * O operador digita o modelo certo de um equipamento de projeto (2026-12-31:
 * "SOLIS 50K" sem código). Pesquisa esse modelo na hora e troca a proposta pelo
 * resultado, mantendo o vínculo com os projetos (aprovar religa).
 */
export async function pesquisarModeloDigitado(id, modelo, deps = {}) {
  const proposta = await SafiraProposta.findById(id)
  if (!proposta) throw new ErroSafira('NAO_ENCONTRADA', 'Proposta não encontrada.')
  if (!proposta.novo || !['modulo', 'inversor'].includes(proposta.tipo) || !ABERTAS_NOVO.has(proposta.status)) throw new ErroSafira('JA_DECIDIDA', 'Esta proposta não aceita outro modelo.')
  const digitado = String(modelo ?? '').trim().slice(0, 120)
  if (chaveModelo(digitado).length < 4) throw new ErroSafira('SEM_MODELO', 'Digite o código do modelo (como na etiqueta ou na nota).')
  const fonte = { ...(proposta.fonte ?? {}), ...(await vinculoDaProposta(proposta)) }
  const buscar = deps.buscarFicha ?? buscarFicha
  const extrair = deps.extrair ?? extrairPadrao
  let nova
  if (proposta.tipo === 'inversor') {
    const kw = Number(fonte.potencia_kw ?? proposta.especificacoes_ficha?.potencia_kw)
    nova = await pesquisarNovoInversor({
      chave: fonte.chave_projeto ?? null, fabricante: proposta.fabricante, modelo: digitado, usos: fonte.usos ?? null,
      orfaos: fonte.orfaos ?? [], potencia_kw: Number.isFinite(kw) && kw > 0 ? kw : null, modelo_projeto: fonte.modelo_projeto ?? proposta.modelo,
    }, { buscar, extrair, deps })
    delete nova._semBusca
  } else {
    const r = await pesquisarNovo({ chave: fonte.chave_projeto ?? null, fabricante: proposta.fabricante, modelo: digitado, potencia_wp: potenciaDoItem({}, digitado) ?? potenciaDoItem({}, proposta.modelo), usos: fonte.usos ?? null }, { buscar, extrair })
    nova = { ...r.proposta, fonte: { ...r.proposta.fonte, modelo_projeto: fonte.modelo_projeto ?? proposta.modelo } }
  }
  const antes = fonte.modelo_projeto ?? proposta.modelo
  if (chaveModelo(antes) !== chaveModelo(digitado)) {
    nova.alertas = [...(nova.alertas ?? []), `o projeto chama de "${antes}"; você digitou "${digitado}". Aprovar cadastra "${digitado}"${fonte.orfaos?.length ? ' e religa os projetos a ele' : ''}`]
  }
  for (const k of ['modelo', 'status', 'campos', 'confere', 'especificacoes_ficha', 'ficha', 'fonte', 'variantes', 'lacunas', 'mensagem', 'alertas', 'confronto_mppt']) {
    if (nova[k] !== undefined) proposta[k] = nova[k]
  }
  proposta.criada_em = new Date()
  proposta.markModified('fonte')
  await proposta.save()
  return { status: proposta.status, mensagem: proposta.mensagem }
}

/** Religa os projetos desta proposta a um cadastro do catálogo e fecha a proposta. */
export async function religarProposta(id, paraId, por = null) {
  const proposta = await SafiraProposta.findById(id)
  if (!proposta) throw new ErroSafira('NAO_ENCONTRADA', 'Proposta não encontrada.')
  if (!proposta.novo || !ABERTAS_NOVO.has(proposta.status)) throw new ErroSafira('JA_DECIDIDA', 'Esta proposta não está aberta.')
  const { orfaos } = await vinculoDaProposta(proposta)
  if (!orfaos.length) throw new ErroSafira('SEM_PROJETOS', 'Esta proposta não sabe quais projetos religar. Use "Inversores sem cadastro nos projetos".')
  const para = await Equipamento.findById(paraId).select('tipo fabricante modelo').lean()
  if (!para || para.tipo !== proposta.tipo) throw new ErroSafira('NAO_ENCONTRADA', 'O cadastro escolhido não existe.')
  const { religar } = await import('./safiraUnificar.js')
  let trocados = 0
  for (const de of orfaos) {
    try { trocados += (await religar({ deId: de, paraId, simular: false, por })).trocados } catch (e) { if (e?.codigo !== 'NAO_E_ORFAO') throw e }
  }
  proposta.status = STATUS_PROPOSTA.APROVADA
  proposta.equipamento_id = para._id
  proposta.decidida_em = new Date()
  proposta.decidida_por = por
  proposta.mensagem = `Projetos religados a ${para.fabricante} ${para.modelo} (${trocados} projeto(s)).`
  await proposta.save()
  return { trocados, para: { _id: String(para._id), fabricante: para.fabricante, modelo: para.modelo } }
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
  await registrarDecisaoPlacar(proposta, []).catch((e) => console.warn('[safira] decisão do placar não registrada:', e?.message))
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
    const cat = await Equipamento.find({ tipo: { $in: [...TIPOS_SAFIRA] } }).select('modelo').lean()
    for (const e of cat) if (chaves.has(chaveModelo(e.modelo))) existentes.add(String(e._id))
  }
  return [...existentes]
}
