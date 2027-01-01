/**
 * safiraMedicao.check.js — 2027-01-01
 *   1. gabarito coerente (as contas de cada ficha fecham);
 *   2. comparação, erro silencioso × percebido, e quando a medição libera;
 *   3. execução com leitor falso: custo, link morto, IA fora do ar, trava;
 *   4. aprovação automática: só com chave e medição; antes/depois; desfazer;
 *   5. aviso no sino.
 *   node backend/src/dominio/__checks__/safiraMedicao.check.js
 */
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { GABARITO, AMOSTRA } from '../leitura/gabaritoFichas.js'
import { compararComGabarito, resumirMedicao, liberacao, CAMPOS_PERIGOSOS, MINIMO } from '../leitura/medicaoSafira.js'
import { contas } from '../safira/veredito.js'
import { avisoDaSafira, podeSozinha } from '../safira/automatico.js'
import { custoEstimado, registrarUsoGemini, usoGemini } from '../../ai/filaGemini.js'
import { mesmoValor } from '@fortesolar/fv-shared/equipamentos/comparacao-ficha'

let falhas = 0
const ok = (c, m) => { console.log(`${c ? '✓' : '✗ FALHOU'} ${m}`); if (!c) falhas++ }
const recusa = async (p, codigo) => { try { await p; return false } catch (e) { return e.codigo === codigo } }
const umValor = (v) => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, Array.isArray(x) ? x[0] : x]))

// ─── 1. Gabarito ─────────────────────────────────────────────────────────────
ok(GABARITO.filter((g) => g.tipo === 'modulo').length >= MINIMO.modulo && GABARITO.filter((g) => g.tipo === 'inversor').length >= MINIMO.inversor, `gabarito: ${GABARITO.length} fichas, acima do mínimo por tipo`)
ok(new Set(GABARITO.map((g) => g.url)).size === GABARITO.length && GABARITO.every((g) => /^https:\/\/fotus\.com\.br\/.+\.pdf$/.test(g.url)), 'uma ficha por caso, com link')
ok(GABARITO.every((g) => Object.values(g.valores).flat().every((v) => typeof v === 'number' && Number.isFinite(v))), 'só números')
const conta = (g) => contas(g.tipo, umValor(g.valores), g.modelo).campos
const incoerentes = GABARITO.filter((g) => conta(g).length)
ok(!incoerentes.length, `as contas de todas as fichas fecham ${incoerentes.map((g) => `${g.modelo}:${conta(g)}`).join(' ')}`)
ok(AMOSTRA.every((m) => GABARITO.some((g) => g.modelo === m)), 'amostra existe no gabarito')

// ─── 2. Comparação e liberação ───────────────────────────────────────────────
const c = Object.fromEntries(compararComGabarito('inversor', { corrente_ac_saida: [45.5, 50], n_mppts: 2, fases: 1 }, { corrente_ac_saida: '50', n_mppts: 4 }).map((x) => [x.key, x.resultado]))
ok(c.corrente_ac_saida === 'acerto' && c.n_mppts === 'erro' && c.fases === 'faltou', 'nominal ou máxima servem; 4≠2 é erro; ausente é "faltou"')
const casos = (tipo, q, campos, extra = {}) => Array.from({ length: q }, () => ({ tipo, pela_ia: true, campos, percebido: false, ...extra }))
const bom = [{ key: 'voc', resultado: 'acerto', perigoso: true }]
const ruim = [{ key: 'voc', resultado: 'erro', perigoso: true }]
const r1 = resumirMedicao([...casos('modulo', 10, bom), { tipo: 'modulo', campos: ruim, pela_ia: true, percebido: true }, { tipo: 'modulo', estado: 'x', campos: null }])
ok(r1.modulo.erros === 1 && r1.modulo.erros_silenciosos === 0 && r1.modulo.lidas === 11 && r1.fichas === 12, 'erro que as contas pegam não conta como silencioso; não lida fica fora')
ok(resumirMedicao([]).acerto_pct === null, 'sem leitura: % nula')
const med = (resumo, extra = {}) => ({ status: 'concluida', amostra: false, em: new Date(), resumo, ...extra })
ok(liberacao('modulo', med(r1)).liberado, 'libera: fichas suficientes e nenhum erro silencioso')
ok(!liberacao('inversor', med(r1)).liberado, 'um tipo não libera o outro')
ok(!liberacao('modulo', med(resumirMedicao([...casos('modulo', 12, bom), ...casos('modulo', 1, ruim)]))).liberado, 'um erro silencioso trava')
ok(!liberacao('modulo', med(resumirMedicao(casos('modulo', 12, bom, { pela_ia: false })))).liberado, 'lido sem IA não vale')
ok(!liberacao('modulo', med(r1, { em: new Date(Date.now() - 31 * 86400000) })).liberado && !liberacao('modulo', med(r1, { amostra: true })).liberado && !liberacao('modulo', med(r1, { status: 'falhou' })).liberado && !liberacao('modulo', null).liberado, 'velha, amostra, falhou ou ausente: trava')
ok(!liberacao('modulo', med(r1, { versao_leitor: '1' }), { versaoLeitor: '2' }).liberado, 'leitor mudou: trava')
ok(!liberacao('bateria', med(r1)).liberado, 'tipo não medido: trava')
ok(Object.entries(CAMPOS_PERIGOSOS).every(([t, ks]) => GABARITO.filter((g) => g.tipo === t).every((g) => Object.keys(g.valores).filter((k) => ks.includes(k)).length >= (t === 'bateria' ? 5 : 6))), 'cada ficha mede os valores perigosos')
ok(custoEstimado({ entrada: 1e6, saida: 1e6 }, {}) === 16.8 && custoEstimado({}, {}) === 0 && custoEstimado({ entrada: 1e6 }, { GEMINI_USD_ENTRADA: 'x' }) === 1.8, 'custo estimado; ambiente inválido cai no padrão')

// ─── Banco ───────────────────────────────────────────────────────────────────
const mongod = await MongoMemoryServer.create()
await mongoose.connect(mongod.getUri())
const { iniciarMedicao, situacaoDaMedicao, liberacoes } = await import('../../services/safiraMedicao.js')
const { LeitorPlacar, LeitorCaso } = await import('../../models/Leitor.js')
const { aprovarVerdes, mudarChave, lerChave, desfazerAutomatica, avisarNoSino, aposRodada } = await import('../../services/safiraAutomatico.js')
const { Equipamento } = await import('../../models/Equipamento.js')
const { SafiraProposta } = await import('../../models/Safira.js')
const { Notificacao } = await import('../../models/Notificacao.js')
const { default: User } = await import('../../models/User.js')

// ─── 3. Execução ─────────────────────────────────────────────────────────────
const baixar = async (url) => url
const leitor = (mudar = {}) => async (_b, g) => {
  registrarUsoGemini({ promptTokenCount: 100000, candidatesTokenCount: 1000, thoughtsTokenCount: 1000 })
  return { provider: 'gemini', itens: [{ modelo: g.modelo, especificacoes: { ...umValor(g.valores), ...(mudar[g.modelo] ?? {}) } }] }
}
await iniciarMedicao({ amostra: true, deps: { baixar, extrair: leitor(), esperar: true } })
let s = await situacaoDaMedicao()
ok(s.ultima.status === 'concluida' && s.ultima.feitas === AMOSTRA.length && s.ultima.resumo.acerto_pct === 100, 'amostra lida inteira')
ok(s.ultima.custo.reais > 0 && s.custo_previsto > s.ultima.custo.reais && usoGemini().pedidos === AMOSTRA.length, `custo da amostra R$ ${s.ultima.custo.reais} → previsão R$ ${s.custo_previsto}`)
ok(s.testada === true, 'teste feito libera a medição completa')
ok(!s.liberado.modulo.liberado, 'amostra não libera a aprovação automática')
await iniciarMedicao({ amostra: false, deps: { baixar, extrair: leitor({ 'SUN-75K-G04P3-EU-AM4': { corrente_max_por_mppt: 20 } }), esperar: true } })
s = await situacaoDaMedicao()
ok(s.completa.resumo.inversor.erros_silenciosos === 1 && s.liberado.modulo.liberado && !s.liberado.inversor.liberado, 'erro de corrente num inversor trava só inversores')
ok(s.completa.casos.find((x) => x.modelo.startsWith('SUN-75K')).campos.find((f) => f.resultado === 'erro').certo === '40', 'mostra o valor certo')
const mortos = async (url) => { if (/sungrow|hanersun/.test(url)) throw new Error('404'); return url }
await iniciarMedicao({ amostra: true, deps: { baixar: mortos, extrair: leitor(), esperar: true } })
s = await situacaoDaMedicao()
ok(s.ultima.status === 'concluida' && s.ultima.resumo.lidas === AMOSTRA.length - 2 && s.ultima.resumo.fichas === AMOSTRA.length, 'link morto: conta como não lida e segue')
await iniciarMedicao({ amostra: false, deps: { baixar, extrair: async () => ({ provider: 'internal', itens: [] }), esperar: true } })
s = await situacaoDaMedicao()
ok(s.ultima.status === 'falhou' && s.ultima.feitas === 3 && /IA de leitura/.test(s.ultima.erro), 'IA fora do ar: para na 3ª ficha')
ok(s.liberado.modulo.liberado, 'medição que falhou não apaga a última boa')
await LeitorPlacar.create({ origem: 'gabarito', status: 'rodando', atualizado_em: new Date() })
ok(await recusa(iniciarMedicao({ deps: { baixar, extrair: leitor() } }), 'EM_ANDAMENTO'), 'uma medição por vez')
await LeitorPlacar.updateMany({ status: 'rodando' }, { $set: { atualizado_em: new Date(Date.now() - 20 * 60000) } })
ok((await situacaoDaMedicao()).rodando === false, 'medição parada há 20 min é encerrada')

// ─── 4. Aprovação automática ─────────────────────────────────────────────────
const completo = { potencia_wp: 585, voc: 51.6, vmp: 43.4, isc: 14.29, imp: 13.48, eficiencia: 22.6 }
const criar = async (modelo, esp, extra = {}) => {
  const e = await Equipamento.create({ tipo: 'modulo', fabricante: 'Hanersun', modelo, especificacoes: esp })
  const p = await SafiraProposta.create({
    equipamento_id: e._id, tipo: 'modulo', fabricante: 'Hanersun', modelo, status: 'pendente', confere: 6,
    campos: [{ key: 'coef_temp_voc', label: 'Coef Voc', atual: null, proposto: -0.26, situacao: 'novo' }],
    especificacoes_ficha: { ...completo, coef_temp_voc: -0.26 }, fonte: { origem: 'busca_web', url: 'https://x.com/a.pdf', modelo_ficha: modelo, fabricante_ficha: 'Hanersun' }, ...extra,
  })
  return [e, p]
}
const [e1, p1] = await criar('HN18N-72H585W', completo)
ok((await aprovarVerdes()).length === 0, 'chave desligada de fábrica: não aprova nada')
ok(await recusa(mudarChave(true, 'x', { deps: { liberacoes: async () => ({ modulo: { liberado: false, motivo: 'a' }, inversor: { liberado: false, motivo: 'b' } }) } }), 'NAO_LIBERADO'), 'sem medição boa, a chave não liga')
ok(await recusa(mudarChave('sim'), 'SEM_CAMPOS'), 'valor inválido recusado')
ok((await mudarChave(true, 'dono')).ligada && (await lerChave()).por === 'dono', 'com medição boa, liga e anota quem ligou')
const [e2] = await criar('HN18N-72H580W', { ...completo, coef_temp_voc: -0.3 })   // alguém preencheu depois da pesquisa
const [e3] = await criar('HN18N-72H590W', { potencia_wp: 590 }, { confere: 0 })       // uma fonte só: amarelo
const feitas = await aprovarVerdes()
ok(feitas.length === 1 && String(feitas[0].equipamento_id) === String(e1._id), 'aprova só o verde')
ok((await Equipamento.findById(e1._id)).especificacoes.coef_temp_voc === -0.26, 'o valor entrou no cadastro')
ok((await Equipamento.findById(e2._id)).especificacoes.coef_temp_voc === -0.3, 'não passa por cima do que alguém preencheu depois')
ok((await Equipamento.findById(e3._id)).especificacoes.coef_temp_voc === undefined, 'amarelo continua com a pessoa')
ok((await LeitorCaso.countDocuments()) === 0, 'aprovação automática não vira gabarito')
ok((await aprovarVerdes({ deps: { liberacoes: async () => ({ modulo: { liberado: false }, inversor: { liberado: false } }) } })).length === 0, 'medição venceu: para mesmo com a chave ligada')
await desfazerAutomatica(p1._id, 'dono')
const volta = await Equipamento.findById(e1._id).lean()
ok(volta.especificacoes.coef_temp_voc === undefined && volta.especificacoes.voc === 51.6 && !volta.fonte_dados?.coef_temp_voc, 'desfazer devolve o cadastro ao que era')
ok(await recusa(desfazerAutomatica(p1._id), 'JA_DECIDIDA'), 'desfazer duas vezes: recusado')
const [e4, p4] = await criar('HN18N-72H575W', completo)
await aprovarVerdes()
await Equipamento.updateOne({ _id: e4._id }, { $set: { 'especificacoes.coef_temp_voc': -0.28 } })
ok(await recusa(desfazerAutomatica(p4._id), 'NADA_A_APLICAR'), 'mexeram depois: não desfaz por cima')
const verde = { nivel: 'verde', recomenda: 'aprovar', aprovar: ['voc'] }
ok(!podeSozinha({ novo: true, veredito: verde, campos: [{ key: 'voc', atual: null }] }, { especificacoes: {} }, mesmoValor) && !podeSozinha({ veredito: verde, campos: [] }, { especificacoes: {} }, mesmoValor) && !podeSozinha({ veredito: verde }, null, mesmoValor), 'cadastro novo, campo ausente ou equipamento sumido: nunca sozinha')

// Ficha de modelo parecido, marcada ao aprovar: cadastro avisa e não vira gabarito.
await mudarChave(false, 'dono')
const { aprovarProposta } = await import('../../services/safiraService.js')
const [e5, p5] = await criar('HN18N-72H570W', completo)
await aprovarProposta(p5._id, ['coef_temp_voc'], 'dono', { aproximada: true })
const marcado = await Equipamento.findById(e5._id).lean()
ok(marcado.ficha_aproximada?.modelo_da_ficha === 'HN18N-72H570W' && marcado.ficha_aproximada.por === 'dono', 'aprovar como aproximada marca o cadastro')
await new Promise((r) => setTimeout(r, 200))
ok((await LeitorCaso.countDocuments()) === 0, 'ficha aproximada não vira gabarito')

// ─── 5. Sino ─────────────────────────────────────────────────────────────────
const u = (email, perfil, extra = {}) => User.collection.insertOne({ email, nome: email, perfil, ativo: true, ...extra })
await u('a@x', 'administrador'); await u('e@x', 'engenheiro'); await u('c@x', 'comercial'); await u('d@x', 'administrador', { ativo: false })
ok(await avisarNoSino({ novas: 0, sozinhas: 0 }) === 0 && await Notificacao.countDocuments() === 0, 'rodada sem novidade não avisa')
ok(await avisarNoSino({ novas: 1 }) === 2, 'avisa administrador e engenheiro ativos, não o comercial')
await avisarNoSino({ novas: 2 })
ok(await Notificacao.countDocuments() === 2, 'aviso novo substitui o não lido (sem acumular)')
const av = await Notificacao.findOne().lean()
ok(av.link === '/equipamentos/safira' && /esperam? você/.test(av.titulo), `texto: ${av.titulo} — ${av.mensagem}`)
ok(avisoDaSafira({ abertas: [{ equipamento_id: 1, veredito: { nivel: 'verde' } }, { equipamento_id: 1, veredito: { nivel: 'amarelo' } }], novas: 1 }).titulo === 'Safira: 1 equipamento espera você', 'mesmo equipamento conta uma vez')
ok(avisoDaSafira({ sozinhas: 2 }).titulo === 'Safira completou 2 cadastros', 'só automáticas: avisa o que fez')
await aposRodada([{ status: 'pendente', equipamento_id: e3._id }]); await aposRodada(null)
ok(true, 'fim da rodada nunca lança')

await mongoose.disconnect(); await mongod.stop()
console.log(falhas ? `\n${falhas} falha(s)` : '\nsafiraMedicao: tudo certo'); process.exit(falhas ? 1 : 0)
