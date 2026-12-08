/**
 * entrega.check.js — 2026-12-08
 *
 * Execução da obra e As-Built:
 *   1. medição de comissionamento validada (faixa física, ao menos um valor);
 *   2. datas da obra (conclusão sem início / antes do início: recusa);
 *   3. comissionar exige número de série; passa a "operacional"; medição e histórico;
 *   4. As-Built só com Executivo emitido e todos os conversores com série e comissionados;
 *      conteúdo sem a senha do datalogger;
 *   5. marco as_built: mesma régua do Executivo; extras entram no hash;
 *   6. RBAC: ver = qualquer área do projeto; mexer = Engenharia.
 *
 *   node backend/src/dominio/__checks__/entrega.check.js
 */
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { ProjetoFV } from '../../models/ProjetoFV.js'
import { CongelamentoTecnico } from '../../models/CongelamentoTecnico.js'
import { AtivoEquipamento } from '../../models/AtivoEquipamento.js'
import { EnvioCampo } from '../../models/EnvioCampo.js'
import { validarMedicao, estadoEntrega, salvarExecucao, comissionarAtivo, conteudoAsBuilt } from '../../services/entregaService.js'
import { impedimentoDoMarco, montarCongelamento } from '../memorial/congelamento.js'
import { classificarProjetosFV } from '../../services/rbacRotas.js'

process.env.ENCRYPTION_KEY ??= 'a'.repeat(64)
let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const tenta = async (fn) => { try { await fn(); return null } catch (e) { return e } }

// ── 1. medição ────────────────────────────────────────────────────────────────
ok(validarMedicao({ voc: '412,5', iac: 22 }).medicao.voc === 412.5, 'Voc com vírgula vira número')
ok((await tenta(() => validarMedicao({}))).codigo === 'SEM_MEDICAO', 'sem nenhum valor: recusa')
ok((await tenta(() => validarMedicao({ voc: 3000 }))).codigo === 'MEDICAO_INVALIDA', 'Voc 3000 V: fora do possível')
ok((await tenta(() => validarMedicao({ isc: -1 }))).codigo === 'MEDICAO_INVALIDA', 'corrente negativa: recusa')

// ── 5. marco as_built (puro) ──────────────────────────────────────────────────
ok(impedimentoDoMarco('as_built', { situacao: 'nao_conforme', conclusao: { nao_conformes: ['x'] } })?.codigo === 'MEMORIAL_NAO_CONFORME', 'As-Built com memorial não conforme: recusa')
ok(impedimentoDoMarco('as_built', { situacao: 'completo' }) === null, 'As-Built com memorial completo: pode')
const c1 = montarCongelamento({ marco: 'as_built', revisao: 0, unifilar: null, memorial: {}, em: new Date(0), extras: { ativos: { a: 1 } } })
const c2 = montarCongelamento({ marco: 'as_built', revisao: 0, unifilar: null, memorial: {}, em: new Date(0), extras: { ativos: { a: 2 } } })
ok(c1.ativos?.a === 1 && c1.hash !== c2.hash, 'ativos entram no conteúdo e no hash')

// ── 6. RBAC ───────────────────────────────────────────────────────────────────
ok(classificarProjetosFV({ method: 'GET', path: '/p1/entrega' })?.modo === 'qualquer', 'ver a entrega: qualquer área do projeto')
const r1 = classificarProjetosFV({ method: 'POST', path: '/p1/entrega/ativos/a1/comissionar' })
const r2 = classificarProjetosFV({ method: 'POST', path: '/p1/asbuilt/emitir' })
ok(r1?.chaves?.join() === 'fv.engenharia' && r2?.chaves?.join() === 'fv.engenharia', 'comissionar e emitir As-Built: Engenharia')

// ── banco ─────────────────────────────────────────────────────────────────────
const srv = await MongoMemoryServer.create()
await mongoose.connect(srv.getUri())
try {
  const EMP = new mongoose.Types.ObjectId()
  const arranjos = [{ id: 'arr-1', nome: 'Telhado',
    paineis: [{ modelo: 'MOD-600', fabricante: 'Fictícia', quantidade: 10, potencia_wp: 600 }],
    inversores: [{ modelo: 'INV-5K', fabricante: 'Fictícia', quantidade: 1, tipo: 'string' }, { modelo: 'MIC-2000', fabricante: 'Fictícia', quantidade: 1, tipo: 'microinversor' }] }]
  const { insertedId: pid } = await ProjetoFV.collection.insertOne({ nome: 'Obra', empresa_id: EMP, arranjos })
  const base = { projetoId: pid, empresaId: EMP }

  // 2. datas — início = 1º envio ao instalador (não se digita)
  let e = await tenta(() => salvarExecucao({ ...base, dados: { conclusao_em: '2026-12-10' } }))
  ok(e?.codigo === 'SEM_INICIO', 'conclusão sem envio ao instalador: recusa')
  const envio1 = new Date('2026-12-03T12:00:00Z')
  const envioBase = { empresa_id: EMP, projeto_id: pid, congelamento_id: new mongoose.Types.ObjectId(), revisao: 1,
    instalador: { usuario_id: new mongoose.Types.ObjectId() }, expira_em: new Date('2027-01-01') }
  await EnvioCampo.collection.insertMany([
    { ...envioBase, token_hash: 'b', criado_em: new Date('2026-12-06T12:00:00Z') },
    { ...envioBase, token_hash: 'a', criado_em: envio1 },
  ])
  e = await tenta(() => salvarExecucao({ ...base, dados: { conclusao_em: '2026-12-01' } }))
  ok(e?.codigo === 'DATAS_INVERTIDAS', 'conclusão antes do 1º envio: recusa')
  await salvarExecucao({ ...base, dados: { inicio_em: '2026-11-01', observacoes: 'telhado ok' }, por: 'eng@teste.invalid' })
  await salvarExecucao({ ...base, dados: { conclusao_em: '2026-12-05' }, por: 'eng@teste.invalid' })
  const pj = await ProjetoFV.findById(pid).lean()
  ok(pj.execucao.inicio_em?.getTime() === envio1.getTime(), 'início = 1º envio; o digitado é ignorado')
  ok(pj.execucao.conclusao_em && pj.execucao.observacoes === 'telhado ok', 'campo ausente não apaga o que já estava')
  e = await tenta(() => estadoEntrega({ projetoId: pid, empresaId: new mongoose.Types.ObjectId() }))
  ok(e?.status === 404, 'outra empresa não vê a obra')

  // estado inicial: gera os ativos, sem executivo
  let st = await estadoEntrega(base)
  ok(st.conversores.length === 2 && st.conversores.map((a) => a.codigo).sort().join() === 'INV-01,MIC-01', 'ativos gerados: INV-01 e MIC-01')
  ok(st.execucao.inicio_em?.getTime() === envio1.getTime(), 'estado: início do 1º envio')
  ok(st.pendencias_asbuilt.some((x) => /Executivo/.test(x)) && st.pendencias_asbuilt.some((x) => /série/.test(x)), 'pendências: Executivo e números de série')
  e = await tenta(() => conteudoAsBuilt(pj))
  ok(e?.codigo === 'ASBUILT_INCOMPLETO', 'As-Built incompleto: recusa com o que falta')

  // 3. comissionar
  const inv = st.conversores.find((a) => a.codigo === 'INV-01')
  const mic = st.conversores.find((a) => a.codigo === 'MIC-01')
  e = await tenta(() => comissionarAtivo({ ...base, ativoId: inv._id, dados: { voc: 400 } }))
  ok(e?.codigo === 'SEM_SERIE', 'sem número de série: não comissiona')
  await AtivoEquipamento.updateOne({ _id: inv._id }, { $set: { numero_serie: 'SN1', status: 'instalado', 'monitoramento.senha': 'cifrada' } })
  await AtivoEquipamento.updateOne({ _id: mic._id }, { $set: { numero_serie: 'SN2' } })
  const r = await comissionarAtivo({ ...base, ativoId: inv._id, dados: { voc: '400', iac: 21.5, observacao: 'ok' }, por: 'eng@teste.invalid' })
  ok(r.status === 'operacional' && r.medicao.voc === 400, 'comissionado: operacional, medição gravada')
  const doc = await AtivoEquipamento.findById(inv._id).lean()
  ok(doc.medicoes.at(-1).tipo === 'COMISSIONAMENTO' && doc.historico.at(-1).status_para === 'operacional' && doc.comissionado_por === 'eng@teste.invalid', 'histórico e quem comissionou')

  st = await estadoEntrega(base)
  ok(st.resumo.com_serie === 2 && st.resumo.comissionados === 1, `resumo: 2 com série, 1 comissionado (${JSON.stringify(st.resumo)})`)
  ok(st.pendencias_asbuilt.some((x) => /comissionamento: MIC-01/.test(x)), 'pendência: MIC-01 sem comissionamento')

  // 4. As-Built completo
  await CongelamentoTecnico.collection.insertOne({ empresa_id: EMP, projeto_id: pid, marco: 'executivo_emitido', revisao: 2, criado_em: new Date(), hash: 'h',
    lista_material: { impedimento: null, itens: [{ grupo: 'CC', descricao: 'Cabo solar 6 mm²', unidade: 'm', quantidade: null, material: { descricao: 'Cabo solar 6mm² 1,8kV', preco: 9.9 } }] } })
  await comissionarAtivo({ ...base, ativoId: mic._id, dados: { potencia: 1800 }, por: 'eng@teste.invalid' })
  st = await estadoEntrega(base)
  ok(st.pendencias_asbuilt.join() === 'Lista de material da obra não foi fechada pelo instalador.', 'falta só a lista da obra fechada')
  await ProjetoFV.updateOne({ _id: pid }, { $set: { lista_obra: { revisao: 2, itens: [{ id: 'p1', origem: 'projeto', descricao: 'Cabo', unidade: 'm', qtd_projeto: 25, qtd_real: 30 }], fechada: { em: new Date(), por: 'campo:Zé', hash: 'x' } } } })
  st = await estadoEntrega(base)
  ok(st.pendencias_asbuilt.length === 0 && st.executivo.revisao === 2, 'tudo pronto: sem pendências; Executivo Rev 02')
  const conteudo = await conteudoAsBuilt(await ProjetoFV.findById(pid).lean())
  ok(conteudo.ativos.lista_obra?.fechada?.por === 'campo:Zé' && conteudo.ativos.lista_obra.itens[0].qtd_real === 30, 'As-Built guarda a lista da obra fechada')
  ok(conteudo.executivo_revisao === 2 && conteudo.ativos.conversores.length === 2 && conteudo.ativos.modulos[0]?.quantidade === 10, 'conteúdo: revisão de origem, conversores e módulos')
  ok(!JSON.stringify(conteudo).includes('cifrada') && conteudo.ativos.conversores.find((a) => a.codigo === 'INV-01').senha_definida === true, 'As-Built sem a senha (só senha_definida)')
  ok(conteudo.ativos.execucao?.conclusao_em != null, 'datas da obra no As-Built')
} finally {
  await mongoose.disconnect()
  await srv.stop()
}
console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo')
process.exit(falhas ? 1 : 0)
