/**
 * safiraEstudo.js — a fila acabou: a Safira estuda por conta própria (2027-01-01).
 *
 *  0. confirma no Google o que está parado na fila: modelo novo que bate é cadastrado e
 *     campo VAZIO de cadastro existente é preenchido (dá para desfazer);
 *  0b. confere no Google os números de todo o catálogo (só mostra a diferença);
 *  1. confere na web a tabela de MPPTs dos inversores do catálogo (nunca corrige: mostra);
 *  2. pergunta o que as marcas vendidas têm à venda hoje e guarda os modelos novos;
 *  3. procura a ficha de cada um; provado (provaDistribuidor.js) entra no catálogo,
 *     com dúvida vai para a fila.
 *
 * Travas: limite de gasto por mês escolhido pelo dono (conta com folga), cota grátis
 * de buscas do Google e fila cheia. Chegou em qualquer uma, para até a próxima vez.
 */
import { foraDoSistemaDaRede } from '@fortesolar/fv-shared/engenharia/rede-ca'
import { ehMicro } from '@fortesolar/fv-shared/equipamentos/comparacao-ficha'
import { Equipamento } from '../models/Equipamento.js'
import { Contador } from '../models/Contador.js'
import { SafiraEstudo } from '../models/SafiraEstudo.js'
import { LeituraDistribuidor } from '../models/FichaDistribuidor.js'
import { SafiraConfig, SafiraExecucao, SafiraProposta, STATUS_EXECUCAO, STATUS_PROPOSTA } from '../models/Safira.js'
import { usoGemini, custoEstimado } from '../ai/filaGemini.js'
import { chaveModelo, chaveFabricante } from '../dominio/equipamento/identidade.js'
import { acharExistente } from '../dominio/equipamento/loteCatalogo.js'
import { SITUACAO_CONFRONTO } from '../dominio/safira/confrontoMppt.js'
import { LIMITE_PADRAO, limiteValido, perguntaModelos, lerModelos, marcasParaEstudar, perguntaNumeros, lerNumeros, compararComGoogle } from '../dominio/safira/estudo.js'
import { DUVIDA_MPPT, camposAConfirmar, duvidasDaFicha, perto } from '../dominio/safira/provaDistribuidor.js'
import { SISTEMA_REDE_REGIAO, alertasDaFicha, propostaNova } from '../dominio/safira/safira.js'
import { ErroFicha, buscarFicha, baixarPdf } from './fichaFabricanteService.js'
import { ErroSafira, PARA_A_RODADA, POR_AUTOMATICO, aprovarProposta, listarPropostas, confrontoDoInversor, extrairPadrao, gruposDoInversor } from './safiraService.js'
import { cadastrarProvados, textoDoPdf } from './fichasDistribuidor.js'
import { listaBelenus } from './catalogoBelenus.js'
import { lerCota } from './cotaBuscaGemini.js'
import { perguntarNaWeb } from './buscaWebFicha.js'

/** Por vez (3 vezes ao dia): cabe no intervalo entre as rodadas. */
export const POR_VEZ = Object.freeze({ fila: 15, catalogo: 40, mppt: 25, marcas: 2, modelos: 8 })
/** O preço por token é estimado: conta o dobro para não passar do limite de verdade. */
const FOLGA = 2
/** Reserva para o passo seguinte: sem isso o último passo passaria do limite. */
const RESERVA_REAIS = 0.5
const FILA_CHEIA = 20
const INTERVALO_MS = 4000
const SEM_RESPOSTA_SEGUIDAS = 2
const REVER_INCONCLUSIVO_MS = 90 * 86400000
const ORIGEM = 'descoberta'

const chaveGasto = (agora = new Date()) => `gemini_estudo:${agora.toISOString().slice(0, 7)}`

export async function lerConfigEstudo() {
  const c = (await SafiraConfig.findById('safira').lean())?.estudo
  return { ligado: c?.ligado !== false, limite_mes: limiteValido(c?.limite_mes) ?? LIMITE_PADRAO }
}

export async function mudarConfigEstudo({ ligado, limite_mes } = {}, por = null) {
  const set = {}
  if (ligado !== undefined) {
    if (typeof ligado !== 'boolean') throw new ErroSafira('SEM_CAMPOS', 'Informe se o estudo fica ligado ou desligado.')
    set['estudo.ligado'] = ligado
  }
  if (limite_mes !== undefined) {
    const n = limiteValido(limite_mes)
    if (n === null) throw new ErroSafira('SEM_CAMPOS', 'O limite deve ser um valor entre R$ 0 e R$ 200.')
    set['estudo.limite_mes'] = n
  }
  if (!Object.keys(set).length) throw new ErroSafira('SEM_CAMPOS', 'Nada para mudar.')
  await SafiraConfig.updateOne({ _id: 'safira' }, { $set: { ...set, 'estudo.por': por, 'estudo.em': new Date() } }, { upsert: true })
  return lerConfigEstudo()
}

/** Sem conseguir ler o gasto, não gasta (ao contrário da cota grátis, aqui é dinheiro). */
const gastoDoMes = async () => (await Contador.valor(chaveGasto())) / 1000

let rodando = null   // { desde, fazendo }

const guardar = (id, dados) => SafiraEstudo.updateOne({ _id: id }, { $set: { motivo: null, ...dados, em: new Date() } }, { upsert: true })
const potenciaDoTipo = (tipo) => (tipo === 'modulo' ? 'potencia_wp' : tipo === 'bateria' ? 'capacidade_kwh' : 'potencia_kw')

/** Inversores da região com tabela de MPPTs ainda não conferida por outra fonte. */
async function inversoresAConferir() {
  const eqs = await Equipamento.find({ tipo: 'inversor', ativo: { $ne: false } }).select('tipo fabricante modelo especificacoes').lean()
  const feitos = new Map((await SafiraEstudo.find({ assunto: 'mppt' }).lean()).map((e) => [e.equipamento_id, e]))
  const jaConfere = new Set((await SafiraProposta.find({ 'confronto_mppt.situacao': SITUACAO_CONFRONTO.CONFERE, status: STATUS_PROPOSTA.APROVADA }).select('equipamento_id').lean()).map((p) => String(p.equipamento_id)))
  const out = []
  for (const eq of eqs) {
    const esp = eq.especificacoes ?? {}
    if (ehMicro(esp) || jaConfere.has(String(eq._id)) || chaveModelo(eq.modelo).length < 5) continue
    if (SISTEMA_REDE_REGIAO && foraDoSistemaDaRede(esp, SISTEMA_REDE_REGIAO)) continue
    const grupos = gruposDoInversor(eq)
    if (!grupos) continue
    const versao = JSON.stringify(grupos.map((g) => [g.mppts, g.strings_por_mppt, g.corrente_max_mppt, g.isc_max_mppt]))
    const f = feitos.get(String(eq._id))
    const velho = f?.estado === SITUACAO_CONFRONTO.INCONCLUSIVO && Date.now() - new Date(f.em).getTime() > REVER_INCONCLUSIVO_MS
    if (!f || f.versao !== versao || velho) out.push({ eq, versao })
  }
  return out
}

/** Procura a ficha de um modelo descoberto. Devolve o estado do estudo; erro de serviço sobe. */
async function estudarModelo(m, existentes, deps) {
  if (acharExistente(m, existentes)) return { estado: 'ja_tenho' }
  if (await SafiraProposta.exists({ novo: true, tipo: m.tipo, modelo: m.modelo, status: { $in: [STATUS_PROPOSTA.PENDENTE, STATUS_PROPOSTA.ESCOLHER_MODELO, STATUS_PROPOSTA.REJEITADA] } })) return { estado: 'fila' }
  const extrair = deps.extrair ?? extrairPadrao
  let r
  try {
    r = await (deps.buscarFicha ?? buscarFicha)({
      equipamento: { tipo: m.tipo, fabricante: m.fabricante, modelo: m.modelo, especificacoes: { [potenciaDoTipo(m.tipo)]: m.potencia } },
      soWeb: true, extrair: (buf) => extrair(buf, m.tipo, m.fabricante),
    })
  } catch (e) {
    if (e instanceof ErroFicha && !PARA_A_RODADA.has(e.codigo)) return { estado: 'sem_ficha', motivo: e.message }
    throw e
  }
  // O nome veio de uma busca por IA: só vale se a ficha traz este modelo.
  if (!r?.especificacoes || !r.modelo_ficha) return { estado: 'sem_ficha', motivo: 'A ficha achada não traz este modelo.' }
  const item = { tipo: m.tipo, fabricante: m.fabricante, modelo: String(r.modelo_ficha).trim(), especificacoes: r.especificacoes }
  const ja = acharExistente(item, existentes)
  if (ja) return { estado: 'ja_tenho' }
  const esp = item.especificacoes
  const alertas = alertasDaFicha(m.tipo, esp, '')
  const lida = Number(esp[potenciaDoTipo(m.tipo)])
  if (!(lida > 0) || Math.abs(lida / m.potencia - 1) > 0.05) alertas.push(`a busca anunciava ${m.potencia} e a ficha diz ${lida > 0 ? lida : 'nada'} de potência`)
  const confronto = m.tipo === 'inversor' && !ehMicro(esp) ? await confrontoDoInversor(item, esp, deps) : null
  if (confronto?.situacao === SITUACAO_CONFRONTO.DIVERGE) alertas.push(`Conferência na web diverge da leitura da ficha: ${confronto.diferencas.join('; ')}`)
  const proposta = propostaNova(item, {
    alertas, ficha: r.ficha ?? null, variantes: r.variantes ?? [],
    fonte: { origem: ORIGEM, url: r.url ?? null, buscadores: r.buscadores ?? null, modelo_ficha: r.modelo_ficha, fabricante_ficha: r.fabricante_ficha ?? null },
  })
  if (proposta.status !== STATUS_PROPOSTA.PENDENTE) return { estado: 'sem_ficha', motivo: 'A ficha não trouxe dados deste modelo.' }
  if (confronto) proposta.confronto_mppt = { ...confronto, em: new Date() }
  const doc = (await SafiraProposta.create(proposta)).toObject()
  const texto = r.url ? await (deps.baixar ?? baixarPdf)(r.url).then(deps.texto ?? textoDoPdf).catch(() => '') : ''
  const produto = {
    tipo: m.tipo, marca: m.fabricante, figura: '', potencia: m.potencia, topologia: ehMicro(esp) ? 'MICRO' : null,
    // Aqui não há site de distribuidor: quem confirma os MPPTs é a conferência independente.
    mppts: confronto?.situacao === SITUACAO_CONFRONTO.CONFERE ? Number(esp.n_mppts) || null : null,
    rede_127: m.tipo === 'inversor' && !!SISTEMA_REDE_REGIAO && !!foraDoSistemaDaRede(esp, SISTEMA_REDE_REGIAO),
  }
  const n = await cadastrarProvados([doc], [{ ...item, fabricante: r.fabricante_ficha ?? m.fabricante }], produto, texto)
  return { estado: n ? 'cadastrado' : 'fila' }
}

/** Motivo que outra fonte não resolve: a leitura, a marca ou a rede precisam de uma pessoa. */
const SO_PESSOA = /a marca da ficha|o nome lido não é|rede 127\/220|as contas da ficha|falta dado obrigatório|faltam números/
const NAO_CADASTREI = 'Não cadastrei sozinha: '
const CONFERI = 'Conferi no Google: '
/** Avisos que a conferência da tabela de MPPTs responde. */
const AVISO_MPPT = /^a BelEnergy anuncia|^A ficha traz correntes diferentes por MPPT/
const REVER_FILA_MS = 30 * 86400000

const vazio = (v) => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)
const FICHA_DE_OUTRO = new Set(['ficha_da_serie', 'correcao_interna', 'placar'])

/** Proposta que só preenche campo vazio de um cadastro existente, da ficha do modelo exato. */
function soPreenche(p, v) {
  if (!v || v.recomenda !== 'aprovar' || v.nivel === 'vermelho' || v.pergunta?.modelo || !v.aprovar?.length) return false
  if (FICHA_DE_OUTRO.has(p.fonte?.origem) || chaveModelo(p.fonte?.modelo_ficha) !== chaveModelo(p.modelo)) return false
  const criticos = new Set([...camposAConfirmar(p.tipo), ...camposAConfirmar(p.tipo, true), 'n_mppts', 'grupos_mppt'])
  const campos = v.aprovar.map((k) => p.campos.find((c) => c.key === k))
  return campos.every((c) => c && vazio(c.atual) && !c.outra_versao_diz && !c.duvida && !c.suspeito) && campos.some((c) => criticos.has(c.key))
}

/** O que está parado na fila e uma segunda fonte pode destravar. */
async function filaAResolver() {
  const vereditos = new Map((await listarPropostas({ status: STATUS_PROPOSTA.PENDENTE, limite: 500 })).map((p) => [String(p._id), p]))
  const ps = (await SafiraProposta.find({ status: STATUS_PROPOSTA.PENDENTE }).sort({ criada_em: 1 }).lean()).flatMap((p) => {
    if (p.novo) return ['distribuidor', ORIGEM].includes(p.fonte?.origem) ? [p] : []
    const da = vereditos.get(String(p._id))
    return da && soPreenche({ ...p, campos: da.campos }, da.veredito) ? [{ ...p, aprovar: da.veredito.aprovar }] : []
  })
  const vistos = new Set((await SafiraEstudo.find({ assunto: 'fila', em: { $gt: new Date(Date.now() - REVER_FILA_MS) } }).select('_id').lean()).map((e) => e._id))
  return ps.filter((p) => {
    if (vistos.has(`fila:${p._id}`) || !p.fabricante || !p.modelo) return false
    const avisos = (p.alertas ?? []).filter((a) => !a.startsWith(CONFERI))
    return avisos.every((a) => (a.startsWith(NAO_CADASTREI) ? !SO_PESSOA.test(a) : AVISO_MPPT.test(a)))
  })
}

/** Preenche os campos vazios, se o cadastro ainda está como na pesquisa e o resto dele também bate. */
async function preencher(p, valores, campos) {
  const eq = await Equipamento.findById(p.equipamento_id).lean()
  if (!eq) throw new Error('o cadastro não existe mais')
  if (eq.ficha_aproximada) throw new Error('o cadastro usa ficha aproximada')
  if (p.aprovar.some((k) => !vazio(k === 'fabricante' || k === 'modelo' ? eq[k] : eq.especificacoes?.[k]))) throw new Error('alguém mexeu no cadastro depois da pesquisa')
  const { diferencas } = compararComGoogle(eq.especificacoes, valores, campos, perto)
  if (diferencas.length) throw new Error(`o cadastro difere do Google (${diferencas.join('; ')})`)
  await (await import('./safiraAutomatico.js')).aprovarComDesfazer(p._id, eq, p.aprovar)
}

/** Equipamentos com números ainda não conferidos no Google; inversores primeiro. */
async function catalogoAConferir() {
  const eqs = await Equipamento.find({ tipo: { $in: ['inversor', 'modulo', 'bateria'] }, ativo: { $ne: false } }).select('tipo fabricante modelo especificacoes ficha_aproximada').lean()
  const feitos = new Map((await SafiraEstudo.find({ assunto: 'catalogo' }).lean()).map((e) => [e.equipamento_id, e]))
  // Entrou agora com os números já confirmados: não pergunta de novo.
  const jaVisto = new Set((await SafiraProposta.find({ status: STATUS_PROPOSTA.APROVADA, 'fonte.confirmado_web': { $exists: true } }).select('equipamento_id').lean()).map((p) => String(p.equipamento_id)))
  const ordem = { inversor: 0, modulo: 1, bateria: 2 }
  const out = []
  for (const eq of eqs) {
    const esp = eq.especificacoes ?? {}
    if (eq.ficha_aproximada || !eq.fabricante || chaveModelo(eq.modelo).length < 5) continue
    if (eq.tipo === 'inversor' && SISTEMA_REDE_REGIAO && foraDoSistemaDaRede(esp, SISTEMA_REDE_REGIAO)) continue
    const micro = eq.tipo === 'inversor' && ehMicro(esp)
    const campos = [...(eq.tipo === 'inversor' && !micro ? ['n_mppts'] : []), ...camposAConfirmar(eq.tipo, micro)].filter((k) => Number(esp[k]) > 0)
    if (!campos.length) continue
    const versao = JSON.stringify(campos.map((k) => [k, Number(esp[k])]))
    const f = feitos.get(String(eq._id))
    if (!f && jaVisto.has(String(eq._id))) continue
    const velho = f?.estado === 'inconclusivo' && Date.now() - new Date(f.em).getTime() > REVER_INCONCLUSIVO_MS
    if (!f || f.versao !== versao || velho) out.push({ eq, campos, versao })
  }
  return out.sort((a, b) => ordem[a.eq.tipo] - ordem[b.eq.tipo])
}

/** @returns {Promise<boolean|null>} cadastrou? null = o Google não respondeu */
async function resolverDaFila(p, deps) {
  const esp = p.especificacoes_ficha ?? {}
  const micro = p.tipo === 'inversor' && ehMicro(esp)
  const inversor = p.tipo === 'inversor' && !micro
  const campos = [...(inversor ? ['n_mppts'] : []), ...camposAConfirmar(p.tipo, micro)]
  const resp = await (deps.perguntar ?? perguntarNaWeb)(perguntaNumeros(p, campos))
  if (!resp) return null
  // Sem página consultada é a memória da IA, não o datasheet.
  const valores = resp.fontes?.length ? lerNumeros(resp.texto, p, campos) : null
  const avisos = (p.alertas ?? []).filter((a) => !a.startsWith(CONFERI))
  const motivosAntes = avisos.find((a) => a.startsWith(NAO_CADASTREI))
  const tabela = avisos.filter((a) => AVISO_MPPT.test(a))
  const grupos = Array.isArray(esp.grupos_mppt) ? esp.grupos_mppt : []
  const desigual = new Set(grupos.map((g) => `${g?.corrente_max_mppt}/${g?.isc_max_mppt}`)).size > 1
  let motivos = ['não achei este modelo exato no Google']
  if (valores && Object.keys(valores).length) {
    let mppt = p.confronto_mppt?.situacao === SITUACAO_CONFRONTO.CONFERE
    if (inversor && !mppt && (tabela.length || desigual)) mppt = (await confrontoDoInversor(p, esp, deps))?.situacao === SITUACAO_CONFRONTO.CONFERE
    const texto = p.fonte?.url ? await (deps.baixar ?? baixarPdf)(p.fonte.url).then(deps.texto ?? textoDoPdf).catch(() => '') : ''
    const produto = {
      tipo: p.tipo, marca: p.fabricante, figura: '', topologia: micro ? 'MICRO' : null,
      // O site já tinha confirmado os MPPTs se a dúvida não está entre os motivos.
      mppts: motivosAntes && !motivosAntes.includes(DUVIDA_MPPT) && !tabela.length ? Number(esp.n_mppts) || null : null,
      rede_127: p.tipo === 'inversor' && !!SISTEMA_REDE_REGIAO && !!foraDoSistemaDaRede(esp, SISTEMA_REDE_REGIAO),
    }
    motivos = duvidasDaFicha({ modelo: p.modelo, fabricante: p.fabricante, especificacoes: esp }, produto, { texto, alertas: mppt ? [] : tabela, web: { valores, mppt } })
  }
  if (!motivos.length) {
    await SafiraProposta.updateOne({ _id: p._id }, { $set: { 'fonte.confirmado_web': { valores, fontes: resp.fontes.slice(0, 5), em: new Date() } } })
    try {
      if (p.novo) await aprovarProposta(p._id, p.campos.map((c) => c.key), POR_AUTOMATICO)
      else await preencher(p, valores, campos)
      return true
    } catch (e) { motivos = [e?.message ?? String(e)] }
  }
  await SafiraProposta.updateOne({ _id: p._id, status: STATUS_PROPOSTA.PENDENTE }, { $set: { alertas: [...avisos, `${CONFERI}${motivos.join('; ')}`] } })
  return false
}

const filaAberta = () => SafiraProposta.countDocuments({ 'fonte.origem': ORIGEM, status: STATUS_PROPOSTA.PENDENTE })

/** Por que não dá para estudar agora; null = pode. */
async function impedimento(config, deps) {
  if (!config.ligado) return 'O estudo está desligado.'
  const gasto = await gastoDoMes()
  if (gasto + RESERVA_REAIS > config.limite_mes) return `Cheguei perto do limite de R$ ${config.limite_mes.toFixed(2).replace('.', ',')} deste mês. Volto no mês que vem.`
  const cota = await (deps.lerCota ?? lerCota)()
  if (!cota.folgaParaBaixaPrioridade) return 'As buscas grátis deste mês estão no fim. Guardo o resto para os seus projetos.'
  return null
}

async function estudarAgora(deps, { soFila = false } = {}) {
  const intervalo = deps.intervaloMs ?? INTERVALO_MS
  const feito = { resolvidos: 0, conferidos_fila: 0, catalogo: 0, mppt: 0, marcas: 0, modelos: 0, cadastrados: 0, fila: 0, parou: null }
  let mudos = 0
  /** Um passo: confere as travas, trabalha e lança o gasto, mesmo se o passo falhar. */
  const passo = async (fazendo, fn) => {
    feito.parou = await impedimento(await lerConfigEstudo(), deps)
    if (feito.parou) return false
    if (rodando) rodando.fazendo = fazendo
    const antes = usoGemini()
    try {
      const respondeu = await fn()
      mudos = respondeu === false ? mudos + 1 : 0
      if (mudos >= SEM_RESPOSTA_SEGUIDAS) feito.parou = 'A busca do Google não está respondendo. Tento de novo na próxima vez.'
    } catch (e) {
      feito.parou = e instanceof ErroFicha ? e.message : `Parei por um erro: ${String(e?.message ?? e).slice(0, 200)}`
    } finally {
      const u = usoGemini()
      const milesimos = Math.ceil(custoEstimado({ entrada: (u.entrada - antes.entrada) * 1000 * FOLGA, saida: (u.saida - antes.saida) * 1000 * FOLGA }))
      if (milesimos > 0) await Contador.somar(chaveGasto(), milesimos)
    }
    if (intervalo) await new Promise((r) => setTimeout(r, intervalo))
    return !feito.parou
  }

  const daFila = await filaAResolver()
  for (const p of soFila ? daFila : daFila.slice(0, POR_VEZ.fila)) {
    if (!(await passo(`confirmando ${p.fabricante} ${p.modelo} no Google`, async () => {
      const r = await resolverDaFila(p, deps)
      if (r === null) return false
      await guardar(`fila:${p._id}`, { assunto: 'fila', estado: r ? 'cadastrado' : 'fica', tipo: p.tipo, fabricante: p.fabricante, modelo: p.modelo })
      feito.conferidos_fila++
      if (r) feito.resolvidos++
      return true
    }))) return feito
  }
  if (soFila) return feito

  for (const { eq, versao } of (await inversoresAConferir()).slice(0, POR_VEZ.mppt)) {
    if (!(await passo(`conferindo ${eq.fabricante ?? ''} ${eq.modelo}`, async () => {
      const c = await confrontoDoInversor(eq, eq.especificacoes, deps)
      if (!c) return false
      await guardar(`mppt:${eq._id}`, { assunto: 'mppt', estado: c.situacao, tipo: 'inversor', fabricante: eq.fabricante, modelo: eq.modelo, equipamento_id: String(eq._id), versao, diferencas: c.diferencas, fonte: c.fonte })
      feito.mppt++
      return true
    }))) return feito
  }

  for (const { eq, campos, versao } of (await catalogoAConferir()).slice(0, POR_VEZ.catalogo)) {
    if (!(await passo(`conferindo ${eq.fabricante} ${eq.modelo} no Google`, async () => {
      const resp = await (deps.perguntar ?? perguntarNaWeb)(perguntaNumeros(eq, campos))
      if (!resp) return false
      const valores = resp.fontes?.length ? lerNumeros(resp.texto, eq, campos) : null
      const { estado, diferencas } = compararComGoogle(eq.especificacoes, valores, campos, perto)
      await guardar(`catalogo:${eq._id}`, { assunto: 'catalogo', estado, tipo: eq.tipo, fabricante: eq.fabricante, modelo: eq.modelo, equipamento_id: String(eq._id), versao, diferencas, fonte: resp.fontes?.[0] ?? null })
      feito.catalogo++
      return true
    }))) return feito
  }

  if (await filaAberta() >= FILA_CHEIA) { feito.parou = `Há ${FILA_CHEIA} modelos novos esperando você decidir. Procuro mais depois disso.`; return feito }
  const existentes = await Equipamento.find({ tipo: { $in: ['modulo', 'inversor', 'bateria'] } }).select('tipo fabricante modelo').lean()
  const novos = () => SafiraEstudo.find({ assunto: 'modelo', estado: 'novo' }).sort({ em: 1 }).limit(POR_VEZ.modelos).lean()
  if (!(await novos()).length) {
    const estudadas = new Map((await SafiraEstudo.find({ assunto: 'marca' }).select('em').lean()).map((e) => [e._id, e.em]))
    const marcas = marcasParaEstudar({ produtos: await (deps.lista ?? listaBelenus)(), equipamentos: existentes, estudadas })
    for (const marca of marcas.slice(0, POR_VEZ.marcas)) {
      if (!(await passo(`vendo o que a ${marca.fabricante} vende hoje`, async () => {
        const resp = await (deps.perguntar ?? perguntarNaWeb)(perguntaModelos(marca))
        const modelos = resp ? lerModelos(resp.texto, marca) : null
        if (!modelos) return false
        for (const m of modelos) {
          const item = { tipo: marca.tipo, fabricante: marca.fabricante, modelo: m.modelo }
          if (acharExistente(item, existentes)) continue
          const id = `modelo:${marca.tipo}:${chaveFabricante(marca.fabricante)}:${chaveModelo(m.modelo)}`
          if (!(await SafiraEstudo.exists({ _id: id }))) await guardar(id, { assunto: 'modelo', estado: 'novo', ...item, potencia: m.potencia })
        }
        await guardar(marca.chave, { assunto: 'marca', estado: 'lida', tipo: marca.tipo, fabricante: marca.fabricante })
        feito.marcas++
        return true
      }))) return feito
    }
  }
  for (const m of await novos()) {
    if (!(await passo(`procurando a ficha do ${m.fabricante} ${m.modelo}`, async () => {
      let x
      try { x = await estudarModelo(m, existentes, deps) } catch (e) {
        // Serviço fora do ar: vai para o fim da fila e para por agora. Outro erro: é deste modelo, segue.
        if (e instanceof ErroFicha) { await SafiraEstudo.updateOne({ _id: m._id }, { $set: { em: new Date() } }); throw e }
        x = { estado: 'erro', motivo: String(e?.message ?? e).slice(0, 200) }
      }
      await guardar(m._id, x)
      feito.modelos++
      if (x.estado === 'cadastrado') { feito.cadastrados++; existentes.push({ tipo: m.tipo, fabricante: m.fabricante, modelo: m.modelo }) }
      if (x.estado === 'fila') feito.fila++
      return true
    }))) return feito
  }
  return feito
}

/**
 * Começa um estudo se nada mais estiver rodando. Em segundo plano, salvo `deps.esperar`.
 * @returns {Promise<{iniciado: boolean, motivo?: string}>}
 */
export async function estudar({ soFila = false, deps = {} } = {}) {
  if (rodando) return { iniciado: false, motivo: 'Já estou estudando.' }
  rodando = { desde: new Date(), fazendo: null }
  try {
    if (await SafiraExecucao.exists({ status: STATUS_EXECUCAO.RODANDO }) || await LeituraDistribuidor.exists({ status: 'rodando' })) { rodando = null; return { iniciado: false, motivo: 'Há outra pesquisa em andamento. Tente quando ela terminar.' } }
    const motivo = await impedimento(await lerConfigEstudo(), deps)
    if (motivo) { rodando = null; return { iniciado: false, motivo } }
  } catch (e) { rodando = null; throw e }
  const fim = estudarAgora(deps, { soFila })
    .then(async (feito) => {
      await guardar('ultimo', { assunto: 'ultimo', estado: 'feito', motivo: feito.parou })
      if (feito.cadastrados || feito.fila) await (await import('./safiraAutomatico.js')).avisarNoSino({ novas: feito.fila })
      return feito
    })
    .catch((e) => console.error('[safira] estudo:', e?.message))
    .finally(() => { rodando = null })
  return { iniciado: true, ...(deps.esperar ? { feito: await fim } : {}) }
}

export async function situacaoEstudo() {
  const [config, gasto, grupos, divergem, ultimo, aConferir, cota, daFila, catalogo] = await Promise.all([
    lerConfigEstudo(), gastoDoMes(),
    SafiraEstudo.aggregate([{ $group: { _id: { a: '$assunto', e: '$estado' }, n: { $sum: 1 } } }]),
    SafiraEstudo.find({ assunto: { $in: ['mppt', 'catalogo'] }, estado: SITUACAO_CONFRONTO.DIVERGE }).sort({ em: -1 }).limit(100).lean(),
    SafiraEstudo.findById('ultimo').lean(), inversoresAConferir(), lerCota(), filaAResolver(), catalogoAConferir(),
  ])
  const n = (a, e) => grupos.find((g) => g._id.a === a && g._id.e === e)?.n ?? 0
  return {
    config, gasto_mes: gasto, rodando: !!rodando, fazendo: rodando?.fazendo ?? null,
    buscas: { usadas: cota.usadas, cota: cota.cota },
    mppt: { confere: n('mppt', 'confere'), indicio: n('mppt', 'indicio'), diverge: n('mppt', 'diverge'), inconclusivo: n('mppt', 'inconclusivo'), faltam: aConferir.length },
    fila: { a_conferir: daFila.length, cadastrados: n('fila', 'cadastrado'), ficaram: n('fila', 'fica') },
    catalogo: { confere: n('catalogo', 'confere'), sem_confirmacao: n('catalogo', 'indicio') + n('catalogo', 'inconclusivo'), diverge: n('catalogo', 'diverge'), faltam: catalogo.length },
    modelos: { por_ver: n('modelo', 'novo'), cadastrados: n('modelo', 'cadastrado'), fila: n('modelo', 'fila'), sem_ficha: n('modelo', 'sem_ficha') },
    divergem: divergem.map((d) => ({ equipamento_id: d.equipamento_id, tipo: d.tipo, assunto: d.assunto, nome: [d.fabricante, d.modelo].filter(Boolean).join(' '), diferencas: d.diferencas, fonte: d.fonte })),
    ultimo: ultimo ? { em: ultimo.em, motivo: ultimo.motivo } : null,
  }
}
