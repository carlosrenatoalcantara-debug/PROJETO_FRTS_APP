/**
 * livroCaixa.check.js — 2026-12-02
 *
 * Livro caixa da opção aceita:
 *   1. previsto do orçamento: kit fora do caixa; parcelas R$ 1.000 + 50% + 50%
 *      ligadas a Parte 1/Parte 2; custos da política; soma das parcelas = receita;
 *   2. lançamento manual validado; realizar previsto; estorno inverso (motivo);
 *   3. resumo ignora o quadro do distribuidor;
 *   4. quitação à vista: pedido → aprovação → parcelas recebidas + desconto;
 *      recebido = acordado; a trilha Financeiro é concluída pelo caixa;
 *   5. permissão: ver = visualizar; estornar/decidir = aprovar; resto editar;
 *   6. opção não aceita não tem caixa; outro tenant não vê.
 *
 *   node backend/src/dominio/__checks__/livroCaixa.check.js
 */
import http from 'node:http'
import express from 'express'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import {
  previstoDoOrcamento, validarLancamento, montarEstorno, planejarQuitacao, resumoDoCaixa, passosConcluidosPeloCaixa, receitasPendentes,
} from '../caixa/livroCaixa.js'
import { resolverCampos } from '../templates/documentoContrato.js'
import { validarPrecificacao } from '../orcamento/precificacao.js'
import { classificarProjetosFV } from '../../services/rbacRotas.js'
import * as caixa from '../../controllers/caixaController.js'
import { ProjetoFV } from '../../models/ProjetoFV.js'
import { Orcamento } from '../../models/Orcamento.js'
import { Cotacao } from '../../models/Cotacao.js'
import { EmpresaConfig } from '../../models/EmpresaConfig.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const soma = (l) => Math.round(l.reduce((s, x) => s + x.valor_r * 100, 0)) / 100

const POLITICA = {
  pacote_pct: 40, pagador_extra_estrutura: 'forte_solar', impostos_pct: 8, comissao_pct: 3,
  custos_adicionais: [
    { descricao: 'Mão de obra (instalação)', base: 'por_modulo', valor: 80 },
    { descricao: 'Material elétrico (cabos, proteções)', base: 'pct', valor: 4 },
  ],
}
const ORC = {
  itens: [
    { descricao: 'Kit fotovoltaico — TVI', tipo: 'material', quantidade: 1, valor_unitario_r: 20000 },
    { descricao: 'Forte Solar (projeto, execução e material elétrico)', tipo: 'servico', quantidade: 1, valor_unitario_r: 11680 },
  ],
  precificacao: { valor_kit_r: 20000, fornecedor: 'TVI', comissao_ativa: true, resultado: { impostos_r: 900, comissao_r: 950 } },
}

// ── 1. Previsto ─────────────────────────────────────────────────────────────
const { lancamentos: prev, lacunas } = previstoDoOrcamento({ orcamento: ORC, quantidadeModulos: 16, politica: POLITICA })
const kit = prev.find((l) => l.categoria === 'kit')
ok(kit?.fora_do_caixa && kit.valor_r === 20000 && kit.fornecedor === 'TVI' && kit.passo_trilha === 'equipamento', 'kit: fora do caixa, TVI, passo Equipamento')
const rec = prev.filter((l) => l.tipo === 'receita')
ok(rec.map((l) => l.valor_r).join() === '1000,5340,5340', 'parcelas R$ 1.000 + 50% + 50% do saldo')
ok(soma(rec) === 11680, 'soma das parcelas = receita Forte Solar')
ok(rec.map((l) => l.passo_trilha).join() === 'parte1,parte1,parte2', 'entrada e 1º marco = Parte 1; último = Parte 2')
ok(prev.find((l) => l.categoria === 'mao_de_obra')?.valor_r === 1280, 'mão de obra 80 × 16 módulos')
ok(prev.find((l) => l.categoria === 'material_ca')?.valor_r === 800, 'material elétrico 4% do kit')
ok(prev.find((l) => l.categoria === 'impostos')?.valor_r === 900 && prev.find((l) => l.categoria === 'comissao')?.valor_r === 950,
  'impostos e comissão do orçamento congelado')
ok(lacunas.some((x) => /regra de pagamento/.test(x)), 'avisa que usou a regra padrão de pagamento')
ok(prev.every((l) => l.situacao === 'previsto' && l.origem === 'orcamento'), 'tudo previsto, origem orçamento')

// ── 1b. Margem do kit: repasse do distribuidor ──────────────────────────────
const comMargem = previstoDoOrcamento({ quantidadeModulos: 16, politica: POLITICA, orcamento: { ...ORC, itens: [{ ...ORC.itens[0], valor_unitario_r: 22000 }, ORC.itens[1]], precificacao: { ...ORC.precificacao, kit_margem: { tipo: 'pct', valor: 10 }, kit_retencao_pct: 15 } } }).lancamentos
const mk = comMargem.find((l) => l.categoria === 'margem_kit')
ok(mk?.valor_r === 1700 && mk.tipo === 'receita' && mk.fornecedor === 'TVI' && !mk.fora_do_caixa, 'margem do kit entra no caixa já sem a parte do distribuidor (2.000 − 15%)')
ok(receitasPendentes(comMargem).every((l) => l.categoria !== 'margem_kit') && soma(receitasPendentes(comMargem)) === 11680, 'quitação do cliente não inclui a margem do kit')
const campos = (l) => resolverCampos({ previsto: { lancamentos: l } }); const txtCampos = (x) => JSON.stringify(x)
ok(txtCampos(campos(comMargem)) === txtCampos(campos(prev)) && /11\.680,00/.test(txtCampos(campos(comMargem))), 'contrato do cliente: mesmo valor de serviço, sem citar a margem')
ok(validarPrecificacao({ valor_kit_r: 1, kit_margem: { tipo: 'pct', valor: 10 }, kit_retencao_pct: 15, kit_pagamento: 'avista' }).length === 0 && [{ kit_margem: { tipo: 'x', valor: 1 } }, { kit_margem: { tipo: 'r', valor: -1 } }, { kit_retencao_pct: 101 }, { kit_pagamento: 'fiado' }].every((x) => validarPrecificacao({ valor_kit_r: 1, ...x }).length === 1), 'servidor confere margem, desconto do distribuidor e forma de pagamento')

// ── 2. Validações ───────────────────────────────────────────────────────────
ok(!validarLancamento({ tipo: 'despesa', categoria: 'estorno', valor_r: 10 }).ok, 'categoria do sistema recusada no manual')
ok(!validarLancamento({ tipo: 'despesa', categoria: 'cabo_ca', valor_r: 0 }).ok, 'valor zero recusado')
ok(!validarLancamento({ tipo: 'despesa', categoria: 'cabo_ca', valor_r: 'abc' }).ok, 'valor não numérico recusado')
ok(!validarLancamento({ tipo: 'despesa', categoria: 'cabo_ca', valor_r: 10, situacao: 'realizado', data: '2099-01-01' }).ok, 'realizado futuro recusado')
ok(validarLancamento({ tipo: 'despesa', categoria: 'manutencao', valor_r: 300, data: '2027-12-01' }).ok, 'manutenção prevista no futuro aceita')
ok(!montarEstorno({ _id: 1, descricao: 'x', valor_r: 5, tipo: 'despesa', situacao: 'previsto' }, { motivo: '' }).ok, 'estorno sem motivo recusado')
const est = montarEstorno({ _id: 1, descricao: 'Cabo', valor_r: 5, tipo: 'despesa', situacao: 'realizado', origem: 'manual' }, { motivo: 'errado' })
ok(est.ok && est.dados.valor_r === -5 && est.dados.categoria === 'estorno', 'estorno = valor inverso')

// ── 3. Resumo ───────────────────────────────────────────────────────────────
const r0 = resumoDoCaixa(prev)
ok(r0.receitas.previsto === 11680 && r0.distribuidor.previsto === 20000, 'kit fora das somas, em quadro próprio')
ok(r0.despesas.previsto === 1280 + 800 + 900 + 950 && r0.saldo.previsto === 11680 - 3930, 'saldo previsto = receitas − despesas')

// ── 4. Quitação (pura) ──────────────────────────────────────────────────────
const comIds = prev.map((l, i) => ({ ...l, _id: `l${i}` }))
ok(!planejarQuitacao(comIds, { valor_acordado_r: 20000 }).ok, 'acordado maior que o pendente recusado')
const pq = planejarQuitacao(comIds, { valor_acordado_r: 11000 })
ok(pq.ok && pq.desconto_r === 680 && pq.parcelas.length === 3, 'quitação: desconto = pendente − acordado')
ok(passosConcluidosPeloCaixa(comIds).parte1 === null, 'nada recebido: Parte 1 pendente')

// ── 5. Permissão ────────────────────────────────────────────────────────────
const cl = (m, p) => classificarProjetosFV({ method: m, path: p })
ok(cl('GET', '/a/caixa').acao === 'visualizar' && cl('GET', '/a/caixa').chaves[0] === 'financeiro', 'ver: visualizar financeiro')
ok(cl('POST', '/a/caixa').acao === 'editar' && cl('POST', '/a/caixa/l1/realizar').acao === 'editar'
  && cl('POST', '/a/caixa/quitacao').acao === 'editar' && cl('POST', '/a/caixa/gerar-previsto').acao === 'editar', 'lançar/realizar/pedir: editar')
ok(cl('POST', '/a/caixa/l1/estornar').acao === 'aprovar' && cl('POST', '/a/caixa/quitacao/q/aprovar').acao === 'aprovar'
  && cl('POST', '/a/caixa/quitacao/q/rejeitar').acao === 'aprovar', 'estornar e decidir quitação: aprovar')

// ── 6. Rotas ────────────────────────────────────────────────────────────────
const mongo = await MongoMemoryServer.create()
await mongoose.connect(mongo.getUri())
const tenant = new mongoose.Types.ObjectId()
const aceita = new mongoose.Types.ObjectId()
const irma = new mongoose.Types.ObjectId()
const cot = new mongoose.Types.ObjectId()
await ProjetoFV.collection.insertMany([
  { _id: aceita, empresa_id: tenant, proposta_aceite: { aceita: true }, equipamentos: { estrutura: { tipo: 'Fibrocimento' } } },
  { _id: irma, empresa_id: tenant, proposta_aceite: { aceita: false } },
])
await Cotacao.collection.insertOne({ _id: cot, composicao: [{ papel: 'modulo', quantidade: 16 }, { papel: 'inversor', quantidade: 1 }] })
await Orcamento.collection.insertOne({ projeto_ref: aceita, empresa_id: tenant, estado: 'APROVADO', cotacao_ref: cot, aprovado_em: new Date(), ...ORC })
await EmpresaConfig.collection.insertOne({ chave: 'default', fv_padroes: { comercial: POLITICA } })

let authAtual = { id: 'u-1', nome: 'Maria', empresa_id: tenant }
const app = express()
app.use(express.json())
app.use((req, _r, n) => { req.auth = authAtual; n() })
app.get('/p/:id/caixa', caixa.obterCaixa)
app.post('/p/:id/caixa/gerar-previsto', caixa.gerarPrevisto)
app.post('/p/:id/caixa/quitacao', caixa.pedirQuitacao)
app.post('/p/:id/caixa/quitacao/:qid/aprovar', caixa.aprovarQuitacao)
app.post('/p/:id/caixa/quitacao/:qid/rejeitar', caixa.rejeitarQuitacao)
app.post('/p/:id/caixa', caixa.criarLancamento)
app.post('/p/:id/caixa/:lid/realizar', caixa.realizarLancamento)
app.post('/p/:id/caixa/:lid/estornar', caixa.estornarLancamento)
const srv = http.createServer(app)
await new Promise((r) => srv.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${srv.address().port}/p`
const req = async (m, path, corpo) => {
  const r = await fetch(base + path, { method: m, headers: { 'Content-Type': 'application/json' }, body: corpo ? JSON.stringify(corpo) : undefined })
  return { s: r.status, b: await r.json() }
}

ok((await req('POST', `/${irma}/caixa/gerar-previsto`)).s === 409, 'opção não aceita: sem caixa')
let r = await req('POST', `/${aceita}/caixa/gerar-previsto`)
ok(r.s === 200 && r.b.tem_previsto && r.b.resumo.receitas.previsto === 11680 && r.b.resumo.distribuidor.previsto === 20000,
  'gera o previsto do orçamento aprovado (16 módulos da cotação)')
ok((await req('POST', `/${aceita}/caixa/gerar-previsto`)).s === 409, 'previsto só uma vez')

const id = (b, f) => b.lancamentos.find(f)._id
// Kit pago ao distribuidor → passo Equipamento pelo caixa.
r = await req('POST', `/${aceita}/caixa/${id(r.b, (l) => l.categoria === 'kit')}/realizar`, { data: '2026-11-25', comprovante: 'NF 123' })
const kitR = r.b.lancamentos.find((l) => l.categoria === 'kit')
ok(r.s === 200 && kitR.situacao === 'realizado' && kitR.comprovante === 'NF 123' && kitR.realizado_por_nome === 'Maria', 'realiza o kit com comprovante e autor')
let proj = await ProjetoFV.findById(aceita).lean()
ok(proj.trilhas_execucao?.financeiro?.equipamento?.por === 'livro_caixa', 'trilha: Equipamento concluído pelo caixa')
ok((await req('POST', `/${aceita}/caixa/${kitR._id}/realizar`, {})).s === 409, 'não realiza duas vezes')

// Entrada recebida; Parte 1 ainda não (falta o 1º marco).
r = await req('POST', `/${aceita}/caixa/${id(r.b, (l) => l.categoria === 'entrada')}/realizar`, { data: '2026-11-26' })
proj = await ProjetoFV.findById(aceita).lean()
ok(!proj.trilhas_execucao.financeiro.parte1, 'só a entrada: Parte 1 ainda pendente')

// Lançamento manual + estorno.
r = await req('POST', `/${aceita}/caixa`, { tipo: 'despesa', categoria: 'cabo_ca', valor_r: 450.5, situacao: 'realizado', data: '2026-11-27', fornecedor: 'Elétrica X' })
const cabo = r.b.lancamentos.find((l) => l.categoria === 'cabo_ca')
ok(r.s === 200 && cabo.valor_r === 450.5 && cabo.origem === 'manual', 'lançamento manual realizado')
const despAntes = r.b.resumo.despesas.realizado
ok((await req('POST', `/${aceita}/caixa/${cabo._id}/estornar`, {})).s === 409, 'estorno exige motivo')
r = await req('POST', `/${aceita}/caixa/${cabo._id}/estornar`, { motivo: 'lançado em dobro' })
ok(r.s === 200 && r.b.lancamentos.some((l) => l.estorno_de === cabo._id && l.valor_r === -450.5)
  && r.b.lancamentos.find((l) => l._id === cabo._id).estornado && r.b.resumo.despesas.realizado === despAntes - 450.5,
  'estorno: original marcado, inverso criado, total corrigido; nada apagado')
ok((await req('POST', `/${aceita}/caixa/${cabo._id}/estornar`, { motivo: 'de novo' })).s === 409, 'não estorna duas vezes')

// Quitação à vista: pendente = 5340 + 5340; acordado 10000 → desconto 680.
ok((await req('POST', `/${aceita}/caixa/quitacao`, { valor_acordado_r: 99999 })).s === 400, 'acordado acima do pendente → 400')
r = await req('POST', `/${aceita}/caixa/quitacao`, { valor_acordado_r: 10000, data: '2026-11-28' })
const q = r.b.quitacoes[0]
ok(r.s === 200 && q.estado === 'PENDENTE' && q.desconto_r === 680, 'quitação pedida, aguardando o Financeiro')
ok(r.b.resumo.receitas.realizado === 1000, 'pedido não muda o caixa')
ok((await req('POST', `/${aceita}/caixa/quitacao`, { valor_acordado_r: 9000 })).s === 409, 'uma quitação pendente por vez')
ok((await req('POST', `/${aceita}/caixa/quitacao/${q.id}/rejeitar`, {})).s === 400, 'rejeitar exige motivo')
r = await req('POST', `/${aceita}/caixa/quitacao/${q.id}/aprovar`, {})
ok(r.s === 200 && r.b.quitacoes[0].estado === 'APROVADA' && r.b.quitacoes[0].decidido_por_nome === 'Maria', 'Financeiro aprova')
ok(r.b.resumo.receitas.realizado === 11000 && r.b.resumo.a_receber === 0, 'recebido = entrada + acordado; nada a receber')
ok(r.b.lancamentos.some((l) => l.categoria === 'desconto_quitacao' && l.valor_r === -680), 'desconto como lançamento próprio')
proj = await ProjetoFV.findById(aceita).lean()
ok(proj.trilhas_execucao.financeiro.parte1 && proj.trilhas_execucao.financeiro.parte2, 'trilha: Parte 1 e Parte 2 concluídas pelo caixa')
ok((await req('POST', `/${aceita}/caixa/quitacao/${q.id}/aprovar`, {})).s === 409, 'não decide duas vezes')

authAtual = { id: 'u-2', empresa_id: new mongoose.Types.ObjectId() }
ok((await req('GET', `/${aceita}/caixa`)).s === 404, 'outro tenant não vê')

srv.close()
await mongoose.disconnect()
await mongo.stop()
console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo ok')
process.exit(falhas ? 1 : 0)
