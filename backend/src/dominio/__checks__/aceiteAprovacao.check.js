/**
 * aceiteAprovacao.check.js — 2026-12-01
 *
 * Aceitar = aprovar e congelar; cancelar = desfazer os dois.
 *
 *   1. aceitar leva o rascunho a APROVADO e gera a Baseline;
 *   2. sem orçamento, o aceite não acontece (erro, nada gravado);
 *   3. cancelar: orçamento CANCELADO, Baseline revogada (não apagada),
 *      rascunho novo com o mesmo conteúdo, projeto descongelado;
 *   4. reaceitar após cancelar gera NOVA Baseline (índice parcial);
 *   5. a Baseline continua imutável fora da revogação;
 *   6. migração do índice antigo;
 *   7. envio de uma opção só restringe o snapshot.
 *
 *   node backend/src/dominio/__checks__/aceiteAprovacao.check.js
 */
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'

import { ProjetoFV } from '../../models/ProjetoFV.js'
import { Cotacao } from '../../models/Cotacao.js'
import { Orcamento } from '../../models/Orcamento.js'
import {
  Baseline, migrarIndicesBaseline, INDICE_BASELINE_ANTIGO, INDICE_BASELINE_VIGENTE,
} from '../../models/Baseline.js'
import { Cliente } from '../../models/Cliente.js'
import { CotacaoService } from '../../services/CotacaoService.js'
import { OrcamentoService } from '../../services/OrcamentoService.js'
import { BaselineService } from '../../services/BaselineService.js'
import { AceitePropostaService } from '../../services/AceitePropostaService.js'
import { montarSnapshotDaProposta } from '../../services/EnvioPropostaService.js'
import { resolverCongelamento } from '../congelamento/resolverCongelamento.js'
void Cliente

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const secao = (t) => console.log(`\n── ${t}`)
async function capturar(fn) { try { await fn(); return null } catch (e) { return e } }

async function main() {
  const mongod = await MongoMemoryServer.create()
  await mongoose.connect(mongod.getUri())
  await Promise.all([Cotacao.init(), Orcamento.init(), Baseline.init()])

  const empresa_id = new mongoose.Types.ObjectId()
  const grupo = new mongoose.Types.ObjectId()
  const mk = (n) => ProjetoFV.create({
    nome: `Opção ${n}`, clienteId: new mongoose.Types.ObjectId(),
    empresa_id, proposta_grupo_id: grupo, opcao_numero: n, opcao_rotulo: `Opção 0${n}`,
  })
  const o1 = await mk(1)
  const o2 = await mk(2)
  const envio = {
    enviada: true, vigente: true,
    ultimo: {
      share_id: 'S1', snapshot_hash: 'h',
      snapshot: { opcoes: [{ projeto_ref: String(o1._id) }, { projeto_ref: String(o2._id) }] },
    },
  }

  const cot = await CotacaoService.criar({
    empresa_id, projeto_ref: o1._id, tecnologia: 'micro',
    premissas: { consumo_kwh_mes: 800 }, criado_por: 'check',
  })
  await OrcamentoService.criar({
    empresa_id, projeto_ref: o1._id, cotacao_ref: cot._id, numero: 'ORC-1',
    itens: [{ descricao: 'Kit 16 placas / 4 micros', tipo: 'material', quantidade: 1, valor_unitario_r: 25000 }],
    condicoes: { validade_dias: 15 }, criado_por: 'check',
  })
  const filtro1 = { projeto_ref: o1._id, empresa_id }
  const irmas = () => ProjetoFV.find({ proposta_grupo_id: grupo }).lean()

  secao('1 · Aceitar aprova e congela')
  const r1 = await AceitePropostaService.aceitar({
    projeto: o1, irmas: await irmas(), envio, origem: 'interno', por: 'ana',
    evidencia: { usuario: 'ana' },
  })
  ok(r1.repetido === false && r1.aprovacao?.orcamento?.estado === 'APROVADO', 'orçamento foi a APROVADO no aceite')
  ok(!!r1.aprovacao?.baseline?._id, 'Baseline gerada no aceite')
  const p1 = await ProjetoFV.findById(o1._id).lean()
  ok(p1.proposta_aceite?.aceita === true, 'aceite gravado')
  ok((await resolverCongelamento(p1)).congelado === true, 'projeto congelado')
  const rep = await AceitePropostaService.aceitar({
    projeto: await ProjetoFV.findById(o1._id), irmas: await irmas(), envio, origem: 'interno',
  })
  ok(rep.repetido === true, 'reaceitar a mesma opção é idempotente')

  secao('2 · Cancelar desfaz a aprovação')
  const canc = await AceitePropostaService.cancelar({
    projeto: await ProjetoFV.findById(o1._id), usuario: 'ana', motivo: 'concessionária recusou',
  })
  ok(!!canc.revogacao?.rascunho, 'cancelamento devolve o rascunho novo')
  const orcs = await Orcamento.find({ projeto_ref: o1._id }).sort({ createdAt: 1 }).lean()
  const cancelado = orcs.find((o) => o.estado === 'CANCELADO')
  const rasc = orcs.find((o) => o.estado === 'RASCUNHO')
  ok(!!cancelado && /Aceite cancelado: concessionária recusou/.test(cancelado.motivo_encerramento ?? ''),
    'aprovado → CANCELADO com motivo')
  ok(!!rasc && rasc.itens[0]?.descricao === 'Kit 16 placas / 4 micros' && rasc.versao === 2,
    'rascunho novo, mesmo conteúdo, versão 2')
  const bls = await Baseline.find({ projeto_ref: o1._id }).lean()
  ok(bls.length === 1 && bls[0].revogada === true && !!bls[0].motivo_revogacao, 'Baseline revogada, não apagada')
  ok((await BaselineService.doProjeto(filtro1)) === null, 'Gate não vê a revogada')
  const p1c = await ProjetoFV.findById(o1._id).lean()
  ok((await resolverCongelamento(p1c)).congelado === false, 'projeto descongelado (editável)')
  ok(p1c.proposta_aceite?.aceita === false && p1c.proposta_aceite_historico?.length === 1, 'aceite no histórico')
  const eNada = await capturar(() => AceitePropostaService.cancelar({ projeto: o2 }))
  ok(eNada?.codigo === 'OPCAO_NAO_ACEITA', 'cancelar opção não aceita: OPCAO_NAO_ACEITA')

  secao('3 · Sem orçamento, não há aceite')
  const irmas2 = await irmas()
  const e2 = await capturar(() => AceitePropostaService.aceitar({ projeto: o2, irmas: irmas2, envio, origem: 'interno' }))
  ok(e2?.codigo === 'ORCAMENTO_AUSENTE', `erro ORCAMENTO_AUSENTE (${e2?.codigo})`)
  ok((await ProjetoFV.findById(o2._id).lean()).proposta_aceite?.aceita !== true, 'aceite NÃO gravado')

  secao('4 · Reaceitar gera nova Baseline')
  const r4 = await AceitePropostaService.aceitar({
    projeto: await ProjetoFV.findById(o1._id), irmas: await irmas(), envio,
    origem: 'cliente', por: 'cliente (link)', evidencia: { token: 't' },
  })
  ok(!!r4.aprovacao?.baseline?._id && String(r4.aprovacao.baseline._id) !== String(bls[0]._id), 'segunda Baseline criada')
  ok((await Baseline.countDocuments({ projeto_ref: o1._id })) === 2, 'histórico: 2 Baselines (1 revogada, 1 vigente)')
  ok(String((await BaselineService.doProjeto(filtro1))?._id) === String(r4.aprovacao.baseline._id), 'Gate vê só a vigente')

  secao('4b · Aceite antigo sem aprovação: reaceitar aprova')
  const o3 = await ProjetoFV.create({ nome: 'Legado', clienteId: new mongoose.Types.ObjectId(),
    empresa_id, proposta_grupo_id: new mongoose.Types.ObjectId(), opcao_numero: 1, opcao_rotulo: 'Opção 01' })
  const cot3 = await CotacaoService.criar({ empresa_id, projeto_ref: o3._id, tecnologia: 'string', criado_por: 'check' })
  await OrcamentoService.criar({ empresa_id, projeto_ref: o3._id, cotacao_ref: cot3._id,
    itens: [{ descricao: 'Kit', tipo: 'material', quantidade: 1, valor_unitario_r: 1000 }], criado_por: 'check' })
  await ProjetoFV.updateOne({ _id: o3._id }, { $set: { proposta_aceite: { aceita: true, origem: 'interno' } } })
  const r4b = await AceitePropostaService.aceitar({ projeto: await ProjetoFV.findById(o3._id), irmas: [], envio: null, origem: 'interno' })
  ok(r4b.repetido === true && r4b.aprovacao?.orcamento?.estado === 'APROVADO', 'aceite legado: aprovado e congelado ao reaceitar')
  const r4c = await AceitePropostaService.aceitar({ projeto: await ProjetoFV.findById(o3._id), irmas: [], envio: null, origem: 'interno' })
  ok(r4c.repetido === true && r4c.aprovacao === null, 'de novo: nada a fazer')

  secao('5 · Imutabilidade fora da revogação')
  const doc = await Baseline.findById(r4.aprovacao.baseline._id)
  doc.hash = 'adulterado'
  await doc.save().catch(() => {})
  ok((await Baseline.findById(doc._id).lean()).hash !== 'adulterado', 'hash não muda')
  const rev = await Baseline.findById(bls[0]._id)
  rev.revogada = false
  const eDes = await capturar(() => rev.save())
  ok(eDes?.codigo === 'BASELINE_IMUTAVEL', 'revogação não se desfaz')
  ok(!!(await capturar(() => Baseline.updateOne({ _id: doc._id }, { revogada: true }))), 'updateOne segue negado')
  const eDup = await capturar(() => Baseline.create({
    projeto_ref: o1._id, orcamento_ref: new mongoose.Types.ObjectId(),
    cotacao_ref: cot._id, conteudo: { x: 1 }, hash: 'x', congelado_em: new Date(),
  }))
  ok(eDup?.code === 11000, 'duas Baselines vigentes no mesmo projeto: barrado pelo índice')

  secao('6 · Migração do índice')
  const nomes = async () => (await Baseline.collection.indexes()).map((i) => i.name)
  ok((await nomes()).includes(INDICE_BASELINE_VIGENTE), 'índice parcial existe')
  await Baseline.collection.createIndex({ orcamento_ref: 1, projeto_ref: 1 }, { name: INDICE_BASELINE_ANTIGO })
  ok((await nomes()).includes(INDICE_BASELINE_ANTIGO), 'índice antigo simulado')
  ok(await migrarIndicesBaseline(), 'migração roda sem erro')
  ok(!(await nomes()).includes(INDICE_BASELINE_ANTIGO), 'índice antigo removido')
  ok(await migrarIndicesBaseline(), 'idempotente')

  secao('7 · Envio de uma opção só')
  const e7 = await capturar(() => montarSnapshotDaProposta({
    grupoId: grupo, empresaId: empresa_id, opcao_ids: [String(new mongoose.Types.ObjectId())],
  }))
  ok(e7?.codigo === 'OPCAO_FORA_DO_ENVIO', 'opção de fora do grupo: OPCAO_FORA_DO_ENVIO')
  const s7 = await montarSnapshotDaProposta({ grupoId: grupo, empresaId: empresa_id, opcao_ids: [String(o1._id)] })
    .catch((e) => ({ erro: e }))
  ok(s7.conteudo?.opcoes?.length === 1 && s7.conteudo.opcoes[0].projeto_ref === String(o1._id)
    && s7.conteudo.escopo === 'opcao', `snapshot só com a opção pedida, escopo "opcao" (${s7.erro?.message ?? 'ok'})`)

  await mongoose.disconnect()
  await mongod.stop()
  console.log(falhas === 0 ? '\nOK — aceite aprova e congela; cancelar revoga sem apagar.' : `\n${falhas} FALHA(S).`)
  process.exit(falhas === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); process.exit(1) })
