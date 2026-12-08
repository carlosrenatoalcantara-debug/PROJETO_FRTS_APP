/**
 * listaObra.check.js — 2026-12-08
 *
 * Lista de material da obra: o instalador ajusta pelo link (quantidade real,
 * itens novos com valor), fecha (congela) e a engenharia reabre com motivo.
 * As-Built exige a lista fechada e a guarda.
 *
 *   node backend/src/dominio/__checks__/listaObra.check.js
 */
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { listaObraInicial, aplicarEdicao, fecharLista, numeroCampo, resumoLista, hashLista } from '../obra/listaObra.js'
import { pendenciasAsBuilt } from '../../services/entregaService.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const tenta = (f) => { try { f(); return null } catch (e) { return e } }
const tentaA = async (f) => { try { await f(); return null } catch (e) { return e } }

// ── números do celular ──
ok(numeroCampo('30', 'q', 1e5) === 30 && numeroCampo('2,5', 'q', 1e5) === 2.5 && numeroCampo('2.5', 'q', 1e5) === 2.5 && numeroCampo('1.234,5', 'q', 1e5) === 1234.5, 'número: 30, 2,5, 2.5, 1.234,5')
ok(numeroCampo('', 'q', 1) === null && tenta(() => numeroCampo('-1', 'q', 10))?.codigo === 'NUMERO_INVALIDO' && tenta(() => numeroCampo('abc', 'q', 10))?.codigo === 'NUMERO_INVALIDO', 'vazio = nulo; negativo/texto = erro')

// ── edição ──
const exec = { itens: [
  { grupo: 'CA', descricao: 'Cabo 6 mm² preto', unidade: 'm', quantidade: 25 },
  { grupo: 'CA', descricao: 'Cabo 6 mm² azul', unidade: 'm', quantidade: 25 },
  { grupo: 'CA', descricao: 'Eletroduto 3/4"', unidade: 'barra', quantidade: 4 },
  { grupo: 'CC', descricao: 'Cabo solar', unidade: 'm', quantidade: null, kit: true },
] }
const ini = listaObraInicial(exec, 2)
ok(ini.itens[3].kit === true && ini.itens[0].kit === false, 'kit passa para a lista da obra (instalador controla sobra/falta)')
ok(ini.itens.length === 4 && ini.itens[0].qtd_real === 25 && ini.itens[0].qtd_projeto === 25 && ini.revisao === 2 && !ini.fechada, 'inicial: real = previsto, revisão do Executivo')

const { itens, mudancas } = aplicarEdicao(ini, [
  { id: 'p1', qtd_real: '30', descricao: 'TENTOU MUDAR' },
  { id: 'p2', qtd_real: '30' },
  { id: 'p3', qtd_real: 6 },
  { descricao: 'Curva 3/4"', unidade: 'pç', qtd_real: '1', valor_unitario: '4,90' },
])
ok(itens.length === 5, 'item do projeto que não veio continua (cabo solar)')
ok(itens[0].qtd_real === 30 && itens[0].qtd_projeto === 25 && itens[0].descricao === 'Cabo 6 mm² preto', 'projeto: muda quantidade real, previsto e descrição ficam')
const curva = itens.find((i) => i.origem === 'adicionado')
ok(curva?.descricao === 'Curva 3/4"' && curva.qtd_real === 1 && curva.valor_unitario === 4.9 && curva.qtd_projeto === null, 'acrescentado: descrição, quantidade e valor')
ok(mudancas.length === 4 && mudancas.some((m) => /25 → 30/.test(m)), `histórico das mudanças (${mudancas.length})`)
ok(tenta(() => aplicarEdicao(ini, [{ descricao: '', qtd_real: 1 }]))?.codigo === 'SEM_DESCRICAO', 'novo sem descrição: recusa')
ok(tenta(() => aplicarEdicao(ini, [{ descricao: 'Fita', qtd_real: '' }]))?.codigo === 'SEM_QUANTIDADE', 'novo sem quantidade: recusa')
const r2 = aplicarEdicao({ ...ini, itens }, [{ id: curva.id, removido: true }, { id: 'p1', removido: true, qtd_real: 30 }])
ok(!r2.itens.some((i) => i.id === curva.id) && r2.itens.some((i) => i.id === 'p1'), 'acrescentado pode sair; item do projeto não some (põe 0)')

// ── fechar ──
const aberta = { ...ini, itens }
ok(tenta(() => fecharLista(aberta, { por: 'x' }))?.codigo === 'QUANTIDADE_EM_BRANCO', 'fechar com quantidade em branco: recusa (cabo solar)')
const pronta = { ...ini, itens: aplicarEdicao(aberta, [{ id: 'p4', qtd_real: '0' }]).itens }
const f = fecharLista(pronta, { por: 'campo:Zé' })
ok(f.fechada?.por === 'campo:Zé' && f.fechada.hash === hashLista(pronta.itens), 'fechada: quem e hash')
ok(tenta(() => aplicarEdicao(f, []))?.codigo === 'LISTA_FECHADA' && tenta(() => fecharLista(f, {}))?.codigo === 'LISTA_FECHADA', 'fechada: não edita nem fecha de novo')
const rs = resumoLista(f)
ok(rs.adicionados === 1 && rs.alterados === 4 && Math.abs(rs.total_valor - 4.9) < 1e-9, `resumo previsto × real (${JSON.stringify(rs)})`)

// ── As-Built ──
const conv = [{ codigo: 'INV-01', numero_serie: 'S', status: 'operacional' }]
ok(pendenciasAsBuilt({ executivo: {}, conversores: conv }).length === 0, 'compatível: sem informar a lista, nada muda')
ok(pendenciasAsBuilt({ executivo: {}, conversores: conv, listaObra: null }).some((x) => /Lista de material da obra/.test(x)), 'As-Built: lista nunca aberta = pendência')
ok(pendenciasAsBuilt({ executivo: {}, conversores: conv, listaObra: f }).length === 0, 'As-Built: lista fechada = sem pendência')

// ── fluxo pelo link (banco em memória) ──
const srv = await MongoMemoryServer.create()
await mongoose.connect(srv.getUri())
try {
  const { ProjetoFV } = await import('../../models/ProjetoFV.js')
  const { CongelamentoTecnico } = await import('../../models/CongelamentoTecnico.js')
  const { EnvioCampo } = await import('../../models/EnvioCampo.js')
  const { hashToken } = await import('../../services/mailService.js')
  const campo = await import('../../services/campoService.js')
  const entrega = await import('../../services/entregaService.js')
  const EMP = new mongoose.Types.ObjectId()
  const { insertedId: pid } = await ProjetoFV.collection.insertOne({ nome: 'Obra', empresa_id: EMP })
  const { insertedId: cid } = await CongelamentoTecnico.collection.insertOne({ empresa_id: EMP, projeto_id: pid, marco: 'executivo_emitido', revisao: 1, criado_em: new Date(), hash: 'h',
    lista_material: { impedimento: null, itens: [{ grupo: 'CA', descricao: 'Cabo 6', unidade: 'm', quantidade: 25, material: { descricao: 'Cabo 6mm² 0,6/1kV', preco: 9 } }] } })
  const token = 'tok-lista-obra'
  await EnvioCampo.collection.insertOne({ empresa_id: EMP, projeto_id: pid, congelamento_id: cid, revisao: 1, instalador: { usuario_id: new mongoose.Types.ObjectId(), nome: 'Zé' },
    token_hash: hashToken(token), expira_em: new Date(Date.now() + 864e5), criado_em: new Date() })

  let r = await campo.salvarListaObraCampo(token, [{ id: 'p1', qtd_real: '30' }, { descricao: 'Eletroduto', unidade: 'barra', qtd_real: '2', valor_unitario: '12' }])
  ok(r.lista_obra.itens[0].descricao === 'Cabo 6mm² 0,6/1kV' && r.lista_obra.itens[0].qtd_real === 30 && r.lista_obra.itens.length === 2, 'link: grava a partir da lista do Executivo (material casado)')
  ok(r.lista_obra.historico.at(-1).por === 'campo:Zé' && r.lista_obra.atualizado_por === 'campo:Zé', 'link: quem alterou é o instalador do envio')
  await campo.fecharListaObraCampo(token)
  let e = await tentaA(() => campo.salvarListaObraCampo(token, []))
  ok(e?.codigo === 'LISTA_FECHADA' && e.status === 409, 'link: fechada não aceita edição (409)')
  const st = await entrega.estadoEntrega({ projetoId: pid, empresaId: EMP })
  ok(st.lista_obra?.fechada?.hash && st.lista_obra.resumo.adicionados === 1 && st.lista_obra.resumo.alterados === 1, 'Entrega: engenharia vê a lista fechada e o resumo')
  e = await tentaA(() => entrega.reabrirListaObra({ projetoId: pid, empresaId: EMP, motivo: '' }))
  ok(e?.codigo === 'MOTIVO_OBRIGATORIO', 'reabrir exige motivo')
  r = await entrega.reabrirListaObra({ projetoId: pid, empresaId: EMP, motivo: 'faltou o disjuntor', por: 'eng@teste.invalid' })
  ok(!r.lista_obra.fechada && /reabriu: faltou/.test(r.lista_obra.historico.at(-1).resumo), 'reabriu: instalador volta a editar; histórico guarda o motivo')
  r = await campo.salvarListaObraCampo(token, [{ descricao: 'Disjuntor 2P 40A', qtd_real: 1 }])
  ok(r.lista_obra.itens.length === 3, 'depois de reaberta, edita de novo')
  await EnvioCampo.updateOne({ token_hash: hashToken(token) }, { $set: { revogado_em: new Date() } })
  e = await tentaA(() => campo.salvarListaObraCampo(token, []))
  ok(e?.status === 410, 'link revogado não edita')
} finally {
  await mongoose.disconnect(); await srv.stop()
}

console.log(falhas ? `\n${falhas} falha(s)` : '\nOK')
process.exit(falhas ? 1 : 0)
