/**
 * safiraMedicao.js — 2027-01-01
 *
 * Mede a Safira: lê de verdade (sem cache) as fichas do gabarito e compara com
 * os valores conferidos. Roda em segundo plano e não toca no catálogo. Lê com a
 * IA configurada, então pode custar: a tela manda fazer a amostra primeiro, que
 * mostra a estimativa do total antes de ler tudo.
 */
import { LeitorPlacar } from '../models/Leitor.js'
import { GABARITO, AMOSTRA } from '../dominio/leitura/gabaritoFichas.js'
import { compararComGabarito, resumirMedicao, liberacao } from '../dominio/leitura/medicaoSafira.js'
import { escolherVariante } from '../dominio/equipamento/fichaFabricante.js'
import { contas } from '../dominio/safira/veredito.js'
import { usoGemini, custoEstimado } from '../ai/filaGemini.js'
import { VERSAO_PARSER_ATUAL } from './datasheetCacheService.js'

const PARADA_MS = 15 * 60000   // sem andamento há 15 min = o servidor reiniciou
const SEM_IA_SEGUIDAS = 3      // IA fora do ar: parar em vez de medir o leitor reserva

export class ErroMedicao extends Error {
  constructor(codigo, mensagem) { super(mensagem); this.codigo = codigo }
}

const ORIGEM = { origem: 'gabarito' }

async function encerrarParadas(agora = new Date()) {
  await LeitorPlacar.updateMany({ ...ORIGEM, status: 'rodando', atualizado_em: { $lt: new Date(agora.getTime() - PARADA_MS) } },
    { $set: { status: 'falhou', erro: 'Interrompida: o servidor reiniciou. Meça de novo.' } })
}

/** Última medição completa concluída: é ela que libera (ou não) a aprovação automática. */
export const ultimaCompleta = () => LeitorPlacar.findOne({ ...ORIGEM, amostra: false, status: 'concluida' }).sort({ em: -1 }).lean()

export async function liberacoes({ agora = new Date() } = {}) {
  const m = await ultimaCompleta()
  const de = (t) => liberacao(t, m, { agora, versaoLeitor: VERSAO_PARSER_ATUAL })
  return { modulo: de('modulo'), inversor: de('inversor') }
}

export async function situacaoDaMedicao() {
  await encerrarParadas()
  const [ultima, completa, amostra, liberado] = await Promise.all([
    LeitorPlacar.findOne(ORIGEM).sort({ em: -1 }).lean(), ultimaCompleta(),
    LeitorPlacar.findOne({ ...ORIGEM, amostra: true, status: 'concluida' }).sort({ em: -1 }).lean(), liberacoes(),
  ])
  // Sem pedidos ao Gemini (outra IA leu) não há como estimar: null. O teste feito já libera medir tudo.
  const c = amostra?.custo
  const vezes = amostra?.feitas > 0 ? GABARITO.length / amostra.feitas : 0
  return {
    rodando: ultima?.status === 'rodando', ultima, completa, liberado, fichas: GABARITO.length, fichas_teste: AMOSTRA.length,
    testada: !!amostra,
    custo_previsto: c?.pedidos > 0 && vezes ? custoEstimado({ entrada: c.entrada * vezes, saida: c.saida * vezes }) : null,
  }
}

/** As contas acusam a leitura? O que elas já acusariam com os valores certos não conta. */
function alarme(g, lido, modelo) {
  const certo = Object.fromEntries(Object.entries(g.valores).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]))
  const falso = new Set(contas(g.tipo, { ...lido, ...certo }, modelo).campos)
  return contas(g.tipo, lido, modelo).campos.some((k) => !falso.has(k))
}

async function medirUma(g, { baixar, extrair }) {
  const base = { tipo: g.tipo, fabricante: g.fabricante, modelo: g.modelo, url: g.url }
  let r
  try {
    r = await extrair(await baixar(g.url), g)
  } catch (e) { return { ...base, estado: `Não abriu: ${e?.message ?? e}`.slice(0, 160), campos: null } }
  const itens = (r?.itens ?? []).filter((i) => i?.modelo)
  const pela_ia = !!r?.provider && r.provider !== 'internal'
  const v = escolherVariante(itens, g.modelo, null, { potenciaWp: g.potencia_wp })
  if (!v) return { ...base, pela_ia, estado: itens.length ? 'Não reconheceu o modelo na ficha (perguntaria a você).' : 'Não conseguiu ler a ficha.', variantes: itens.map((i) => i.modelo).slice(0, 8), campos: null }
  const esp = v.especificacoes ?? {}
  return {
    ...base, pela_ia, estado: 'ok', variante: v.modelo,
    percebido: alarme(g, esp, v.modelo),
    campos: compararComGabarito(g.tipo, g.valores, esp),
  }
}

/** Abre a medição e devolve logo; o trabalho segue em segundo plano. */
export async function iniciarMedicao({ amostra = false, por = null, deps = {} } = {}) {
  await encerrarParadas()
  if (await LeitorPlacar.exists({ ...ORIGEM, status: 'rodando' })) throw new ErroMedicao('EM_ANDAMENTO', 'A medição já está rodando. Aguarde terminar.')
  const fichas = deps.fichas ?? (amostra ? GABARITO.filter((g) => AMOSTRA.includes(g.modelo)) : GABARITO)
  const doc = await LeitorPlacar.create({
    ...ORIGEM, status: 'rodando', amostra, por, total: fichas.length, atualizado_em: new Date(),
    versao: process.env.RAILWAY_GIT_COMMIT_SHA?.slice(0, 8) ?? 'local', versao_leitor: VERSAO_PARSER_ATUAL, casos: [],
  })
  const fim = executarMedicao(doc._id, fichas, deps).catch((e) => console.error('[safira] medição falhou:', e?.message))
  if (deps.esperar) await fim
  return { id: String(doc._id), total: fichas.length }
}

export async function executarMedicao(id, fichas, deps = {}) {
  const baixar = deps.baixar ?? (await import('./fichaFabricanteService.js')).baixarPdf
  const extrair = deps.extrair ?? (async (buf, g) => {
    const { extrairVariantesDoPdf } = await import('../controllers/datasheetMultiController.js')
    return (await extrairVariantesDoPdf(buf, { tipoEsperado: g.tipo, fabricante: g.fabricante, semCache: true })).r
  })
  const antes = usoGemini()
  const gasto = () => {
    const u = usoGemini()
    const d = { pedidos: u.pedidos - antes.pedidos, entrada: u.entrada - antes.entrada, saida: u.saida - antes.saida }
    return { ...d, reais: custoEstimado(d) }
  }
  const casos = []
  let semIa = 0
  try {
    for (const g of fichas) {
      const c = await medirUma(g, { baixar, extrair })
      casos.push(c)
      await LeitorPlacar.updateOne({ _id: id }, { $set: { casos, feitas: casos.length, resumo: resumirMedicao(casos), custo: gasto(), atualizado_em: new Date() } })
      if (c.pela_ia !== undefined) semIa = c.pela_ia ? 0 : semIa + 1
      if (semIa >= SEM_IA_SEGUIDAS) throw new ErroMedicao('SEM_IA', 'A IA de leitura não respondeu (crédito ou cota). Parei para não medir o leitor reserva.')
    }
    await LeitorPlacar.updateOne({ _id: id }, { $set: { status: 'concluida', atualizado_em: new Date() } })
  } catch (e) {
    await LeitorPlacar.updateOne({ _id: id }, { $set: { status: 'falhou', erro: String(e?.message ?? e).slice(0, 300), atualizado_em: new Date() } })
    if (!(e instanceof ErroMedicao)) throw e
  }
}
