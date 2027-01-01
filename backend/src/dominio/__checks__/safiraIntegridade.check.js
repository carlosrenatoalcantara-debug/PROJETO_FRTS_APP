/**
 * safiraIntegridade.check.js — 2026-12-06
 *
 * Caso real dos micros Deye: "DEYE" × "Deye", SUN2000 G3-US-220 cadastrado
 * duas vezes (Iac 9.1 × 10) e cadastros com campo faltando.
 *   1. marca: grafia mais usada; empate → a que não é toda maiúscula; siglas ficam;
 *   2. unificar (puro): o que fica só ganha o que falta; conflito é listado, não sobrescrito;
 *   3. reapontar: ObjectId continua ObjectId, texto continua texto, em qualquer nível;
 *   4. com banco: simular não muda nada; confirmar troca nos projetos/instalações,
 *      completa o que fica, guarda cópia do que sai e apaga; marca vira proposta e a
 *      aprovação grava a grafia certa.
 *
 *   node backend/src/dominio/__checks__/safiraIntegridade.check.js
 */
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { grafiaCanonica, normalizacoesDeMarca, planoUnificacao, reapontarIds, comMarcaCerta } from '../safira/integridade.js'
import { Equipamento } from '../../models/Equipamento.js'
import { lacunasDoEquipamento } from '@fortesolar/fv-shared/equipamentos/comparacao-ficha'
import { SafiraProposta } from '../../models/Safira.js'
import { iniciarRodada, aprovarProposta } from '../../services/safiraService.js'
import { unificar } from '../../services/safiraUnificar.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const oid = (n) => new mongoose.Types.ObjectId(String(n).padStart(24, '0'))

// ── 1. marca ──
ok(grafiaCanonica(['DEYE', 'Deye', 'DEYE', 'Deye']) === 'Deye', 'empate: fica a que não é toda maiúscula')
ok(grafiaCanonica(['DEYE', 'DEYE', 'Deye']) === 'DEYE', 'a mais usada vence')
ok(grafiaCanonica(['TCL', 'TCL', 'Tcl']) === 'TCL', 'sigla mais usada segue maiúscula')
const n = normalizacoesDeMarca([
  { _id: 'a', fabricante: 'Deye' }, { _id: 'b', fabricante: 'DEYE' }, { _id: 'c', fabricante: 'Deye' },
  { _id: 'd', fabricante: 'Trina Solar' }, { _id: 'e', fabricante: 'Não especificado no documento' },
])
ok(n.length === 1 && n[0].canonica === 'Deye' && n[0].trocar.map((t) => t._id).join() === 'b', 'só o DEYE é trocado; placeholder e marca única ficam fora')
const saj = normalizacoesDeMarca([
  { _id: 's1', fabricante: 'SAJ' }, { _id: 's2', fabricante: 'SAJ' },
  { _id: 's3', fabricante: 'SAJ - Guangzhou Sanjing Electric Co.,Ltd.' },
])
ok(saj.length === 1 && saj[0].canonica === 'SAJ' && saj[0].trocar.map((t) => t._id).join() === 's3', 'razão social pendurada: "SAJ - Guangzhou…" → SAJ')

// Inversor: janela CC conta como lacuna; micro tem a sua lista (sem oversizing).
const lStr = lacunasDoEquipamento('inversor', { potencia_kw: 8, corrente_ac_saida: 34.8, fases: 1, n_mppts: 2 })
ok(!lStr.obrigatorios.length && lStr.complementares.includes('tensao_mppt_max') && !lStr.complementares.includes('n_mppts'),
  `string completo no obrigatório ainda vira alvo pela janela CC (${lStr.complementares})`)
const lMic = lacunasDoEquipamento('inversor', { tipo_topologia: 'MICRO', potencia_kw: 2, corrente_ac_saida: 9.1, entradas: 4, entradas_por_mppt: [1, 1, 1, 1] })
ok(lMic.complementares.includes('corrente_max_entrada') && !lMic.complementares.includes('n_mppts') && !lMic.complementares.includes('entradas')
  && !lMic.complementares.includes('oversizing_max'), `micro: lista própria (${lMic.complementares})`)

const p0 = { status: 'sem_ficha', campos: [] }
const p1 = comMarcaCerta(p0, { fabricante: 'DEYE' }, 'Deye')
ok(p1.status === 'pendente' && p1.campos[0].proposto === 'Deye', 'sem ficha + marca errada → pendente com a marca')
ok(comMarcaCerta(p0, { fabricante: 'Deye' }, 'Deye') === p0, 'marca já certa: proposta intocada')

// ── 2. plano ──
const manter = { _id: oid(1), fabricante: 'DEYE', modelo: 'SUN2000 G3-US-220', especificacoes: { potencia_kw: 2, corrente_ac_saida: 9.1, topologia: 'micro' } }
const remover = { _id: oid(2), fabricante: 'Deye', modelo: 'SUN2000G3-US-220', especificacoes: { potencia_kw: 2, corrente_ac_saida: 10, entradas: 4 }, datasheet_url: 'https://x/ds.pdf' }
const plano = planoUnificacao(manter, remover)
ok(plano.especificacoes.entradas === 4 && plano.especificacoes.corrente_ac_saida === 9.1, 'falta → preenche; existente não é sobrescrito')
ok(plano.conflitos.length === 1 && plano.conflitos[0].key === 'corrente_ac_saida', 'Iac 9.1 × 10 vira conflito para conferir')
ok(plano.preenchidos.sort().join() === 'datasheet_url,entradas', `preenchidos: ${plano.preenchidos}`)

// ── 3. reapontar ──
const doc = {
  _id: oid(99), nome: 'P',
  equipamentos: { inversor: { id: String(oid(2)), equipamento_id: oid(2) }, paineis: [] },
  arranjos: [{ inversores: [{ equipamento_id: oid(2) }, { equipamento_id: oid(7) }], configuracao_eletrica: { micros: [{ equipamento_id: oid(2), marca: 'Deye' }] } }],
  criado_em: new Date('2026-01-01'),
}
const rr = reapontarIds(doc, oid(2), oid(1), (s) => new mongoose.Types.ObjectId(s))
ok(rr.trocas === 4, `4 referências trocadas (${rr.trocas})`)
ok(rr.doc.equipamentos.inversor.id === String(oid(1)) && rr.doc.arranjos[0].inversores[0].equipamento_id instanceof mongoose.Types.ObjectId,
  'texto continua texto, ObjectId continua ObjectId')
ok(String(rr.doc.arranjos[0].inversores[1].equipamento_id) === String(oid(7)) && rr.doc.criado_em instanceof Date, 'o resto fica igual')
ok(rr.raizesAlteradas.sort().join() === 'arranjos,equipamentos', 'só as raízes alteradas vão para o $set')

// ── 3b. busca fora do ar ≠ ficha inexistente ──
const { localizarFichaNaWeb, BuscadorIndisponivel } = await import('../../services/buscaWebFicha.js')
const { buscarFicha, ErroFicha } = await import('../../services/fichaFabricanteService.js')
const fora = [['gemini', async () => { throw new BuscadorIndisponivel('gemini', 'cota esgotada (429)') }],
  ['claude', async () => { throw new BuscadorIndisponivel('claude', 'sem crédito na conta da Anthropic') }]]
const lw = await localizarFichaNaWeb({ fabricante: 'SAJ', modelo: 'R5-8K-S2' }, { buscadores: fora })
ok(lw.indisponiveis.length === 2 && lw.candidatos.length === 0, 'buscadores fora do ar são registrados, não viram lista vazia muda')
let cod = null
try {
  await buscarFicha({ equipamento: { tipo: 'inversor', fabricante: 'SAJ', modelo: 'R5-8K-S2', especificacoes: {} }, soWeb: true,
    extrair: async () => ({ itens: [] }), localizar: (a) => localizarFichaNaWeb(a, { buscadores: fora }) })
} catch (e) { cod = e instanceof ErroFicha ? e.codigo : e.message }
ok(cod === 'BUSCA_INDISPONIVEL', `sem nenhum buscador respondendo: BUSCA_INDISPONIVEL (${cod})`)
const umOk = await localizarFichaNaWeb({ fabricante: 'SAJ', modelo: 'X' }, { buscadores: [fora[0], ['claude', async () => []]] })
ok(umOk.indisponiveis.length === 1, 'um respondeu sem achar: continua sendo "não achou"')

// link oficial quebrado → busca a ficha da série
const { serieDoModelo } = await import('../../services/fichaFabricanteService.js')
ok(serieDoModelo('R5-8K-S2') === 'R5-S2' && serieDoModelo('M2-2.25K-S4') === 'M2-S4' && serieDoModelo('TSM-NEG21C') === null, 'série sem a potência')
const buscas = []
let codSerie = null
try {
  await buscarFicha({ equipamento: { tipo: 'inversor', fabricante: 'SAJ', modelo: 'R5-8K-S2', especificacoes: {} }, soWeb: true,
    extrair: async () => ({ itens: [] }),
    localizar: async (a) => { buscas.push(a.foco === 'pagina' ? `pagina:${a.modelo}` : a.modelo); return { candidatos: [{ url: 'https://x.example/quebrado.pdf', pdf: true }], buscadores: ['gemini'], indisponiveis: [] } },
    baixarDoc: async () => { throw new Error('404') } })
} catch (e) { codSerie = e.codigo }
// 4ª (2027-01-01): a vez dos buscadores que ainda não procuraram, quando os PDFs do 1º não servem.
ok(buscas.length === 4 && buscas[3] === 'R5-8K-S2' && buscas[1].startsWith('R5-S2') && buscas[2] === 'pagina:R5-8K-S2', `PDF não baixou: 2ª busca pela série, 3ª pela página do produto (${buscas})`)
ok(codSerie === 'LINK_INDISPONIVEL', `link quebrado não vira "não achou a ficha" (${codSerie})`)

// PDF baixado mas a IA sem cota → LEITURA_INDISPONIVEL (não "sem ficha")
let codLeitura = null
try {
  await buscarFicha({ equipamento: { tipo: 'modulo', fabricante: 'Trina', modelo: 'TSM-NEG21C.20', especificacoes: {} }, soWeb: true,
    extrair: async () => ({ itens: [], estado: 'limite_gemini' }),
    localizar: async () => ({ candidatos: [{ url: 'https://trina.example/f.pdf', pdf: true }], buscadores: ['gemini'], indisponiveis: [] }),
    baixarDoc: async () => ({ pdf: Buffer.from('%PDF-1.4 ficha'), url: 'https://trina.example/f.pdf' }) })
} catch (e) { codLeitura = e.codigo }
ok(codLeitura === 'LEITURA_INDISPONIVEL', `PDF achado + Gemini sem cota → leitura indisponível (${codLeitura})`)
let codOutro = null
try {
  await buscarFicha({ equipamento: { tipo: 'modulo', fabricante: 'Trina', modelo: 'TSM-NEG21C.20', especificacoes: {} }, soWeb: true,
    extrair: async () => ({ itens: [{ modelo: 'JAM72S30', especificacoes: {} }], estado: 'ok' }),
    localizar: async () => ({ candidatos: [{ url: 'https://trina.example/f.pdf', pdf: true }], buscadores: ['gemini'], indisponiveis: [] }),
    baixarDoc: async () => ({ pdf: Buffer.from('%PDF-1.4 outra'), url: 'https://trina.example/f.pdf' }) })
} catch (e) { codOutro = e.codigo; var msgOutro = e.message }
ok(codOutro === 'SEM_FICHA' && /nenhum traz o modelo/.test(msgOutro), 'PDF de outro modelo: diz que baixou e não era o modelo')

// resultados da pesquisa de agora vêm antes dos links de memória
const { ordenarCandidatos, resolverRedirecionamento } = await import('../../services/buscaWebFicha.js')
const ord = ordenarCandidatos(['https://velho.example/antigo.pdf', 'https://trinasolar.com/produto/neg21c'], { fabricante: 'Trina', frescas: new Set(['https://trinasolar.com/produto/neg21c']) })
ok(ord[0].url.includes('trinasolar.com/produto') && ord[0].fresca, 'página oficial achada agora > PDF lembrado de terceiro')
const fakeFetch = async () => ({ headers: { get: (h) => (h === 'location' ? 'https://www.ginverter.com/upload/MID.pdf' : null) } })
ok(await resolverRedirecionamento('https://vertexaisearch.cloud.google.com/grounding-api-redirect/AbC', { fetchFn: fakeFetch }) === 'https://www.ginverter.com/upload/MID.pdf', 'redirecionamento do Google resolvido para o endereço real')
ok(await resolverRedirecionamento('https://site.example/a.pdf', { fetchFn: fakeFetch }) === 'https://site.example/a.pdf', 'link comum passa direto')
ok(await resolverRedirecionamento('https://vertexaisearch.cloud.google.com/x', { fetchFn: async () => { throw new Error('rede') } }) === null, 'falha ao resolver → null (descarta)')

// ── 3c. auditoria de valores preenchidos ──
const { valoresSuspeitos, pendenciasDoCadastro } = await import('../safira/safira.js')
const { equipamentosDoProjeto } = await import('../safira/integridade.js')
const deye = { tipo: 'inversor', especificacoes: { potencia_kw: 2, potencia_maxima_kw: 2000, corrente_ac_saida: 9.1 } }
const sus = valoresSuspeitos(deye)
ok(sus.map((x) => x.campo).join() === 'potencia_maxima_kw', `Deye: 2000 "kW" em micro de 2 kW é apontado; Iac 9,1 A em 220 V é coerente (${JSON.stringify(sus)})`)
ok(valoresSuspeitos({ tipo: 'inversor', especificacoes: { potencia_kw: 8, corrente_ac_saida: 3.48 } })[0]?.campo === 'corrente_ac_saida', 'Iac 10× menor que P/V é apontado')
ok(valoresSuspeitos({ tipo: 'inversor', especificacoes: { potencia_kw: 15, fases: 3, corrente_ac_saida: 22.8 } }).length === 0, 'trifásico 380 V: 15 kW / 22,8 A é coerente')
ok(valoresSuspeitos({ tipo: 'modulo', especificacoes: { potencia_wp: 610, voc: 49, vmp: 50, isc: 15, imp: 14.6, coef_temp_voc: -0.25 } })[0]?.campo === 'vmp', 'módulo: Vmp ≥ Voc é apontado')
ok(valoresSuspeitos({ tipo: 'modulo', especificacoes: {}, qualidade: { alertas: [{ severidade: 'critico', campo: 'isc', mensagem: 'Isc fora da faixa' }, { severidade: 'baixo', campo: 'noct' }] } })
  .map((x) => x.campo).join() === 'isc', 'alerta crítico do motor de qualidade entra; baixo não')
const completoSuspeito = { tipo: 'inversor', fabricante: 'Deye', modelo: 'SUN2000G3-US-220', especificacoes: { tipo_topologia: 'MICRO', potencia_kw: 2, potencia_maxima_kw: 2000, corrente_ac_saida: 9.1, entradas: 4, tensao_mppt_min: 20, tensao_mppt_max: 60, corrente_max_entrada: 13, potencia_modulo_max_w: 600 } }
ok(pendenciasDoCadastro(completoSuspeito).lacunas.suspeitos.length === 1, 'cadastro completo com valor incoerente vira alvo')

// botão do projeto: a Safira acha os equipamentos sozinha
const ep = equipamentosDoProjeto({
  equipamentos: { inversor: { id: String(oid(5)) }, paineis: [{ fabricante: 'DAH', modelo: 'DHN-72X16 610W' }] },
  arranjos: [{ inversores: [{ equipamento_id: oid(6) }], configuracao_eletrica: { micros: [{ equipamento_id: oid(6) }] } }],
})
ok(ep.ids.sort().join() === [String(oid(5)), String(oid(6))].sort().join() && ep.semId[0]?.modelo === 'DHN-72X16 610W',
  'projeto: ids de qualquer nível e item sem id pelo modelo')

// Gemini gratuito: 429 → próximo modelo; todos no limite → espera o tempo pedido e repete
const { viaGemini, esperaPedida } = await import('../../services/buscaWebFicha.js')
ok(esperaPedida({ error: { details: [{ retryDelay: '37s' }] } }) === 38000, 'espera = retryDelay do Google + 1 s')
process.env.GEMINI_API_KEY ||= 'x-teste'
let chamadasG = 0; const esperas = []
const fetch429 = async () => {
  chamadasG++
  const ok200 = esperas.length > 0   // todos os modelos no limite até a espera
  return { ok: ok200, status: ok200 ? 200 : 429, json: async () => (ok200
    ? { candidates: [{ content: { parts: [{ text: 'https://saj.example/r5.pdf' }] } }] }
    : { error: { message: 'quota', details: [{ retryDelay: '2s' }] } }) }
}
const urlsG = await viaGemini({ fabricante: 'SAJ', modelo: 'R5' }, { fetchFn: fetch429, dormir: async (ms) => { esperas.push(ms) } })
ok(urlsG.includes('https://saj.example/r5.pdf') && esperas.length === 1, `429 em todos: espera ${esperas} ms e acha (${chamadasG} chamadas)`)

// ── 4. banco ──
const mongo = await MongoMemoryServer.create()
await mongoose.connect(mongo.getUri())
try {
  const { ProjetoFV } = await import('../../models/ProjetoFV.js')
  const { Instalacao } = await import('../../models/Instalacao.js')
  const fica = await Equipamento.create({ tipo: 'inversor', fabricante: 'Deye', modelo: 'SUN2000 G3-US-220', especificacoes: { potencia_kw: 2, corrente_ac_saida: 9.1 } })
  const sai = await Equipamento.create({ tipo: 'inversor', fabricante: 'DEYE', modelo: 'SUN2000G3-US-220', especificacoes: { potencia_kw: 2, corrente_ac_saida: 10, entradas: 4 } })
  const outra = await Equipamento.create({ tipo: 'inversor', fabricante: 'Deye', modelo: 'SUN1600G3-US-220', especificacoes: { potencia_kw: 1.6, corrente_ac_saida: 7.3 } })
  const proj = await ProjetoFV.collection.insertOne({
    nome: 'Cliente Teste', arranjos: [{ inversores: [{ equipamento_id: sai._id, modelo: 'SUN2000G3-US-220' }], configuracao_eletrica: { micros: [{ equipamento_id: sai._id }] } }],
    equipamentos: { inversor: { id: String(sai._id) } },
  })
  const inst = await Instalacao.collection.insertOne({ geradores: [{ inversor_ref: sai._id, mppts: [] }] })

  let recusou = null
  try { await unificar({ manterId: String(fica._id), removerId: String(outra._id), simular: true }) } catch (e) { recusou = e.codigo }
  ok(recusou === 'NAO_SAO_O_MESMO', 'SUN1600 × SUN2000 é recusado (outra potência)')

  const sim = await unificar({ manterId: String(fica._id), removerId: String(sai._id) })
  ok(sim.simulado && sim.referencias.ProjetoFV === 1 && sim.referencias.Instalacao === 1 && sim.projetos[0] === 'Cliente Teste',
    `simulação conta projetos e instalações (${JSON.stringify(sim.referencias)})`)
  ok(await Equipamento.exists({ _id: sai._id }), 'simular não apaga nada')

  const feito = await unificar({ manterId: String(fica._id), removerId: String(sai._id), simular: false, por: 'eng@teste' })
  const p = await ProjetoFV.collection.findOne({ _id: proj.insertedId })
  ok(String(p.arranjos[0].inversores[0].equipamento_id) === String(fica._id) && String(p.arranjos[0].configuracao_eletrica.micros[0].equipamento_id) === String(fica._id)
    && p.equipamentos.inversor.id === String(fica._id), 'projeto passa a apontar para o cadastro que fica')
  const i = await Instalacao.collection.findOne({ _id: inst.insertedId })
  ok(String(i.geradores[0].inversor_ref) === String(fica._id), 'instalação também')
  const f = await Equipamento.findById(fica._id).lean()
  ok(f.especificacoes.entradas === 4 && f.especificacoes.corrente_ac_saida === 9.1 && f.fonte_dados?.entradas?.fonte === 'unificacao',
    'o que fica ganha "entradas" e mantém o Iac')
  ok(feito.conflitos[0]?.key === 'corrente_ac_saida', 'conflito de Iac devolvido para conferir')
  ok(!(await Equipamento.exists({ _id: sai._id })), 'duplicado apagado')
  const copia = await mongoose.connection.collection('safira_unificacoes').findOne({ manter_id: fica._id })
  ok(copia?.removido?.modelo === 'SUN2000G3-US-220', 'cópia integral do apagado guardada')

  // marca: cadastro completo escrito "DEYE" vira proposta só de marca
  const caixa = await Equipamento.create({ tipo: 'inversor', fabricante: 'DEYE', modelo: 'SUN1800G3-US-220', especificacoes: { tipo_topologia: 'MICRO', potencia_kw: 1.8, corrente_ac_saida: 8.2, entradas: 4, tensao_mppt_min: 20, tensao_mppt_max: 60, corrente_max_entrada: 13, potencia_modulo_max_w: 600 } })
  const r = await iniciarRodada({ gatilho: 'manual', ids: [String(caixa._id)] })
  ok(r.marcas === 1 && r.ignorados[0]?.motivo.startsWith('só a marca'), `botão: marca vai para a fila (${JSON.stringify(r.ignorados)})`)
  const pm = await SafiraProposta.findOne({ equipamento_id: caixa._id }).lean()
  ok(pm?.status === 'pendente' && pm.campos[0]?.key === 'fabricante' && pm.campos[0].proposto === 'Deye', 'proposta: DEYE → Deye')
  await aprovarProposta(pm._id, ['fabricante'], 'eng@teste')
  ok((await Equipamento.findById(caixa._id).lean()).fabricante === 'Deye', 'aprovada: marca gravada como Deye')
} finally {
  await mongoose.disconnect()
  await mongo.stop()
}

console.log(falhas ? `\n${falhas} falha(s)` : '\nTodos os checks passaram.')
process.exit(falhas ? 1 : 0)
