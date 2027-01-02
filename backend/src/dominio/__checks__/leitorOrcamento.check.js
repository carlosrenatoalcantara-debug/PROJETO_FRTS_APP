/**
 * leitorOrcamento.check.js — 2027-01-02
 * Orçamento que a loja devolve (PDF/foto): leitura, casamento com o pedido,
 * aviso do que faltou, comparação justa e preço por loja no catálogo.
 * Papéis SINTÉTICOS no layout real de cada loja; preços e nomes inventados.
 *   node backend/src/dominio/__checks__/leitorOrcamento.check.js
 */
import mongoose from 'mongoose'
import PDFDocument from 'pdfkit'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { lerOrcamento, agruparLinhas } from '../cotacao/leitorOrcamento.js'
import { casarOrcamento, comparar, precoNaUnidade } from '../cotacao/casarOrcamento.js'
import { quadroComparativo, aplicarOrcamento } from '../cotacao/cotacaoMaterial.js'

let falhas = 0
const ok = (c, m) => { console.log(`${c ? '✓' : '✗ FALHOU'} ${m}`); if (!c) falhas++ }
const tentaA = async (f) => { try { await f(); return null } catch (e) { return e } }
// "x:texto | x:texto" → células
const papel = (t) => t.trim().split('\n').map((l) => l.split(' | ').map((c) => { const [, x, s] = /^\s*(\d+):(.*)$/.exec(c); return { x: Number(x), texto: s.trim() } }))

// ── Comcel: desconto por linha em R$ ──
const comcel = lerOrcamento(papel(`
50:ORÇAMENTO DE VENDA - COMCEL
300:NÚMERO: | 400:900001
20:CNPJ: 07.095.972/0001-56 | 300:DATA:20/12/2026 16:12
22:CÓD. | 155:DESCRIÇÃO | 319:UN | 345:QTD | 390:VLR | 430:VLR TOT | 483:DESC | 526:VLR LIQ
29:320245 CABO NAX FLEX 10,0MM HEPR PT 1KV / MARCA | 322:MT | 357:50,00 | 402:10,00 | 454:500,00 | 495:50,00 | 551:450,00
29:320246 CABO NAX FLEX 10,0MM HEPR VD 1KV / MARCA | 322:MT | 357:25,00 | 402:10,00 | 454:250,00 | 495:25,00 | 551:225,00
29:300197 ELETRODUTO LISO 3/4 BRANCO | 322:VA | 357:9,00 | 402:20,00 | 454:180,00 | 495:18,00 | 551:162,00
300:DESCONTO TOTAL | 450:10,00 % | 500:93,00
300:VALOR LIQUIDO | 500:837,00
20:Orçamento válido por 48 horas.`))
ok(comcel.loja === 'Comcel' && comcel.numero === '900001' && comcel.emitido_em === '2026-12-20' && comcel.validade_dias === 2, 'Comcel: loja, número, data e validade')
ok(comcel.linhas.length === 3 && comcel.linhas[0].valor_unitario === 10 && comcel.linhas.every((l) => l.confere) && comcel.fecha && comcel.desconto_compra.valor === 93 && comcel.desconto_compra.percentual === 10, 'Comcel: mesma % em todas as linhas é desconto da compra: vale o preço do item (10,00)')

// ── Ivanlux: descrição em duas linhas, preço já com desconto; "Total Produtos" é o bruto ──
const ivan = lerOrcamento(papel(`
20:02.152.950/0001-67
20:Nº Orçamento: 900002 | 300:Emissão: 21/12/2026
89:Qtd. Un. Descrição | 262:Fabricante | 322:NCM | 416:Preço | 452:Desc. Preço Unt | 530:SubTotal
34:>1 | 46:24165 | 88:50,000 MT | 128:CABO FLEXIVEL 10.MM2 PRETO | 262:MARCA | 315:85444900 | 416:12,00 | 469:0 | 492:12,00 | 544:600,00
128:0,6/1KV HEPR
38:2 | 46:20151 | 88:9,000 UN | 128:ELETRODUTO LISO 3/4" 25MM | 262:MARCA | 315:39174090 | 353:24A3 | 420:30,00 | 455:10,00 | 496:20,00 | 544:180,00
128:CLASSE A C/3MT BRANCO
32:Peso Liquido: 182 | 131:Peso Bruto: 182 | 440:Total Produtos: | 528:870,00
32:Validade: 2 DIAS | 473:Frete: | 544:0,00
473:Desconto: | 544:90,00
473:Liquido: | 544:780,00`))
ok(ivan.linhas[0].descricao === 'CABO FLEXIVEL 10.MM2 PRETO 0,6/1KV HEPR' && ivan.linhas[1].valor_unitario === 20, 'Ivanlux: descrição continua na linha de baixo; preço com desconto')
ok(ivan.fecha && ivan.desconto_compra === null && ivan.validade_dias === 2 && ivan.frete === 0, 'Ivanlux: desconto só de um item faz parte do preço dele')

// ── Alphatronic: desconto só no fim → fora do preço ──
const alfa = lerOrcamento(papel(`
20:02.162.198/0001-35
20:Nº Orçamento: 900003 | 300:Emissão: 22/12/2026
38:1 | 52:9746 | 105:50,00 | 130:MT | 155:CABO RETALHO FLEX 10MM² AZUL | 357:MATERIAL | 456:10,00 | 490:0,00 | 544:500,00
38:2 | 52:12609 | 108:3,00 | 130:UN | 155:DISJUNTOR 1PC 25A | 357:MARCA | 456:100,00 | 490:0,00 | 544:300,00
440:Total: | 528:800,00
440:Desconto: | 528:80,00
440:Liquido: | 528:720,00`))
ok(alfa.fecha && alfa.desconto_compra.valor === 80 && alfa.linhas[0].valor_unitario === 10 && alfa.linhas[1].valor_unitario === 100, 'Alphatronic: desconto do fim não mexe no preço do item')

// Pedido da Alphatronic: 5% espalhados nas linhas (desconto da linha em R$, preço já menor).
const ped = lerOrcamento(papel(`
38:12729 | 68:2,00 | 106:UND | 125:CANALETA 80X80 | 323:MARCA | 477:10,00 | 508:95,00 | 541:190,00
38:13055 | 68:15,00 | 106:UN | 125:DISJUNTOR 1PC 40A 3KA | 323:MARCA | 480:7,50 | 512:9,50 | 541:142,50
300:Desconto: %5,00 | 541:17,50
300:Liquido: | 541:332,50`))
ok(ped.fecha && ped.linhas[0].valor_unitario === 100 && ped.linhas[1].valor_unitario === 10 && ped.desconto_compra.valor === 17.5, 'Alphatronic (pedido): 5% em tudo volta ao preço do item')

// ── soma que não fecha ──
const furo = lerOrcamento(papel(`
38:1 | 52:9746 | 105:50,00 | 130:MT | 155:CABO FLEX 10MM² AZUL | 456:10,00 | 490:0,00 | 544:500,00
38:2 | 52:9747 | 105:2,00 | 130:UN | 155:DISJUNTOR SEM PRECO
440:Liquido: | 528:720,00`))
ok(!furo.fecha && furo.nao_lidas === 1 && furo.avisos.some((a) => /não foi lida/.test(a)), 'linha ilegível: avisa que a soma não fecha e que faltou ler')

// ── Lampadinha: foto, separadores viram lixo e a vírgula some ──
const ocr = lerOrcamento(['j 7 Nome : 1 CLIENTE', '| 24022: 16,000! UN ! INTERRUPTOR SIMPLES 10A MARCA : 85365090 : 680100: 9,80: 156,80 : E',
  '14 24035: — 37,000! UN | TOMADA 2P+T20A MARCA li 853668910 : — 680120: 1062: 39294! SE', '| TOTAL MERCADORIA : 549,74 :'].map((t) => [{ x: null, texto: t }]), { ocr: true })
ok(ocr.linhas.length === 2 && ocr.linhas[1].valor_unitario === 10.62 && ocr.fecha, 'foto: vírgula perdida volta (1062 → 10,62) e a soma fecha')
ok(agruparLinhas([{ x: 9, y: 11, texto: 'b' }, { x: 1, y: 10, texto: 'a' }, { x: 1, y: 20, texto: 'c' }]).map((l) => l.map((c) => c.texto).join('')).join() === 'ab,c', 'pedaços na mesma altura viram uma linha')

// ── casamento ──
const ITENS = [['Cabo 10mm² 450/750', 'm', 50], ['Cabo 10mm² 450/750 verde/amarelo', 'm', 25], ['Disjuntor 1P 25 A', 'un', 1], ['Eletroduto PVC rígido 3/4" (barra 3 m)', 'barra', 9]]
  .map(([descricao, unidade, quantidade], i) => ({ id: `i${i + 1}`, descricao, unidade, quantidade }))
const c1 = casarOrcamento(ITENS, comcel.linhas)
ok(c1.itens[0].valor_unitario === 10 && c1.itens[0].linhas[0] === 0 && c1.itens[1].linhas[0] === 1, 'cabo verde vai para o aterramento, preto para a fase')
ok(c1.itens[3].situacao === 'certo', 'vara = barra')
ok(c1.faltaram.join() === 'i3', 'acusa o que a loja não cotou (disjuntor)')
ok(comparar('Cabo 10mm² 450/750', 'CABO FLEX 6MM2 PRETO').perigo && casarOrcamento([ITENS[0]], [{ n: 0, descricao: 'CABO FLEX 6MM2 PRETO', unidade: 'MT', quantidade: 50, valor_unitario: 5, confere: true }]).faltaram.length === 1, 'cabo mais fino nunca é sugerido')
ok(comparar('Disjuntor 1P 25 A', 'DISJUNTOR 1PC 40A 3KA').perigo === true && comparar('Cabo 4mm²', 'Disjuntor 4A') === null, 'disjuntor de outra corrente: não sugere; outra família: não compara')
ok(comparar('Cabo 10mm²', 'CABO ALUMINIO 10MM2').difere.length === 1, 'alumínio no lugar de cobre: diferente')
ok(comparar('Quadro de sobrepor 8 posições', 'QUADRO SOBREPOR P/ 9 DIN').difere.length === 0 && comparar('Quadro de sobrepor 12 posições', 'QUADRO P/ 9 DIN').difere.length === 1, 'quadro maior serve, menor não')
const EST = ['Perfil de alumínio', 'Terminal intermediário', 'Terminal final', 'Parafuso estrutural', 'Parafuso cabeça de martelo', 'Porca'].map((descricao, i) => ({ id: `x${i}`, descricao, unidade: 'un', quantidade: 1 }))
const LOJA = ['PORCA SEXTAVADA FLANG M10', 'PARAFUSO CABECA DE MARTELO M10 X 30MM', 'PARAFUSO ESTRUTURAL P/ MADEIRA M10', 'TERMINAL FINAL 35 MM', 'TERMINAL INTERMEDIARIO 30-40MM', 'PERFIL UNIVERSAL 6,30MT'].map((descricao, n) => ({ n, descricao, unidade: 'UN', quantidade: 1, valor_unitario: 1, confere: true }))
ok(casarOrcamento(EST, LOJA).itens.map((x) => x.linhas[0]).join() === '5,4,3,2,1,0', 'estrutura: cada peça liga à sua linha')
ok(comparar('Calha zincada lisa', 'CALHA LISA ZINCADA 2M')?.conferir.length === 1 && comparar('Calha zincada', 'TORNEIRA') === null, 'item que o app não conhece: pelo nome, para conferir')
ok(precoNaUnidade({ unidade: 'PÇ', descricao: 'CABO FLEX 4,0MM² PRETO', valor_unitario: 400, quantidade: 1 }, 'm').valor === null, 'peça sem metragem escrita: não inventa preço por metro')
ok(precoNaUnidade({ unidade: 'RL', descricao: 'CABO FLEX 4,0MM PT ROLO 100M', valor_unitario: 400, quantidade: 1 }, 'm').valor === 4, 'rolo com 100 m escrito: R$ 4,00/m')

// ── quadro: incompleto nunca é o mais barato ──
const resp = (pr, x = {}) => ({ respondido_em: new Date(), precos: Object.entries(pr).map(([id, v]) => ({ id, valor_unitario: v, disponivel: true, ...(x[id] ?? {}) })) })
const q = quadroComparativo([
  { _id: 'a', fornecedor: { nome: 'A', whatsapp: '5584999990000' }, itens: ITENS, resposta: resp({ i1: 5, i2: 5, i3: null, i4: 20 }) },
  { _id: 'b', fornecedor: { nome: 'B' }, itens: ITENS, resposta: resp({ i1: 6, i2: 6, i3: 400, i4: 21 }) },
  { _id: 'c', fornecedor: { nome: 'C' }, itens: ITENS, resposta: resp({ i1: 1, i2: 6, i3: 500, i4: 30 }, { i1: { alternativa: true } }) },
])
const [A, B, C] = q.fornecedores
ok(A.total === 555 && !A.melhor && B.melhor && A.faltantes[0].descricao === 'Disjuntor 1P 25 A', 'A parece mais barata (555), mas faltou o disjuntor: não ganha')
ok(A.total_completado === 955 && /Disjuntor 1P 25 A: 1 un/.test(A.cobranca.texto) && A.cobranca.whatsapp.startsWith('https://wa.me/5584999990000'), 'total completado com a outra loja e mensagem pedindo o que faltou')
ok(q.linhas[0].menor === 5 && C.faltantes[0].diferente === true, 'produto diferente não concorre e conta como faltante')
ok(q.compra.total === 5 * 75 + 400 + 180 && q.compra.economia === B.total - q.compra.total, 'compra dividida: cada item na loja mais barata')
ok(quadroComparativo([{ _id: 'c', fornecedor: { nome: 'C' }, itens: ITENS, escolhidos: ['i1'], resposta: resp({ i1: 1 }, { i1: { alternativa: true } }) }]).linhas[0].valor === 1, 'pessoa escolheu o diferente: passa a valer')
const velha = { ...resp({ i1: 5 }), orcamento: { emitido_em: new Date(Date.now() - 40 * 864e5), por: 'eu' } }
ok(quadroComparativo([{ _id: 'a', fornecedor: { nome: 'A' }, itens: ITENS, resposta: velha }]).linhas[0].valores[0].antigo === true, 'orçamento com mais de 30 dias: avisado')
let e0 = null; try { aplicarOrcamento(ITENS, { precos: [{ id: 'i1', valor_unitario: '0' }] }) } catch (e) { e0 = e }
ok(e0?.codigo === 'PRECO_ZERO', 'preço zero é recusado')

// ── fluxo com PDF de verdade e banco ──
const pdf = await new Promise((r) => {
  const d = new PDFDocument({ size: 'A4', margin: 20 }); const b = []; d.on('data', (x) => b.push(x)); d.on('end', () => r(Buffer.concat(b)))
  d.fontSize(7)
  const t = (y, ...cs) => cs.forEach(([x, s]) => d.text(s, x, y, { lineBreak: false }))
  t(20, [20, 'ALPHATRONIC COM E SERVICOS LTDA'], [300, '02.162.198/0001-35']); t(40, [20, 'Nº Orçamento: 900004'], [300, `Emissão: ${new Date().toLocaleDateString('pt-BR')}`])
  t(50, [20, 'Cliente: FULANO DE TAL'], [300, 'CNPJ/CPF: 111.444.777-35']); t(60, [20, 'Endereço: RUA INVENTADA, 10 - texto de enchimento para o papel ter cara de orçamento completo da loja'])
  t(80, [38, '1'], [52, '9745'], [105, '75,00'], [130, 'MT'], [155, 'CABO RETALHO FLEX 10MM² PRETO'], [357, 'MARCA'], [456, '10,00'], [490, '0,00'], [544, '750,00'])
  t(92, [38, '2'], [52, '9618'], [105, '9,00'], [130, 'UN'], [155, 'ELETRODUTO RIGIDO PVC 25MM 3/4" 3M'], [357, 'MARCA'], [456, '7,00'], [490, '0,00'], [544, '63,00'])
  t(110, [440, 'Liquido:'], [544, '813,00']); d.end()
})
const srv = await MongoMemoryServer.create()
await mongoose.connect(srv.getUri())
try {
  const { ProjetoFV } = await import('../../models/ProjetoFV.js')
  const { CongelamentoTecnico } = await import('../../models/CongelamentoTecnico.js')
  const { CotacaoMaterial } = await import('../../models/CotacaoMaterial.js')
  const { Material } = await import('../../models/Material.js')
  const svc = await import('../../services/cotacaoMaterialService.js')
  const EMP = new mongoose.Types.ObjectId()
  const mat = await Material.create({ empresa_id: EMP, descricao: 'Cabo 10mm² 450/750', categoria: 'cabos', classe: 'commodity', unidade: 'm', precoReferencia: { valor: 15 } })
  const { insertedId: pid } = await ProjetoFV.collection.insertOne({ nome: 'Obra', empresa_id: EMP })
  await CongelamentoTecnico.collection.insertOne({ empresa_id: EMP, projeto_id: pid, marco: 'executivo_emitido', revisao: 1, criado_em: new Date(), hash: 'h',
    lista_material: { itens: ITENS.map((i) => ({ ...i, material: i.id === 'i1' ? { _id: mat._id, descricao: mat.descricao } : null })) } })
  const f1 = await svc.salvarFornecedor({ empresaId: EMP, dados: { nome: 'Alphatronic', whatsapp: '84 99999-0001' } })
  const f2 = await svc.salvarFornecedor({ empresaId: EMP, dados: { nome: 'Ivanlux', whatsapp: '84 99999-0002' } })
  const { pedidos } = await svc.pedirCotacoes({ projetoId: pid, empresaId: EMP, fornecedorIds: [f1._id, f2._id] })
  const idDe = (n) => pedidos.find((p) => p.cotacao.fornecedor.nome === n).cotacao._id
  const base = { projetoId: pid, empresaId: EMP }
  const l = await svc.lerOrcamentoDaLoja({ ...base, cotacaoId: idDe('Alphatronic'), buffer: pdf })
  ok(l.leitura.fecha && l.sugestao.itens[0].valor_unitario === 10 && l.sugestao.faltaram.join() === 'i2,i3', 'PDF de verdade: lê, sugere e acusa os 2 que faltaram')
  ok(!/FULANO|111\.444|INVENTADA/.test(JSON.stringify(l)), 'nome, CPF e endereço do papel não saem da leitura')
  ok((await CotacaoMaterial.findById(idDe('Alphatronic')).lean()).resposta?.respondido_em == null, 'ler não grava nada')
  const errada = await svc.lerOrcamentoDaLoja({ ...base, cotacaoId: idDe('Ivanlux'), buffer: pdf })
  ok(/parece ser da Alphatronic/.test(errada.leitura.avisos[0]), 'orçamento anexado na loja errada: avisa')
  ok((await tentaA(() => svc.lerOrcamentoDaLoja({ ...base, cotacaoId: idDe('Ivanlux'), buffer: Buffer.from('oi, não sou pdf') })))?.codigo === 'TIPO_INVALIDO', 'arquivo de outro tipo: recusa')
  ok((await tentaA(() => svc.lerOrcamentoDaLoja({ ...base, empresaId: new mongoose.Types.ObjectId(), cotacaoId: idDe('Ivanlux'), buffer: pdf })))?.status === 404, 'outra empresa não lê')
  const corpo = (v, dias = 0) => ({ precos: [{ id: 'i1', valor_unitario: v, descricao_loja: 'CABO' }, { id: 'i2', valor_unitario: '' }], orcamento: { numero: '1', emitido_em: new Date(Date.now() - dias * 864e5).toISOString() } })
  const r1 = await svc.confirmarOrcamento({ ...base, cotacaoId: idDe('Alphatronic'), corpo: corpo('10,50'), atualizarPrecos: true, por: 'eng' })
  let m = await Material.findById(mat._id).lean()
  ok(r1.faltaram.length === 3 && m.precoReferencia.valor === 10.5 && m.precosLojas[0].fornecedor === 'Alphatronic', 'confirmado: diz o que faltou e o catálogo recebe o preço')
  await svc.confirmarOrcamento({ ...base, cotacaoId: idDe('Ivanlux'), corpo: corpo('9', 45), atualizarPrecos: true, por: 'eng' })
  m = await Material.findById(mat._id).lean()
  ok(m.precosLojas.length === 2 && m.precoReferencia.valor === 10.5, 'preço de 45 dias fica no histórico e não vira a referência')
  await svc.confirmarOrcamento({ ...base, cotacaoId: idDe('Ivanlux'), corpo: corpo('11') })
  ok((await Material.findById(mat._id).lean()).precosLojas.find((x) => x.fornecedor === 'Ivanlux').valor === 9, 'sem marcar a opção, o catálogo não muda')
  const e1 = await svc.escolherLoja({ ...base, itemId: 'i1', cotacaoId: idDe('Ivanlux') })
  ok(e1.quadro.linhas[0].valor === 11 && e1.quadro.linhas[0].menor === 10.5, 'escolher outra loja: ela passa a valer, a mais barata continua visível')
  ok((await svc.escolherLoja({ ...base, itemId: 'i1' })).quadro.linhas[0].valor === 10.5, 'voltar para a mais barata')
  ok((await tentaA(() => svc.escolherLoja({ ...base, itemId: 'i3', cotacaoId: idDe('Ivanlux') })))?.codigo === 'SEM_PRECO', 'não dá para escolher loja que não cotou o item')
} finally { await mongoose.disconnect(); await srv.stop() }
console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo')
process.exit(falhas ? 1 : 0)
