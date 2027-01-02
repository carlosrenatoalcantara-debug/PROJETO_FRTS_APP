/**
 * cotacaoMaterial.check.js — 2026-12-08
 *
 * Cotação da lista de material com fornecedores: cadastro, pedido por
 * WhatsApp/e-mail com link próprio, resposta sem login e quadro comparativo.
 *
 *   node backend/src/dominio/__checks__/cotacaoMaterial.check.js
 */
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import {
  itensDaLista, itensParaCotar, numeroWhatsApp, linkWhatsApp, fornecedorValido, aplicarResposta, quadroComparativo,
} from '../cotacao/cotacaoMaterial.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const tenta = (f) => { try { f(); return null } catch (e) { return e } }
const tentaA = async (f) => { try { await f(); return null } catch (e) { return e } }

// ── domínio ──
const lista = { itens: [
  { grupo: 'CC', descricao: 'Cabo solar 6 mm²', unidade: 'm', quantidade: 50, kit: true },
  { grupo: 'CA', descricao: 'Cabo 6', unidade: 'm', quantidade: 75, material: { descricao: 'Cabo 6 mm² 0,6/1 kV' } },
  { grupo: 'Quadro', descricao: 'Quadro de sobrepor 6 posições', unidade: 'pç', quantidade: 1 },
  { grupo: 'Infraestrutura', descricao: 'Eletroduto 3/4"', unidade: 'barra', quantidade: 10 },
] }
const itens = itensParaCotar(lista)
ok(itens.length === 3 && !itens.some((i) => /solar/i.test(i.descricao)), 'item do kit FV não vai para cotação')
ok(itens[0].descricao === 'Cabo 6 mm² 0,6/1 kV' && itens[0].id === 'i1', 'usa o material casado do catálogo')
// Escolha do que pedir (2027-01-02)
const tudo = itensDaLista({ itens: [{ ...lista.itens[0], nota: 'Vem no kit fotovoltaico (não comprar). 50 m vermelho.' }, ...lista.itens.slice(1)] })
ok(tudo.length === 4 && tudo[0].id === 'k1' && tudo[0].kit && tudo[1].id === 'i1', 'lista completa: item do kit aparece, com id que não mexe nos outros')
ok(tudo[0].nota === '50 m vermelho.', 'a loja não recebe a frase "não comprar"')
ok(itensParaCotar(lista, [{ id: 'k1', quantidade: '12,5' }, { id: 'i3', quantidade: 10 }]).map((i) => `${i.id}:${i.quantidade}`).join() === 'k1:12.5,i3:10', 'pede só os escolhidos; do cabo CC do kit, só o que faltou')
ok(tenta(() => itensParaCotar(lista, []))?.codigo === 'SEM_ITEM' && tenta(() => itensParaCotar(lista, [{ id: 'zz', quantidade: 1 }]))?.codigo === 'ITEM_INVALIDO', 'nada marcado ou item desconhecido: recusa')
const av = (d, q = 4, unidade = 'un') => itensParaCotar(lista, [{ descricao: d, unidade, quantidade: q }])[0]
ok(av('Perfil de alumínio', 6, 'barra').id === av('perfil  de aluminio', 2, 'barra').id && av('Perfil', 1).id !== av('Porca', 1).id, 'item acrescentado: mesmo nome, mesmo id nas lojas')
ok(['', null, 0].every((q) => tenta(() => itensParaCotar(lista, [{ id: 'k1', quantidade: q }]))?.codigo === 'SEM_QUANTIDADE'), 'kit sem quantidade digitada: recusa')
ok(tenta(() => itensParaCotar(lista, [{ descricao: 'Porca', quantidade: 1 }, { descricao: 'porca', quantidade: 2 }]))?.codigo === 'ITEM_REPETIDO', 'mesmo item acrescentado duas vezes: recusa')
const resp = (o) => ({ respondido_em: new Date(), precos: Object.entries(o).map(([id, v]) => ({ id, valor_unitario: v })) })
const qm = quadroComparativo([
  { _id: 'a', fornecedor: { nome: 'A' }, itens: itensParaCotar(lista, [{ id: 'i1', quantidade: 75 }]), resposta: resp({ i1: 1 }) },
  { _id: 'b', fornecedor: { nome: 'B' }, itens: itensParaCotar(lista, [{ id: 'i1', quantidade: 75 }, { id: 'i2', quantidade: 1 }]), resposta: resp({ i1: 2, i2: 80 }) },
])
ok(qm.linhas.length === 2 && qm.fornecedores[0].faltando === 0 && qm.fornecedores[0].nao_pedidos.length === 1 && qm.linhas[1].valores[0].motivo === 'nao_pedido', 'item não pedido à loja não é acusado como falta dela')
ok(!qm.fornecedores[0].melhor && qm.fornecedores[1].melhor && qm.fornecedores[0].total_completado === 155 && qm.fornecedores[0].cobranca === null, 'loja com pedido menor não ganha no total')

ok(numeroWhatsApp('(84) 99999-1234') === '5584999991234' && numeroWhatsApp('5584999991234') === '5584999991234' && numeroWhatsApp('') === null, 'WhatsApp: DDD+número ganha 55')
ok(tenta(() => numeroWhatsApp('123'))?.codigo === 'WHATSAPP_INVALIDO', 'WhatsApp curto: recusa')
ok(/^https:\/\/wa\.me\/5584999991234\?text=Ol%C3%A1/.test(linkWhatsApp('5584999991234', 'Olá')), 'link wa.me com texto')
ok(tenta(() => fornecedorValido({ nome: 'X' }))?.codigo === 'SEM_CONTATO' && tenta(() => fornecedorValido({ nome: '', email: 'a@b.co' }))?.codigo === 'SEM_NOME', 'fornecedor: nome e um contato')
ok(tenta(() => fornecedorValido({ nome: 'X', email: 'xx' }))?.codigo === 'EMAIL_INVALIDO', 'fornecedor: e-mail inválido recusa')

const rA = aplicarResposta(itens, { precos: [{ id: 'i1', valor_unitario: '9,50' }, { id: 'i2', valor_unitario: '80' }, { id: 'i3', valor_unitario: '12' }, { id: 'zz', valor_unitario: 1 }], prazo_dias: '3', frete: '30' })
ok(rA.precos.length === 3 && rA.precos[0].valor_unitario === 9.5 && rA.prazo_dias === 3 && rA.frete === 30, 'resposta: vírgula decimal, item desconhecido ignorado')
ok(tenta(() => aplicarResposta(itens, { precos: [{ id: 'i1', valor_unitario: '-1' }] }))?.codigo === 'NUMERO_INVALIDO', 'preço negativo: recusa')
const rB = aplicarResposta(itens, { precos: [{ id: 'i1', valor_unitario: '9' }, { id: 'i2', disponivel: false, valor_unitario: '70' }, { id: 'i3', valor_unitario: '11' }] })
const rC = aplicarResposta(itens, { precos: [{ id: 'i1', valor_unitario: '10' }, { id: 'i2', valor_unitario: '75' }, { id: 'i3', valor_unitario: '' }] })
ok(rB.precos[1].valor_unitario === null && rB.precos[1].disponivel === false, '"não tenho": sem preço')
const q = quadroComparativo([
  { _id: 'a', fornecedor: { nome: 'A' }, itens, resposta: rA },
  { _id: 'b', fornecedor: { nome: 'B' }, itens, resposta: rB },
  { _id: 'c', fornecedor: { nome: 'C' }, itens, resposta: rC },
  { _id: 'd', fornecedor: { nome: 'D' }, itens, resposta: {} },
])
const A = q.fornecedores.find((f) => f.fornecedor === 'A')
ok(A.subtotal === 9.5 * 75 + 80 + 120 && A.total === A.subtotal + 30 && A.faltando === 0, `total A = itens × qtd + frete (${A.total})`)
ok(q.fornecedores.find((f) => f.fornecedor === 'B').faltando === 1 && q.fornecedores.find((f) => f.fornecedor === 'C').faltando === 1, 'item sem preço conta como faltando, não zero')
ok(A.melhor === true && !q.fornecedores.find((f) => f.fornecedor === 'B').melhor, 'melhor total só entre quem cotou tudo (B é mais barato, mas incompleto)')
ok(q.fornecedores.find((f) => f.fornecedor === 'D').respondeu === false && q.fornecedores.find((f) => f.fornecedor === 'D').total === null, 'sem resposta: sem total')
ok(q.linhas[0].menor === 9 && q.linhas[2].menor === 11, 'menor preço por item')

// ── fluxo (banco em memória) ──
const srv = await MongoMemoryServer.create()
await mongoose.connect(srv.getUri())
try {
  const { ProjetoFV } = await import('../../models/ProjetoFV.js')
  const { CongelamentoTecnico } = await import('../../models/CongelamentoTecnico.js')
  const svc = await import('../../services/cotacaoMaterialService.js')
  const EMP = new mongoose.Types.ObjectId()
  const { insertedId: pid } = await ProjetoFV.collection.insertOne({ nome: 'Obra', empresa_id: EMP, localizacao: { cidade: 'Natal', estado: 'RN', endereco_completo: 'Rua X, 1' } })

  let e = await tentaA(() => svc.pedirCotacoes({ projetoId: pid, empresaId: EMP, fornecedorIds: [new mongoose.Types.ObjectId()] }))
  ok(e?.codigo === 'SEM_EXECUTIVO', 'sem Executivo emitido: recusa')
  await CongelamentoTecnico.collection.insertOne({ empresa_id: EMP, projeto_id: pid, marco: 'executivo_emitido', revisao: 2, criado_em: new Date(), hash: 'h', lista_material: lista })

  const lamp = await svc.salvarFornecedor({ empresaId: EMP, dados: { nome: 'Lampadinha', whatsapp: '84 99999-0001' } })
  const alpha = await svc.salvarFornecedor({ empresaId: EMP, dados: { nome: 'Alphatronic', email: 'vendas@alpha.invalid' } })
  e = await tentaA(() => svc.salvarFornecedor({ empresaId: EMP, dados: { nome: 'lampadinha', email: 'x@y.invalid' } }))
  ok(e?.codigo === 'FORNECEDOR_DUPLICADO', 'mesmo nome (sem diferença de maiúsculas): recusa')
  ok((await svc.listarFornecedores(new mongoose.Types.ObjectId())).length === 0, 'fornecedores de outra empresa não aparecem')

  const r = await svc.pedirCotacoes({ projetoId: pid, empresaId: EMP, fornecedorIds: [lamp._id, alpha._id], enviarPorEmail: true, por: 'eng' })
  const pL = r.pedidos.find((x) => x.cotacao.fornecedor.nome === 'Lampadinha')
  const pA = r.pedidos.find((x) => x.cotacao.fornecedor.nome === 'Alphatronic')
  ok(r.pedidos.length === 2 && pL.whatsapp?.startsWith('https://wa.me/5584999990001') && pA.whatsapp === null, 'um pedido por fornecedor; WhatsApp só de quem tem número')
  ok(pL.cotacao.email?.motivo === 'Fornecedor sem e-mail.', 'e-mail: motivo registrado quando não há e-mail')
  const tokL = pL.link.split('/cotacao/')[1]
  const pub = await svc.cotacaoPorToken(tokL)
  ok(pub.itens.length === 3 && pub.cidade_obra === 'Natal/RN' && !JSON.stringify(pub).includes('Rua X'), 'link: itens e cidade, sem endereço do cliente')
  await svc.responderCotacao(tokL, { precos: [{ id: 'i1', valor_unitario: '9,5' }, { id: 'i2', valor_unitario: '80' }, { id: 'i3', valor_unitario: '12' }], prazo_dias: 2 })
  const st = await svc.cotacoesDoProjeto({ projetoId: pid, empresaId: EMP })
  ok(st.revisao === 2 && st.quadro.fornecedores.length === 2 && st.quadro.fornecedores.find((f) => f.fornecedor === 'Lampadinha').total === 912.5, 'quadro da revisão vigente com a resposta')
  ok(st.itens.length === 4 && st.itens.filter((i) => i.kit).length === 1 && st.ultimos_itens.map((i) => i.id).join() === 'i1,i2,i3', 'tela recebe a lista para escolher e o último pedido')
  const so = await svc.pedirCotacoes({ projetoId: pid, empresaId: EMP, fornecedorIds: [lamp._id], escolha: [{ id: 'k1', quantidade: 8 }, { descricao: 'Terminal final 35 mm', unidade: 'un', quantidade: 4 }] })
  ok((await svc.cotacaoPorToken(so.pedidos[0].link.split('/cotacao/')[1])).itens.map((i) => `${i.descricao}:${i.quantidade}`).join() === 'Cabo solar 6 mm²:8,Terminal final 35 mm:4', 'a loja só vê o que foi escolhido, com a quantidade a comprar')
  await svc.revogarCotacao({ projetoId: pid, cotacaoId: so.pedidos[0].cotacao._id })
  await svc.revogarCotacao({ projetoId: pid, cotacaoId: pA.cotacao._id })
  e = await tentaA(() => svc.cotacaoPorToken(pA.link.split('/cotacao/')[1]))
  ok(e?.status === 410, 'cotação cancelada: link 410')
  ok((await svc.cotacoesDoProjeto({ projetoId: pid, empresaId: EMP })).quadro.fornecedores.length === 1, 'cancelada sai do quadro')
  await svc.desativarFornecedor({ empresaId: EMP, id: alpha._id })
  e = await tentaA(() => svc.pedirCotacoes({ projetoId: pid, empresaId: EMP, fornecedorIds: [alpha._id] }))
  ok(e?.codigo === 'FORNECEDOR_INVALIDO', 'fornecedor desativado não recebe pedido')
} finally {
  await mongoose.disconnect(); await srv.stop()
}

console.log(falhas ? `\n${falhas} falha(s)` : '\nOK')
process.exit(falhas ? 1 : 0)
