/**
 * safiraFicha.check.js — 2026-12-07
 *
 * Safira com ficha enviada pelo operador (caso AUXSOL ASN-*SL-G2-PRO):
 *   1. alertas: "32A/18A" = MPPTs com correntes diferentes; MPPT × entradas incoerente;
 *   2. valor revisado: "2/1" → [2, 1]; "18" → 18; texto fica texto;
 *   3. PDF com 3 modelos fora do catálogo → 3 propostas de cadastro NOVO, nada gravado;
 *      modelo já no catálogo → proposta de completar o existente;
 *   4. aprovar novo: cria o equipamento só com os campos marcados e os valores
 *      corrigidos na revisão; segunda aprovação do mesmo modelo é recusada.
 *
 *   node backend/src/dominio/__checks__/safiraFicha.check.js
 */
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { alertasDaFicha, valorRevisado, urlDaSerie, escolherAlvos } from '../safira/safira.js'
import { SafiraProposta, STATUS_PROPOSTA } from '../../models/Safira.js'
import { Equipamento } from '../../models/Equipamento.js'
import { propostasPorFicha, aprovarProposta, ErroSafira, executarRodada } from '../../services/safiraService.js'
import { SafiraExecucao } from '../../models/Safira.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

const TEXTO = 'Corrente Máx. (Impp)\nCorrente Máx. Curto Circuito (Isc)\n32A/18A\n40A/23A\n32A/18A'
const esp = (kw, iac) => ({
  potencia_kw: kw, potencia_maxima_kw: kw * 2, corrente_ac_saida: iac, tensao_ac: '220/230/240', fases: 1,
  n_mppts: 3, strings_por_mppt: 2, entradas_por_mppt: [2, 2, 2], tipo_topologia: 'STRING',
  tensao_max_entrada: 550, tensao_mppt_min: 40, tensao_mppt_max: 520, corrente_max_por_mppt: 32, corrente_isc_max: 40,
})

// ── 1. alertas ────────────────────────────────────────────────────────────────
const a = alertasDaFicha('inversor', esp(7.5, 34), TEXTO)
ok(a.some((x) => x.includes('32 A / 18 A') && x.includes('40 A / 23 A')), 'correntes diferentes por MPPT viram alerta (32/18 e 40/23)')
ok(alertasDaFicha('inversor', esp(7.5, 34), '32A/32A').every((x) => !x.includes('correntes diferentes')), 'mesma corrente nos dois lados não alerta')
ok(alertasDaFicha('inversor', { n_mppts: 2, entradas_por_mppt: [2, 2, 2] }, '').some((x) => x.includes('incoerente')), '2 MPPTs com 3 entradas listadas → incoerente')
ok(alertasDaFicha('inversor', { potencia_kw: 7.5, potencia_maxima_kw: 7500 }, '').some((x) => x.includes('potencia_maxima_kw')), 'valor suspeito da auditoria entra nos alertas')

// ── 2. valor revisado ─────────────────────────────────────────────────────────
ok(JSON.stringify(valorRevisado('entradas_por_mppt', '2/1')) === '[2,1]', '"2/1" → [2, 1]')
ok(valorRevisado('entradas_por_mppt', '2/x') === null, 'entradas inválidas → ignora')
ok(valorRevisado('corrente_max_por_mppt', '18') === 18 && valorRevisado('corrente_ac_saida', '36,4') === 36.4, 'número com vírgula vira número')
ok(valorRevisado('tensao_ac', '220/230') === '220/230' && valorRevisado('x', '  ') === null, 'texto fica texto; vazio = sem revisão')

// ── 5. ficha da série (caso SAJ R5-*-S2) ──────────────────────────────────────
const URL_SERIE = 'https://saj.example/R5-3K-8K-S2.pdf'
const FICHAS = [{ tipo: 'inversor', url: URL_SERIE, variantes: ['R5-3K-S2-15', 'R5-3.6K-S2-15', 'R5-6K-S2-15', 'R5-8K-S2-15'] }]
ok(urlDaSerie({ tipo: 'inversor', modelo: 'R5-3K-S2' }, FICHAS) === URL_SERIE, 'R5-3K-S2 coberto pela variante R5-3K-S2-15')
ok(urlDaSerie({ tipo: 'inversor', modelo: 'R5-3.6K-S2' }, FICHAS) === URL_SERIE, 'R5-3.6K-S2 coberto')
ok(urlDaSerie({ tipo: 'inversor', modelo: 'R5-5K-S2' }, FICHAS) === null, 'modelo fora da lista do PDF não usa a ficha')
ok(urlDaSerie({ tipo: 'modulo', modelo: 'R5-3K-S2' }, FICHAS) === null, 'outro tipo não usa a ficha')
ok(urlDaSerie({ tipo: 'inversor', modelo: 'R5' }, FICHAS) === null, 'chave curta demais não casa')
const saj = { _id: 'a1', tipo: 'inversor', fabricante: 'SAJ', modelo: 'R5-3K-S2', especificacoes: { potencia_kw: 3, n_mppts: 2, tipo_topologia: 'STRING' } }
const ultimaSemFicha = new Map([['a1', { status: 'sem_ficha', criada_em: new Date() }]])
ok(escolherAlvos([saj], ultimaSemFicha).length === 0, 'sem ficha há 1 dia e nenhuma série: espera 30 dias')
ok(escolherAlvos([saj], ultimaSemFicha, { fichasDeSerie: FICHAS }).length === 1, 'sem ficha, mas a série foi achada para um irmão: pesquisa já')

// ── 3 e 4. banco em memória ───────────────────────────────────────────────────
const srv = await MongoMemoryServer.create()
await mongoose.connect(srv.getUri())
try {
  const itens = [['ASN-7.3SL-G2-PRO', 7.3, 40], ['ASN-7.5SL-G2-PRO', 7.5, 34], ['ASN-8SL-G2-PRO', 8, 36.4]]
    .map(([modelo, kw, iac]) => ({ fabricante: 'AUXSOL', modelo, tipo: 'inversor', especificacoes: esp(kw, iac) }))
  const extrair = async () => ({ r: { ok: true, itens }, texto: TEXTO })

  const r = await propostasPorFicha({ buffer: Buffer.from('%PDF'), arquivo: 'auxsol.pdf', tipo: 'inversor', deps: { extrair } })
  ok(r.propostas.length === 3 && r.propostas.every((p) => p.novo && p.status === STATUS_PROPOSTA.PENDENTE), '3 modelos fora do catálogo → 3 propostas de cadastro novo')
  ok(r.propostas.every((p) => p.alertas.some((x) => x.includes('32 A / 18 A'))), 'cada proposta leva o alerta de MPPT')
  ok(r.propostas.every((p) => !('especificacoes_ficha' in p)), 'resposta sem as especificações brutas')
  ok(await Equipamento.countDocuments() === 0, 'nada gravado no catálogo antes de aprovar')

  const p75 = r.propostas.find((p) => p.modelo === 'ASN-7.5SL-G2-PRO')
  const campos = p75.campos.map((c) => c.key).filter((k) => k !== 'tensao_mppt_min')
  const valores = { n_mppts: '2', entradas_por_mppt: '2/1', strings_por_mppt: '2/1', corrente_max_por_mppt: '18', corrente_isc_max: '23', potencia_maxima_kw: '7.5' }
  const ap = await aprovarProposta(String(p75._id), campos, 'teste', { valores })
  const eq = await Equipamento.findById(ap.equipamento_id).lean()
  ok(ap.criado && eq?.fabricante === 'AUXSOL' && eq?.modelo === 'ASN-7.5SL-G2-PRO', 'aprovar cria o equipamento AUXSOL ASN-7.5SL-G2-PRO')
  const e = eq?.especificacoes ?? {}
  ok(Number(e.corrente_max_por_mppt) === 18 && Number(e.corrente_isc_max) === 23, 'valores corrigidos na revisão gravados (18 A / Isc 23 A)')
  ok(Number(e.n_mppts) === 2 && JSON.stringify(e.entradas_por_mppt) === '[2,1]', 'MPPT corrigido: 2 MPPTs, entradas [2, 1]')
  ok(e.tensao_mppt_min == null, 'campo desmarcado não entra')
  ok(eq?.fonte_dados?.corrente_max_por_mppt?.fonte === 'safira' && eq?.fonte_dados?.corrente_max_por_mppt?.arquivo === 'auxsol.pdf', 'fonte anotada: safira + arquivo')
  const pDepois = await SafiraProposta.findById(p75._id).lean()
  ok(pDepois.status === STATUS_PROPOSTA.APROVADA && String(pDepois.equipamento_id) === ap.equipamento_id, 'proposta aprovada aponta o equipamento criado')

  // Mesma ficha de novo: o 7.5 agora é do catálogo → proposta de completar, não cadastro novo.
  const r2 = await propostasPorFicha({ buffer: Buffer.from('%PDF'), arquivo: 'auxsol.pdf', tipo: 'inversor', deps: { extrair } })
  const de75 = r2.propostas.find((p) => p.modelo === 'ASN-7.5SL-G2-PRO')
  ok(de75 && !de75.novo && String(de75.equipamento_id) === ap.equipamento_id, 'modelo já cadastrado → proposta sobre o existente')

  // Outra proposta nova do mesmo modelo (a da 1ª leitura para o 8SL foi aprovada antes por outro caminho).
  const p8 = r.propostas.find((p) => p.modelo === 'ASN-8SL-G2-PRO')
  const p8b = r2.propostas.find((p) => p.modelo === 'ASN-8SL-G2-PRO')
  await aprovarProposta(String(p8._id), ['potencia_kw'], 'teste')
  let recusa = null
  try { await aprovarProposta(String(p8b._id), ['potencia_kw'], 'teste') } catch (x) { recusa = x }
  // 2026-12-31: em vez de travar em "Já existe", vira proposta de completar o cadastro existente.
  ok(recusa instanceof ErroSafira && recusa.codigo === 'CONVERTIDA', 'segundo cadastro novo do mesmo modelo não duplica: vira "completar" (CONVERTIDA)')

  let semFab = null
  const p73 = r.propostas.find((p) => p.modelo === 'ASN-7.3SL-G2-PRO')
  try { await aprovarProposta(String(p73._id), ['potencia_kw'], 'teste', { identidade: { fabricante: '' } }) } catch (x) { semFab = x }
  ok(semFab?.codigo === 'SEM_FABRICANTE', 'fabricante apagado na revisão → recusa')

  // Rodada: o SAJ "sem ficha" usa a ficha da série achada para o irmão, sem ir à web.
  const eqSaj = await Equipamento.create({ tipo: 'inversor', fabricante: 'SAJ', modelo: 'R5-3K-S2', especificacoes: { potencia_kw: 3, n_mppts: 2, tipo_topologia: 'STRING', entradas_por_mppt: [1, 1] } })
  await SafiraProposta.create({ equipamento_id: new mongoose.Types.ObjectId(), tipo: 'inversor', fabricante: 'SAJ', modelo: 'R5-8K-S2', status: 'aprovada',
    fonte: { origem: 'busca_web', url: URL_SERIE }, variantes: FICHAS[0].variantes })
  await SafiraProposta.create({ equipamento_id: eqSaj._id, tipo: 'inversor', fabricante: 'SAJ', modelo: 'R5-3K-S2', status: 'sem_ficha', criada_em: new Date() })
  const pedidas = []
  const buscarFicha = async ({ url }) => {
    pedidas.push(url ?? 'web')
    if (url !== URL_SERIE) throw new Error('não devia ir à web')
    return { origem: 'url_informada', url, variantes: FICHAS[0].variantes, modelo_ficha: 'R5-3K-S2-15', fabricante_ficha: 'SAJ',
      especificacoes: { potencia_kw: 3, corrente_max_por_mppt: 15, corrente_isc_max: 18.75, corrente_ac_saida: 13.6 } }
  }
  const ex = await SafiraExecucao.create({ gatilho: 'manual' })
  await executarRodada(ex._id, { ids: [String(eqSaj._id)], deps: { buscarFicha, intervaloMs: 0 } })
  const pSaj = await SafiraProposta.findOne({ equipamento_id: eqSaj._id }).sort({ criada_em: -1 }).lean()
  ok(pedidas.join() === URL_SERIE, 'rodada foi direto à ficha da série (sem busca na web)')
  ok(pSaj?.status === 'pendente' && pSaj.fonte?.origem === 'ficha_da_serie' && pSaj.campos.some((c) => c.key === 'corrente_max_por_mppt' && c.proposto === 15),
    'proposta do R5-3K-S2 com corrente por MPPT, fonte = ficha da série')

  let vazia = null
  try { await propostasPorFicha({ buffer: Buffer.from('%PDF'), tipo: 'inversor', deps: { extrair: async () => ({ r: { itens: [] }, texto: '' }) } }) } catch (x) { vazia = x }
  ok(vazia?.codigo === 'EXTRACAO_VAZIA', 'ficha sem modelo legível → EXTRACAO_VAZIA')
} finally {
  await mongoose.disconnect(); await srv.stop()
}

console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo.')
process.exit(falhas ? 1 : 0)
