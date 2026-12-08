/**
 * safiraFila.check.js — 2026-12-08
 *
 * Por que a Safira não corrigia (diagnóstico de produção, 08/12):
 *   1. 4 rodadas seguidas com 15/15 "erro" (Gemini 429, Anthropic sem crédito):
 *      erro voltava em toda rodada e os mesmos 15 módulos (só sem NOCT) tomavam
 *      a fila; 22 cadastros nunca foram pesquisados.
 *   2. Growatt MID 25KTL3-X com entradas [2132, 2132] não era suspeito de nada.
 *   3. Deye SUN2000G3: potência máxima 2000 (W no campo de kW) apontada, mas a
 *      ficha não traz o campo → nunca resolvia. O próprio cadastro prova o valor.
 *   4. Huawei 50KTL-M0 (tri, "220", 76 A) apontado como suspeito sem motivo.
 *   5. Dimensão do módulo (área na homologação) não era pesquisada.
 *
 *   node backend/src/dominio/__checks__/safiraFila.check.js
 */
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { valoresSuspeitos, correcoesInternas, pendenciasDoCadastro, escolherAlvos, prioridade } from '../safira/safira.js'
import { SafiraProposta, SafiraExecucao, STATUS_PROPOSTA } from '../../models/Safira.js'
import { Equipamento } from '../../models/Equipamento.js'
import { executarRodada, aprovarProposta } from '../../services/safiraService.js'
import { ErroFicha } from '../../services/fichaFabricanteService.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const campos = (l) => l.map((x) => x.campo)

const growatt = { _id: 'g', tipo: 'inversor', fabricante: 'Growatt', modelo: 'MID 25KTL3-X', especificacoes: {
  potencia_kw: 25, potencia_maxima_kw: 25, corrente_ac_saida: 36.2, fases: 3, tensao_ac: '220V/380V', n_mppts: 2,
  entradas_por_mppt: [2132, 2132], strings_por_mppt: '2 (MPPT1), 3 (MPPT2)', corrente_max_por_mppt: '32', tipo_topologia: 'STRING' } }
const deye = { _id: 'd', tipo: 'inversor', fabricante: 'Deye', modelo: 'SUN2000G3-US-220', especificacoes: {
  potencia_kw: 2, potencia_maxima_kw: 2000, corrente_ac_saida: 9.1, fases: 1, tensao_ac: '220', n_mppts: 4, entradas_por_mppt: [1, 1, 1, 1] } }
const huawei = { _id: 'h', tipo: 'inversor', fabricante: 'Huawei', modelo: 'SUN2000-50KTL-M0', especificacoes: {
  potencia_kw: 50, potencia_maxima_kw: 55, corrente_ac_saida: 76, fases: 3, tensao_ac: 220, n_mppts: 6, entradas_por_mppt: '2' } }

// ── suspeitos e correções internas ────────────────────────────────────────────
ok(campos(valoresSuspeitos(growatt)).includes('entradas_por_mppt'), 'Growatt [2132, 2132]: entradas suspeitas')
ok(JSON.stringify(correcoesInternas(growatt)) .includes('"proposto":[2,3]'), 'Growatt: correção pelo próprio cadastro → [2, 3]')
ok(correcoesInternas(deye).some((c) => c.key === 'potencia_maxima_kw' && c.proposto === 2), 'Deye: 2000 (W) → 2 kW')
ok(!campos(valoresSuspeitos(huawei)).includes('corrente_ac_saida'), 'Huawei tri "220" 76 A: não é suspeito (220/380)')
ok(!campos(valoresSuspeitos(huawei)).includes('entradas_por_mppt'), 'entradas "2" (todas iguais) com 6 MPPTs: aceito')
ok(campos(valoresSuspeitos({ tipo: 'inversor', especificacoes: { n_mppts: 2, entradas_por_mppt: [2, 2, 2] } })).includes('entradas_por_mppt'), '3 valores para 2 MPPTs: suspeito')
ok(correcoesInternas(huawei).length === 0, 'sem prova no cadastro: nenhuma correção interna')

const modSemDim = { _id: 'm1', tipo: 'modulo', fabricante: 'X', modelo: 'M-600', especificacoes: { potencia_wp: 600, voc: 50, vmp: 42, isc: 15, imp: 14.3, coef_temp_voc: -0.25, noct: 45, fusivel_serie_max: 30 } }
ok(pendenciasDoCadastro(modSemDim).lacunas.complementares.includes('dimensoes'), 'módulo sem dimensão: Safira pesquisa (área da homologação)')
ok(!pendenciasDoCadastro({ ...modSemDim, especificacoes: { ...modSemDim.especificacoes, dimensoes: '2279x1134x30' } }).lacunas.complementares.includes('dimensoes'), 'com dimensão legível: nada a fazer')

// ── fila: prioridade, espera de erro ──────────────────────────────────────────
const agora = new Date('2026-12-08T12:00:00Z')
const soNoct = (id, extra = {}) => ({ _id: id, tipo: 'modulo', fabricante: 'Z', modelo: `Z-${id}`, especificacoes: { potencia_wp: 600, voc: 50, vmp: 42, isc: 15, coef_temp_voc: -0.25, dimensoes: '2279x1134x30', ...extra } })
const kehua = { _id: 'k', tipo: 'inversor', fabricante: 'Kehua', modelo: 'SPI6000', especificacoes: { potencia_kw: 6 } }
const ult = new Map([
  ['n1', { status: 'erro', criada_em: new Date(agora - 3600000) }],   // erro há 1 h
  ['n2', { status: 'erro', criada_em: new Date(agora - 7 * 3600000) }], // erro há 7 h
])
const alvos = escolherAlvos([soNoct('n1'), soNoct('n2'), soNoct('n3'), growatt, kehua], ult, { agora })
const ordem = alvos.map((a) => String(a.equipamento._id))
ok(!ordem.includes('n1'), 'erro há 1 h: espera (6 h)')
ok(ordem.includes('n2'), 'erro há 7 h: volta')
ok(ordem[0] === 'k' && ordem[1] === 'g', `obrigatório (Kehua sem Iac) primeiro, depois correção (Growatt) — veio ${ordem.join(',')}`)
ok(ordem.indexOf('n3') < ordem.indexOf('n2'), 'mesmo nível: nunca pesquisado antes do que já tentou')
ok(prioridade({ equipamento: soNoct('x'), lacunas: { obrigatorios: [], complementares: ['noct'], suspeitos: [] } }) === 4, 'módulo só sem NOCT: fim da fila')
const aprovadaOntem = new Map([['d', { status: 'aprovada', criada_em: new Date(agora - 86400000) }]])
ok(escolherAlvos([deye], aprovadaOntem, { agora }).length === 1, 'correção interna fura a espera de 30 dias (Deye aprovada ontem sem corrigir a potência)')
const corrigidaOntem = new Map([['d', { status: 'rejeitada', criada_em: new Date(agora - 86400000), origem: 'correcao_interna' }]])
ok(escolherAlvos([deye], corrigidaOntem, { agora }).length === 0, 'correção interna já rejeitada: não insiste')

// ── banco: rodada sem cota para; correção aprovada grava ──────────────────────
const srv = await MongoMemoryServer.create()
await mongoose.connect(srv.getUri())
try {
  const g = await Equipamento.create({ tipo: 'inversor', fabricante: 'Growatt', modelo: 'MID 25KTL3-X', preco_sugerido: 0, especificacoes: growatt.especificacoes })
  const d = await Equipamento.create({ tipo: 'inversor', fabricante: 'Deye', modelo: 'SUN2000G3-US-220', preco_sugerido: 0, especificacoes: deye.especificacoes })
  const ms = []
  for (const i of [1, 2, 3, 4]) ms.push(await Equipamento.create({ tipo: 'modulo', fabricante: 'Z', modelo: `Z-60${i}`, preco_sugerido: 0, especificacoes: soNoct(`q${i}`).especificacoes }))
  let chamadas = 0
  const buscarFicha = async () => { chamadas++; throw new ErroFicha('BUSCA_INDISPONIVEL', 'A busca na web não respondeu (gemini: cota gratuita esgotada (429)).') }
  const ex = await SafiraExecucao.create({ gatilho: 'manual', alvos: 0 })
  await executarRodada(ex._id, { deps: { buscarFicha, intervaloMs: 0 } })
  const ps = await SafiraProposta.find({ execucao_id: ex._id }).lean()
  const fim = await SafiraExecucao.findById(ex._id).lean()
  ok(chamadas === 1, `sem cota: uma tentativa só (veio ${chamadas})`)
  ok(ps.filter((p) => p.status === STATUS_PROPOSTA.ERRO).length === 1, 'um único "erro" gravado; os outros módulos não')
  ok(ps.filter((p) => p.fonte?.origem === 'correcao_interna').length === 2, 'Growatt e Deye: propostas de correção mesmo sem busca')
  ok(fim.status === 'concluida' && /próxima rodada/.test(fim.erro ?? ''), `rodada conta quantos ficaram (${fim.erro})`)
  ok(await Equipamento.countDocuments({ 'especificacoes.potencia_maxima_kw': 2000 }) === 1, 'nada gravado no catálogo sem aprovação')

  const pg = ps.find((p) => String(p.equipamento_id) === String(g._id))
  const pd = ps.find((p) => String(p.equipamento_id) === String(d._id))
  await aprovarProposta(pg._id, ['entradas_por_mppt'], 'teste')
  await aprovarProposta(pd._id, ['potencia_maxima_kw'], 'teste')
  const g2 = await Equipamento.findById(g._id).lean()
  const d2 = await Equipamento.findById(d._id).lean()
  ok(JSON.stringify(g2.especificacoes.entradas_por_mppt) === '[2,3]', `aprovado: Growatt entradas = ${JSON.stringify(g2.especificacoes.entradas_por_mppt)}`)
  ok(Number(d2.especificacoes.potencia_maxima_kw) === 2, `aprovado: Deye potência máxima = ${d2.especificacoes.potencia_maxima_kw}`)
  ok(g2.fonte_dados?.entradas_por_mppt?.aprovado_por === 'teste', 'fonte anotada com quem aprovou')
} finally {
  await mongoose.disconnect()
  await srv.stop()
}
console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo')
process.exit(falhas ? 1 : 0)
