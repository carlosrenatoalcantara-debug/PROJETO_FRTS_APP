/**
 * fichasDistribuidor.js — amplia o catálogo com as fichas da BelEnergy (2027-01-01).
 *
 * Uma leva por vez, só quando alguém manda: a leitura usa IA paga. A primeira é de
 * poucas fichas, para mostrar o custo antes do resto.
 * Modelo novo cuja ficha prova tudo (provaDistribuidor.js) é cadastrado na hora, como
 * o dono do catálogo pediu; com qualquer dúvida, vira proposta na fila. Cadastro que
 * já existe nunca é alterado daqui.
 */
import { createHash } from 'node:crypto'
import { Equipamento } from '../models/Equipamento.js'
import { FichaDistribuidor, LeituraDistribuidor } from '../models/FichaDistribuidor.js'
import { chaveModelo } from '../dominio/equipamento/identidade.js'
import { itensDoProduto, avisosDoSite, ordemDeLeitura, produtosDoEquipamento } from '../dominio/safira/belenus.js'
import { duvidasDaFicha, temTexto } from '../dominio/safira/provaDistribuidor.js'
import { pendenciasDoCadastro, SISTEMA_REDE_REGIAO } from '../dominio/safira/safira.js'
import { ESTADOS_TEMPORARIOS } from '../dominio/leitura/estadoLeitura.js'
import { usoGemini, custoEstimado } from '../ai/filaGemini.js'
import { listaBelenus, fichaDoProduto } from './catalogoBelenus.js'
import { SafiraProposta, STATUS_PROPOSTA } from '../models/Safira.js'
import { ErroSafira, POR_AUTOMATICO, aprovarProposta, propostasPorFicha } from './safiraService.js'

const ORIGEM = { origem: 'belenus' }
export const AMOSTRA = 5
export const LEVA = 20
const PARADA_MS = 15 * 60000
const SEM_IA_SEGUIDAS = 2
const NOVA_TENTATIVA_MS = 24 * 3600000
const MIN_CODIGO = 6

const encerrarParadas = (agora = Date.now()) => LeituraDistribuidor.updateMany(
  { ...ORIGEM, status: 'rodando', atualizado_em: { $lt: new Date(agora - PARADA_MS) } },
  { $set: { status: 'falhou', erro: 'Interrompida: o servidor reiniciou. Pode continuar de onde parou.' } })

/** Produtos ainda sem leitura, na ordem. Erro volta depois de um dia. */
function porLer(lista, feitas, agora = Date.now()) {
  const prontas = new Set(feitas.filter((f) => f.estado !== 'erro' || agora - new Date(f.em).getTime() < NOVA_TENTATIVA_MS).map((f) => f.sku))
  const semRegiao = SISTEMA_REDE_REGIAO !== '220/380'
  return lista.filter((p) => !prontas.has(p.sku)).map((p) => (semRegiao ? { ...p, rede_127: false } : p)).sort(ordemDeLeitura)
}

/** Teste: poucas. Depois: 20, ou todas as da região (as de rede 127/220 V só quando acabarem estas). */
function proximaLeva(faltam, { testada, todas }) {
  if (!testada) return faltam.slice(0, AMOSTRA)
  if (!todas) return faltam.slice(0, LEVA)
  const daRegiao = faltam.filter((p) => !p.rede_127)
  return daRegiao.length ? daRegiao : faltam
}

export async function situacaoDistribuidor({ deps = {} } = {}) {
  await encerrarParadas()
  const [lista, feitas, ultima, pagas] = await Promise.all([
    (deps.lista ?? listaBelenus)(), FichaDistribuidor.find(ORIGEM).sort({ em: -1 }).lean(),
    LeituraDistribuidor.findOne(ORIGEM).sort({ em: -1 }).lean(),
    LeituraDistribuidor.find({ ...ORIGEM, lidas_pela_ia: { $gt: 0 }, 'custo.pedidos': { $gt: 0 } }).select('lidas_pela_ia custo').lean(),
  ])
  const faltam = porLer(lista, feitas)
  const lidas = pagas.reduce((s, l) => s + l.lidas_pela_ia, 0)
  const porFicha = lidas > 0 ? pagas.reduce((s, l) => s + (Number(l.custo.reais) || 0), 0) / lidas : null
  const daLeva = proximaLeva(faltam, { testada: lidas > 0, todas: true }).length
  const conta = (e) => feitas.filter((f) => f.estado === e).length
  return {
    disponivel: lista.length > 0, rodando: ultima?.status === 'rodando', ultima,
    produtos: lista.length, faltam: faltam.length, fora_da_regiao: faltam.filter((p) => p.rede_127).length,
    resumo: { lidas: conta('lida'), ja_tenho: conta('ja_tenho'), sem_ficha: conta('sem_ficha'), nao_bateu: conta('nao_bateu'), erro: conta('erro'), cadastrados: feitas.reduce((s, f) => s + (f.cadastrados ?? 0), 0) },
    nao_entraram: feitas.filter((f) => ['nao_bateu', 'erro', 'sem_ficha'].includes(f.estado)).slice(0, 40).map(({ sku, descricao, url, motivo }) => ({ sku, descricao, url, motivo })),
    todas: daLeva, custo_todas: porFicha === null ? null : porFicha * daLeva,
    testada: lidas > 0, leva: Math.min(lidas > 0 ? LEVA : AMOSTRA, faltam.length),
    custo_por_ficha: porFicha, custo_da_leva: porFicha === null ? null : porFicha * Math.min(LEVA, faltam.length),
  }
}

/** Abre uma leva e devolve logo; a leitura segue em segundo plano. */
export async function iniciarLeituraDistribuidor({ por = null, todas = false, deps = {} } = {}) {
  await encerrarParadas()
  if (await LeituraDistribuidor.exists({ ...ORIGEM, status: 'rodando' })) throw new ErroSafira('EM_ANDAMENTO', 'Já estou lendo fichas da BelEnergy. Aguarde terminar.')
  const lista = await (deps.lista ?? listaBelenus)()
  if (!lista.length) throw new ErroSafira('LEITURA_INDISPONIVEL', 'O site da BelEnergy não respondeu agora. Tente de novo mais tarde.')
  const faltam = porLer(lista, await FichaDistribuidor.find(ORIGEM).lean())
  if (!faltam.length) throw new ErroSafira('NADA_A_LER', 'Já li as fichas de todos os produtos da BelEnergy.')
  const testada = await LeituraDistribuidor.exists({ ...ORIGEM, lidas_pela_ia: { $gt: 0 } })
  const alvos = proximaLeva(faltam, { testada: !!testada, todas: todas === true })
  const doc = await LeituraDistribuidor.create({ ...ORIGEM, por, total: alvos.length })
  const fim = executarLeitura(doc._id, alvos, deps).catch((e) => console.error('[safira] fichas do distribuidor:', e?.message))
  if (deps.esperar) await fim
  return { id: String(doc._id), total: alvos.length }
}

export async function textoDoPdf(buffer) {
  const { PDFParse } = await import('pdf-parse')
  const parser = new PDFParse({ data: buffer })
  try { return String((await parser.getText())?.text ?? '') } catch { return '' } finally { await parser.destroy().catch(() => {}) }
}

/** Cadastro completo deste produto cujo código está escrito no PDF: não precisa pagar leitura. */
function jaCadastrado(texto, produto, catalogo) {
  const t = chaveModelo(texto)
  return catalogo.find((e) => e.tipo === produto.tipo && chaveModelo(e.modelo).length >= MIN_CODIGO && t.includes(chaveModelo(e.modelo))
    && produtosDoEquipamento([produto], { ...e, potencia: potenciaDe(e) }).length
    && (() => { const l = pendenciasDoCadastro(e).lacunas; return !l.obrigatorios.length && !l.suspeitos?.length })())
}
const potenciaDe = (e) => Number(e?.especificacoes?.[e.tipo === 'modulo' ? 'potencia_wp' : e.tipo === 'bateria' ? 'capacidade_kwh' : 'potencia_kw'])

/** Cadastra na hora o modelo novo que a ficha prova; o duvidoso fica na fila com o motivo. */
export async function cadastrarProvados(propostas, itens, produto, textoPdf) {
  let n = 0
  for (const p of propostas) {
    if (!p.novo || p.status !== STATUS_PROPOSTA.PENDENTE) continue
    const item = itens.find((i) => i.modelo === p.fonte?.modelo_ficha)
    let motivos = item ? duvidasDaFicha(item, produto, { texto: textoPdf, alertas: p.alertas ?? [] }) : ['não liguei a proposta ao modelo da ficha']
    if (!motivos.length) {
      try { await aprovarProposta(p._id, p.campos.map((c) => c.key), POR_AUTOMATICO); n++; continue } catch (e) { motivos = [e?.message ?? String(e)] }
    }
    await SafiraProposta.updateOne({ _id: p._id }, { $push: { alertas: `Não cadastrei sozinha: ${motivos.join('; ')}` } })
  }
  return n
}

async function lerProduto(produto, { ficha, baixar, extrair, texto, catalogo, lidos }) {
  const url = await ficha(produto)
  if (!url) return { estado: 'sem_ficha', motivo: 'O produto não tem ficha no site.' }
  const buffer = await baixar(url)
  const textoPdf = await texto(buffer)
  const igual = jaCadastrado(textoPdf, produto, catalogo)
  if (igual) return { estado: 'ja_tenho', url, modelos: [igual.modelo] }
  // A mesma ficha serve a várias potências (SUN2000-2~6KTL-L1): lê uma vez só.
  const sha = `${produto.tipo}:${createHash('sha256').update(temTexto(textoPdf) ? textoPdf : buffer).digest('hex')}`
  const pagou = !lidos.has(sha)
  if (pagou) lidos.set(sha, await extrair(buffer, produto))
  const { r, texto: lido = '' } = lidos.get(sha)
  const pela_ia = pagou && !!r?.provider && r.provider !== 'internal'
  // Sem IA não conta como lida: a ficha volta na próxima leva.
  if (r?.provider === 'internal' || (!r?.itens?.length && ESTADOS_TEMPORARIOS.has(r?.estado))) { lidos.delete(sha); return { sem_ia: true } }
  const itens = itensDoProduto(r?.itens, produto)
  if (!itens.length) {
    return { estado: 'nao_bateu', url, pela_ia, modelos: (r?.itens ?? []).map((i) => i.modelo).filter(Boolean).slice(0, 12),
      motivo: r?.itens?.length ? 'A ficha não traz a potência deste produto.' : 'Não consegui ler modelos nesta ficha.' }
  }
  const { propostas } = await propostasPorFicha({
    buffer, tipo: produto.tipo, origem: 'distribuidor', url, arquivo: null, soNovidade: true,
    avisos: (i) => avisosDoSite(i, produto), deps: { extrair: async () => ({ r: { itens }, texto: lido }) },
  })
  const cadastrados = await cadastrarProvados(propostas, itens, produto, textoPdf)
  return { estado: 'lida', url, pela_ia, modelos: itens.map((i) => i.modelo), propostas: propostas.length - cadastrados, cadastrados }
}

export async function executarLeitura(id, alvos, deps = {}) {
  const ctx = {
    ficha: deps.ficha ?? fichaDoProduto,
    baixar: deps.baixar ?? (await import('./fichaFabricanteService.js')).baixarPdf,
    texto: deps.texto ?? textoDoPdf,
    extrair: deps.extrair ?? (async (buf, p) => {
      const { extrairVariantesDoPdf } = await import('../controllers/datasheetMultiController.js')
      const x = await extrairVariantesDoPdf(buf, { tipoEsperado: p.tipo })
      return { r: x.r, texto: x.textoOCR }
    }),
    catalogo: await Equipamento.find({ tipo: { $in: ['modulo', 'inversor', 'bateria'] }, ativo: { $ne: false } }).select('tipo fabricante modelo especificacoes qualidade').lean(),
    lidos: new Map(),
  }
  const antes = usoGemini()
  const gasto = () => {
    const u = usoGemini()
    const d = { pedidos: u.pedidos - antes.pedidos, entrada: u.entrada - antes.entrada, saida: u.saida - antes.saida }
    return { ...d, reais: custoEstimado(d) }
  }
  const soma = { feitas: 0, lidas_pela_ia: 0, propostas: 0, cadastrados: 0 }
  let semIa = 0
  const gravar = (mais = {}) => LeituraDistribuidor.updateOne({ _id: id }, { $set: { ...soma, custo: gasto(), atualizado_em: new Date(), ...mais } })
  try {
    for (const p of alvos) {
      let f
      try { f = await lerProduto(p, ctx) } catch (e) { f = { estado: 'erro', motivo: String(e?.message ?? e).slice(0, 200) } }
      semIa = f.sem_ia ? semIa + 1 : 0
      if (semIa >= SEM_IA_SEGUIDAS) {
        await gravar({ status: 'falhou', erro: 'A IA de leitura não respondeu (crédito ou cota). Parei; as que faltam ficam para a próxima.' })
        return
      }
      if (!f.sem_ia) {
        const { pela_ia, ...dados } = f
        await FichaDistribuidor.updateOne({ ...ORIGEM, sku: p.sku },
          { $set: { url: null, modelos: [], propostas: 0, cadastrados: 0, motivo: null, ...dados, tipo: p.tipo, descricao: p.descricao, em: new Date() } }, { upsert: true })
        if (pela_ia) soma.lidas_pela_ia++
        soma.propostas += f.propostas ?? 0
        soma.cadastrados += f.cadastrados ?? 0
      }
      soma.feitas++
      await gravar()
    }
    await gravar({ status: 'concluida' })
    if (soma.propostas) await (await import('./safiraAutomatico.js')).avisarNoSino({ novas: soma.propostas }).catch((e) => console.warn('[safira] aviso não enviado:', e?.message))
  } catch (e) {
    await gravar({ status: 'falhou', erro: String(e?.message ?? e).slice(0, 300) })
    throw e
  }
}
