/**
 * safira.check.js — 2026-12-06
 *
 * Safira (robô que pesquisa fichas de módulos e inversores):
 *   1. lacunas: o que o motor estrito exige (módulo: Wp/Voc/Vmp/Isc/coef Voc;
 *      inversor: kW e corrente CA);
 *   2. alvos: obrigatórios primeiro; pendente não se repesquisa; 30 dias de
 *      espera, salvo pedido explícito; inativo e outros tipos ficam fora;
 *   3. proposta: novo/diverge viram campos; só "confere" = sem novidade;
 *      ficha ambígua = escolher modelo;
 *   4. módulo: ficha de família vira 1 item por potência com os coeficientes
 *      do cabeçalho; a potência do cadastro escolhe a coluna; outro produto com
 *      a mesma potência NÃO é escolhido;
 *   5. rodada (Mongo em memória, busca e leitura falsas): ficha guardada sem o
 *      campo → vai à web; nome genérico não gasta busca; trava de rodada;
 *      aprovar grava só os campos marcados, com fonte "safira"; rejeitar.
 *
 *   node backend/src/dominio/__checks__/safira.check.js
 */
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { lacunasDoEquipamento } from '@fortesolar/fv-shared/equipamentos/comparacao-ficha'
import { escolherAlvos, montarProposta, camposDeIdentidade } from '../safira/safira.js'
import { normalizarModulo, normalizarMulti } from '../../ai/normalizarMulti.js'
import { escolherVariante } from '../equipamento/fichaFabricante.js'
import { STATUS_PROPOSTA, SafiraExecucao, SafiraProposta } from '../../models/Safira.js'
import { Equipamento } from '../../models/Equipamento.js'
import {
  executarRodada, aprovarProposta, rejeitarProposta, iniciarRodada, ErroSafira,
} from '../../services/safiraService.js'
import { ErroFicha } from '../../services/fichaFabricanteService.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

// ── 1. lacunas ────────────────────────────────────────────────────────────────
const modCompleto = { potencia_wp: 615, voc: 53.2, vmp: 44.6, isc: 14.6, coef_temp_voc: -0.25, noct: 43, fusivel_serie_max: 30, dimensoes: '2382x1134x30' }
ok(lacunasDoEquipamento('modulo', modCompleto).obrigatorios.length === 0, 'módulo completo sem lacuna obrigatória')
const semCoef = { ...modCompleto }; delete semCoef.coef_temp_voc
ok(lacunasDoEquipamento('modulo', semCoef).obrigatorios.join() === 'coef_temp_voc', 'módulo sem coef. Voc → lacuna coef_temp_voc')
ok(lacunasDoEquipamento('modulo', { ...modCompleto, voc: 0 }).obrigatorios.includes('voc'), 'Voc zero conta como ausente')
ok(lacunasDoEquipamento('inversor', { potencia_kw: 5 }).obrigatorios.join() === 'corrente_ac_saida', 'inversor sem corrente CA → lacuna')
ok(lacunasDoEquipamento('carregador_ev', {}).obrigatorios.length === 0, 'outro tipo não tem lacuna da Safira')

// ── 2. alvos ──────────────────────────────────────────────────────────────────
const id = (n) => new mongoose.Types.ObjectId(String(n).padStart(24, '0'))
const eqs = [
  // (todos com fabricante: cadastro sem fabricante também é alvo — testado abaixo)
  { _id: id(1), tipo: 'modulo', fabricante: 'Fab', modelo: 'A', especificacoes: { ...modCompleto, noct: null } },       // só complementar
  { _id: id(2), tipo: 'modulo', fabricante: 'Fab', modelo: 'B', especificacoes: semCoef },                              // obrigatório
  { _id: id(3), tipo: 'inversor', fabricante: 'Fab', modelo: 'C', especificacoes: { potencia_kw: 5 } },                // obrigatório, pendente
  { _id: id(4), tipo: 'inversor', fabricante: 'Fab', modelo: 'D', especificacoes: { potencia_kw: 5 } },                // pesquisado há 5 dias
  { _id: id(5), tipo: 'inversor', fabricante: 'Fab', modelo: 'E', ativo: false, especificacoes: {} },                   // inativo
  { _id: id(6), tipo: 'carregador_ev', fabricante: 'Fab', modelo: 'F', especificacoes: {} },
  { _id: id(7), tipo: 'modulo', fabricante: 'Fab', modelo: 'G', especificacoes: modCompleto },                         // completo
]
const agora = new Date('2026-12-06T12:00:00Z')
const ultimas = new Map([
  [String(id(3)), { status: STATUS_PROPOSTA.PENDENTE, criada_em: new Date('2026-10-01') }],
  [String(id(4)), { status: STATUS_PROPOSTA.SEM_FICHA, criada_em: new Date('2026-12-01') }],
])
const alvos = escolherAlvos(eqs, ultimas, { agora })
ok(alvos.map((a) => a.equipamento.modelo).join() === 'B,A', `alvos: obrigatório antes de complementar (${alvos.map((a) => a.equipamento.modelo)})`)
const pedido = escolherAlvos(eqs, ultimas, { agora, ids: [String(id(4)), String(id(3))] })
ok(pedido.map((a) => a.equipamento.modelo).join() === 'D', 'pedido explícito ignora os 30 dias, mas não a fila pendente')
ok(escolherAlvos(eqs, ultimas, { agora, limite: 1 }).length === 1, 'limite por rodada')

// ── 3. proposta ───────────────────────────────────────────────────────────────
const eqB = eqs[1]
const pB = montarProposta(eqB, lacunasDoEquipamento('modulo', eqB.especificacoes), {
  origem: 'busca_web', url: 'https://fab.example/ficha.pdf', modelo_ficha: 'B',
  especificacoes: { ...modCompleto, voc: 53.9 },
})
ok(pB.status === STATUS_PROPOSTA.PENDENTE, 'proposta com campo novo fica pendente')
ok(pB.campos.find((c) => c.key === 'coef_temp_voc')?.situacao === 'novo', 'coef_temp_voc = novo')
ok(pB.campos.find((c) => c.key === 'voc')?.situacao === 'diverge', 'Voc diferente = diverge')
ok(!pB.campos.some((c) => c.key === 'isc'), 'campo que confere não entra na proposta')
const pIgual = montarProposta(eqs[6], { obrigatorios: [], complementares: [] }, { especificacoes: modCompleto })
ok(pIgual.status === STATUS_PROPOSTA.SEM_NOVIDADE && pIgual.campos.length === 0, 'ficha só confirmando = sem novidade')
const pAmb = montarProposta(eqB, { obrigatorios: ['coef_temp_voc'], complementares: [] }, { especificacoes: null, variantes: ['X', 'Y'], motivo: 'escolha' })
ok(pAmb.status === STATUS_PROPOSTA.ESCOLHER_MODELO && pAmb.variantes.length === 2, 'ficha ambígua = escolher modelo')

// ── 4. módulo: família → potências ────────────────────────────────────────────
const itens = normalizarModulo({
  fabricante: 'Trina Solar', modelo: 'TSM-NEG21C.20',
  cabecalho: { coef_temp_voc_pct_c: -0.24, noct_c: 43, fusivel_serie_max_a: 35, tensao_max_sistema_v: 1500 },
  variantes: [
    { potencia_w: 605, voc_v: 52.8, vmpp_v: 44.2, isc_a: 14.5, impp_a: 13.7 },
    { potencia_w: 615, voc_v: 53.2, vmpp_v: 44.6, isc_a: 14.6, impp_a: 13.8 },
  ],
})
ok(itens.length === 2 && itens[1].modelo === 'TSM-NEG21C.20 615W', `1 item por potência (${itens.map((i) => i.modelo)})`)
ok(itens[1].especificacoes.coef_temp_voc === -0.24 && itens[1].especificacoes.noct === 43, 'coef. Voc e NOCT do cabeçalho chegam a cada potência')
ok(itens[1].especificacoes.vmp === 44.6 && itens[1].especificacoes.potencia_wp === 615, 'variante mapeada para o vocabulário do catálogo')
ok(normalizarMulti({ fabricante: 'Jinko', modelo: 'JKM550M', tipo: 'modulo', variantes: [{ potenciaW: 550 }] })[0].modelo === 'JKM550M',
  'ficha de uma potência mantém o nome')
const v615 = escolherVariante(itens, 'TSM-NEG21C', null, { potenciaWp: 615 })
ok(v615?.especificacoes?.voc === 53.2, 'potência do cadastro escolhe a coluna certa')
ok(escolherVariante(itens, 'TSM-NEG21C', null) === null, 'sem potência, família com várias colunas continua ambígua')
const porCodigo = [
  { modelo: 'TSM-605NEG21C.20', especificacoes: { potencia_wp: 605 } },
  { modelo: 'TSM-615NEG21C.20', especificacoes: { potencia_wp: 615 } },
]
ok(escolherVariante(porCodigo, 'TSM-NEG21C', null, { potenciaWp: 615 })?.modelo === 'TSM-615NEG21C.20', 'código por potência (TSM-615NEG21C) também casa')
const outroProduto = [{ modelo: 'JKM615N-66HL4', especificacoes: { potencia_wp: 615 } }]
ok(escolherVariante(outroProduto, 'TSM-NEG21C', null, { potenciaWp: 615 }) === null, 'outro produto com a mesma potência NÃO é escolhido')

// ── 5. rodada com banco ───────────────────────────────────────────────────────
const mongo = await MongoMemoryServer.create()
await mongoose.connect(mongo.getUri())
try {
  const guardada = await Equipamento.create({
    tipo: 'modulo', fabricante: 'Trina Solar', modelo: 'TSM-NEG21C', especificacoes: { ...semCoef, noct: null },
    ficha_fabricante: { formato: 'ficha_fabricante/v1', modelo: 'TSM-NEG21C', especificacoes: { potencia_wp: 615, voc: 53.2 }, fonte: { url: 'https://antiga.example/a.pdf' } },
  })
  const generico = await Equipamento.create({ tipo: 'modulo', fabricante: 'ZNShine Solar', modelo: 'Módulo-590W', especificacoes: { potencia_wp: 590, voc: 50, vmp: 42, isc: 14 } })
  const semFicha = await Equipamento.create({ tipo: 'inversor', fabricante: 'Kehua', modelo: 'TECH SPI6000-B2', especificacoes: { potencia_kw: 6 } })

  const chamadas = []
  const buscarFalso = async ({ equipamento, soWeb }) => {
    chamadas.push(`${equipamento.modelo}:${soWeb ? 'web' : 'cadastro'}`)
    if (equipamento.modelo === 'TECH SPI6000-B2') throw new ErroFicha('SEM_FICHA', 'não achou na web')
    if (!soWeb) return { origem: 'ficha_guardada', especificacoes: equipamento.ficha_fabricante.especificacoes, modelo_ficha: 'TSM-NEG21C' }
    return {
      origem: 'busca_web', url: 'https://trina.example/neg21c.pdf', modelo_ficha: 'TSM-NEG21C.20 615W', buscadores: ['gemini'],
      especificacoes: { ...modCompleto, noct: 43 },
      ficha: { formato: 'ficha_fabricante/v1', fabricante: 'Trina Solar', modelo: 'TSM-NEG21C.20 615W', especificacoes: { ...modCompleto }, fonte: { url: 'https://trina.example/neg21c.pdf', sha256: 'abc' }, versoes_consideradas: [] },
    }
  }
  const ex = await SafiraExecucao.create({ gatilho: 'manual' })
  await executarRodada(ex._id, { deps: { intervaloMs: 0, buscarFicha: buscarFalso, extrair: async () => ({ itens: [] }) } })
  const fim = await SafiraExecucao.findById(ex._id).lean()
  ok(fim.status === 'concluida' && fim.processados === 3, `rodada concluída com 3 equipamentos (${fim.status}/${fim.processados})`)
  ok([...chamadas].sort().join() === 'TECH SPI6000-B2:cadastro,TSM-NEG21C:cadastro,TSM-NEG21C:web',
    `ficha guardada sem o campo → web; nome genérico não busca (${chamadas})`)

  const pTrina = await SafiraProposta.findOne({ equipamento_id: guardada._id }).lean()
  ok(pTrina.status === 'pendente' && pTrina.campos.some((c) => c.key === 'coef_temp_voc'), 'Trina: proposta pendente com coef. Voc')
  const pGen = await SafiraProposta.findOne({ equipamento_id: generico._id }).lean()
  ok(pGen.status === 'escolher_modelo' && /código da série/.test(pGen.mensagem), 'nome genérico: pede o código da série')
  const pKehua = await SafiraProposta.findOne({ equipamento_id: semFicha._id }).lean()
  ok(pKehua.status === 'sem_ficha', 'sem ficha na web: registrado como sem_ficha')

  // trava: uma rodada por vez
  const presa = await SafiraExecucao.create({ gatilho: 'manual' })
  let travou = false
  try { await iniciarRodada({ gatilho: 'manual' }) } catch (e) { travou = e instanceof ErroSafira && e.codigo === 'EM_ANDAMENTO' }
  ok(travou, 'segunda rodada simultânea é recusada')
  await SafiraExecucao.updateOne({ _id: presa._id }, { $set: { status: 'concluida' } })

  // aprovar só o coef. Voc (não o NOCT)
  const r = await aprovarProposta(pTrina._id, ['coef_temp_voc'], 'engenheiro@teste')
  const depois = await Equipamento.findById(guardada._id).lean()
  ok(r.aplicados.join() === 'coef_temp_voc' && depois.especificacoes.coef_temp_voc === -0.25, 'aprovação grava só o campo marcado')
  ok(depois.especificacoes.noct == null, 'campo não marcado continua vazio')
  ok(depois.fonte_dados?.coef_temp_voc?.fonte === 'safira' && depois.fonte_dados.coef_temp_voc.url === 'https://trina.example/neg21c.pdf',
    'fonte do campo = safira, com o link do PDF')
  ok(depois.ficha_fabricante?.fonte?.url === 'https://trina.example/neg21c.pdf', 'ficha lida fica guardada no equipamento')
  let dupla = false
  try { await aprovarProposta(pTrina._id, ['noct']) } catch (e) { dupla = e.codigo === 'JA_DECIDIDA' }
  ok(dupla, 'proposta decidida não se aprova de novo')

  const rej = await rejeitarProposta(pGen._id, 'engenheiro@teste')
  ok(rej.ok && (await SafiraProposta.findById(pGen._id).lean()).status === 'rejeitada', 'rejeitar fecha a proposta')

  // ── marca e modelo (formulário da concessionária) ──
  const ident = camposDeIdentidade({ fabricante: 'Não especificado no documento', modelo: 'SUN2000 G3-US-220' },
    { fabricante_ficha: 'Deye', modelo_ficha: 'SUN2000G3-US-220' })
  ok(ident.map((c) => c.key).join() === 'fabricante,modelo', 'fabricante ausente e grafia do modelo viram proposta')
  ok(camposDeIdentidade({ fabricante: 'Deye', modelo: 'SUN1600G3' }, { fabricante_ficha: 'DEYE Inverter', modelo_ficha: 'SUN1800G3' }).length === 0,
    'fabricante já preenchido e modelo de OUTRA potência não são trocados')
  ok(camposDeIdentidade({ fabricante: 'Trina', modelo: 'TSM-NEG21C' }, { modelo_ficha: 'TSM-NEG21C.20 615W' }).length === 0,
    'nome sintético da coluna (… 615W) nunca vira modelo')

  const semMarca = await Equipamento.create({ tipo: 'inversor', fabricante: 'Não especificado no documento', modelo: 'SUN2000 G3-US-220',
    especificacoes: { potencia_kw: 2, corrente_ac_saida: 9.1 } })
  const ex2 = await SafiraExecucao.create({ gatilho: 'manual' })
  await executarRodada(ex2._id, { ids: [String(semMarca._id)], deps: { intervaloMs: 0,
    buscarFicha: async () => ({ origem: 'busca_web', url: 'https://deye.example/g3.pdf', fabricante_ficha: 'Deye', modelo_ficha: 'SUN2000G3-US-220',
      especificacoes: { potencia_kw: 2, corrente_ac_saida: 9.1 } }),
    extrair: async () => ({ itens: [] }) } })
  const pMarca = await SafiraProposta.findOne({ equipamento_id: semMarca._id }).lean()
  ok(pMarca?.status === 'pendente' && pMarca.campos.some((c) => c.key === 'fabricante'), 'cadastro completo mas sem fabricante também é pesquisado')
  await aprovarProposta(pMarca._id, ['fabricante', 'modelo'], 'eng@teste')
  const renomeado = await Equipamento.findById(semMarca._id).lean()
  ok(renomeado.fabricante === 'Deye' && renomeado.modelo === 'SUN2000G3-US-220' && renomeado.fonte_dados?.modelo?.fonte === 'safira',
    'aprovação grava marca e modelo como na ficha, com a fonte')

  // botão do projeto: diz quem fica de fora e por quê
  const completo = await Equipamento.create({ tipo: 'modulo', fabricante: 'X', modelo: 'Y', especificacoes: modCompleto })
  const inexistente = String(new mongoose.Types.ObjectId())
  const r2 = await iniciarRodada({ gatilho: 'manual', ids: [String(completo._id), inexistente] })
  ok(r2.rodada === null && r2.ignorados.find((i) => i.id === String(completo._id))?.motivo === 'cadastro completo e coerente'
    && r2.ignorados.find((i) => i.id === inexistente)?.motivo === 'não está no catálogo',
    `pedido pelo botão explica quem não precisa (${JSON.stringify(r2.ignorados.map((i) => i.motivo))})`)
} finally {
  await mongoose.disconnect()
  await mongo.stop()
}


// Corrente total × por MPPT (2026-12-13)
{
  const { valoresSuspeitos } = await import('../safira/safira.js')
  const cor = (e) => valoresSuspeitos({ tipo: 'inversor', especificacoes: e }).find((x) => x.campo === 'corrente_max_entrada')?.motivo ?? null
  ok(/maior que a soma/.test(cor({ corrente_max_entrada: 78, corrente_max_por_mppt: 13, n_mppts: 4 }) ?? ''), 'total 78 > 13 × 4: suspeito')
  ok(/25 \+ 12,5 = 37,5/.test(cor({ corrente_max_entrada: 45, corrente_max_por_mppt: '25/12.5', n_mppts: 2 }) ?? ''), 'MPPTs diferentes "25/12.5": soma 37,5')
  ok(/parece o valor por MPPT/.test(cor({ corrente_max_entrada: 36, corrente_max_por_mppt: 36, n_mppts: 3 }) ?? ''), 'total = um MPPT com 3 MPPTs: suspeito (erro antigo do cadastro)')
  ok(cor({ corrente_max_entrada: 108, corrente_max_por_mppt: 36, n_mppts: 3 }) === null && cor({ corrente_max_entrada: 56, corrente_max_por_mppt: 20, n_mppts: 3 }) === null, '108 = 36 × 3 e 56 ≤ 60: coerentes')
  ok(cor({ corrente_max_entrada: 13, corrente_max_por_mppt: 13, n_mppts: 1 }) === null, '1 MPPT: total = por MPPT é normal')
}

console.log(falhas ? `\n${falhas} falha(s)` : '\nTodos os checks passaram.')
process.exit(falhas ? 1 : 0)
