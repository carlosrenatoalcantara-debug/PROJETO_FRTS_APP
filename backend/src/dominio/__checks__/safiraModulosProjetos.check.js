/**
 * safiraModulosProjetos.check.js — 2026-12-21
 *
 * Os projetos importados citam módulos sem cadastro e a Safira não os via.
 * Prova: acha, ordena por uso, cadastra sozinha só o que a ficha comprova e
 * deixa na fila (com o motivo) todo o resto. Dados de projeto fictícios.
 *
 *   node backend/src/dominio/__checks__/safiraModulosProjetos.check.js
 */
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { itemParaPesquisa, moduloDaFicha, potenciaForaDaFicha, modulosForaDoCatalogo, escolherModulosNovos, modeloLimpo, potenciaDoItem, motivosParaRevisar } from '../safira/modulosDosProjetos.js'
import { SafiraProposta, SafiraExecucao, STATUS_PROPOSTA } from '../../models/Safira.js'
import { Equipamento } from '../../models/Equipamento.js'
import { ProjetoFV } from '../../models/ProjetoFV.js'
import { iniciarRodada, listarPropostas, propostasPorFicha, escolherModelo, aprovarProposta, POR_AUTOMATICO } from '../../services/safiraService.js'
import { temDadoEletrico } from '../leitura/leituraVazia.js'
import { ErroFicha } from '../../services/fichaFabricanteService.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const painel = (marca, modelo, potencia_w = null, fabricante = null) => ({ marca, modelo, potencia_w, quantidade: 10, ...(fabricante ? { fabricante } : {}) })

// ── nomes como o SolarMarket escreve ──────────────────────────────────────────
ok(modeloLimpo('HIKU CS3W-455MS (35MM)') === 'CS3W-455MS', 'tira a linha comercial e a medida')
ok(modeloLimpo('BIFACIAL HIKU6 CS6W-540MB-AG') === 'CS6W-540MB-AG', 'tira "BIFACIAL HIKU6"')
ok(modeloLimpo('TP6L72M(H)-445W') === 'TP6L72M(H)-445W', 'parêntese dentro do código fica')
ok(modeloLimpo('21,33% EFICIENCI', 'JINKO JKM550M-72HL4-V TIGER PRO') === 'JKM550M-72HL4-V', 'código que caiu na marca')
ok(modeloLimpo('TPS TPS 550M-144H1', 'TOPSOLA') === 'TPS 550M-144H1' && modeloLimpo('MONO 550M-144H1') === '550M-144H1', 'sigla da série separada por espaço fica; "MONO" não é sigla')
ok(itemParaPesquisa({ marca: 'TOPSOLA TPS', modelo: 'TPS 550M-144H1' })?.fabricante === 'TOPSOLA', 'sigla repetida na marca não vira marca')
ok(modeloLimpo('Módulo-620W', 'N PLUS') === null && modeloLimpo('600w Bifacial', 'X') === null, 'sem código de série: não pesquisa')
ok(potenciaDoItem({ potencia_w: 3 }, 'CS3W-455MS') === 455 && potenciaDoItem({ potencia_w: 0 }, 'TSM-DE18') === null, 'potência absurda do projeto é ignorada')

const catalogo = [{ tipo: 'modulo', fabricante: 'Osda', modelo: 'ODA550-36V-MH' }, { tipo: 'modulo', fabricante: 'Canadian Solar', modelo: 'CS6U-320P' }]
const P = (...paineis) => ({ equipamentos: { paineis } })
const r = modulosForaDoCatalogo([
  P(painel('OSDA', 'ODA575-36V-MH')), P(painel('OSDA SOLAR', 'ODA575-36V-MH')), P(painel('OSDA', 'ODA550-36V-MH')),
  P(painel('CANADIAN SOLAR HIKU6', 'HIKU6 CS6W-545M', 6)), P(painel('N PLUS', 'Módulo-620W', 620)), { arranjos: [{ paineis: [painel('OSDA', 'ODA575-36V-MH')] }] }, {},
], catalogo)
ok(r.faltando.length === 2 && r.faltando[0].modelo === 'ODA575-36V-MH' && r.faltando[0].usos === 3, 'agrupa por modelo e põe o mais usado primeiro')
ok(r.faltando[1].fabricante === 'Canadian Solar' && r.faltando[1].potencia_wp === 545, 'marca na grafia do catálogo')
ok(r.semModelo === 1, 'conta o projeto sem código de série')

const agora = new Date('2026-12-21T12:00:00Z')
const ha = (h, status) => new Map([[r.faltando[0].chave, { status, criada_em: new Date(agora - h * 3600000) }]])
const volta = (h, s) => escolherModulosNovos(r.faltando, ha(h, s), { agora }).length === 2
ok(!volta(1, 'erro') && volta(7, 'erro'), 'erro espera 6 h')
ok(!volta(24 * 29, 'sem_ficha') && volta(24 * 31, 'sem_ficha'), 'sem ficha espera 30 dias')
ok(!volta(24 * 400, 'rejeitada') && !volta(24 * 400, 'aprovada'), 'rejeitado ou aprovado não volta')

// ── o que pode nascer sozinho ─────────────────────────────────────────────────
const mod = { modelo: 'ODA575-36V-MH', fabricante: 'Osda', potencia_wp: 575 }
const esp = { potencia_wp: 575, voc: 51.3, vmp: 42.7, isc: 14.2, imp: 13.47, coef_temp_voc: -0.25 }
const res = (x = {}, e = {}) => ({ modelo_ficha: 'ODA575-36V-MH', fabricante_ficha: 'OSDA Solar', especificacoes: { ...esp, ...e }, ...x })
const motivos = (x, e, m = mod) => motivosParaRevisar(m, res(x, e), { tipo: 'modulo', campos: [] }, [])
ok(motivos().length === 0, 'mesma placa e números coerentes: pode')
ok(motivos({ modelo_ficha: 'ODA575-36V-MHD' }).length === 1, 'outra versão do modelo: revisar')
ok(motivos({ fabricante_ficha: 'Jinko Solar' }).length === 1 && motivos({ fabricante_ficha: null }).length === 1, 'outro fabricante ou nenhum: revisar')
ok(motivos({ fabricante_ficha: 'Ningbo Osda Solar Co., Ltd' }).length === 0, 'marca dentro da razão social: mesma marca')
ok(motivos({ modelo_ficha: 'ODA575-36V / ODA575-36V-MH' }).length === 0, 'ficha que lista as duas versões na mesma coluna')
ok(motivos({}, { imp: 12 }).length > 0, 'Vmp × Imp não fecha com a potência: revisar')
ok(motivos({}, { coef_temp_voc: null }).length === 1, 'sem coeficiente do Voc: revisar')
ok(motivos({}, { potencia_wp: 580, imp: 13.58 }).length === 1, 'potência diferente da do projeto: revisar')
ok(motivos({ modelo_ficha: 'TSM-545DE19', fabricante_ficha: 'Trina Solar' }, { potencia_wp: 545, vmp: 31.6, imp: 17.25, voc: 37.9, isc: 18.3 }, { modelo: 'TSM-DE19 545', fabricante: 'Trina Solar', potencia_wp: 545 }).length === 0, 'potência em outro lugar do nome: mesma placa')

// ── banco: rodada inteira ─────────────────────────────────────────────────────
const srv = await MongoMemoryServer.create()
await mongoose.connect(srv.getUri())
try {
  const inserir = (nome, item, extra = {}) => ProjetoFV.collection.insertOne({ nome, equipamentos: { paineis: [item] }, ...extra })
  for (const n of ['A', 'B', 'C']) await inserir(n, painel('OSDA', 'ODA575-36V-MH'))
  await inserir('D', painel('HELIUS', 'HMF144T10-570HL')); await inserir('D2', painel('HELIUS', 'HMF144T10-570HL'))
  await inserir('E', painel('SUNOVA', 'SS-555-72MDH'))
  await inserir('F', painel('JINKO', 'JKM460M-60HL4-V'), { excluido: true })
  const antes = JSON.stringify(await ProjetoFV.collection.find().toArray())
  const chamados = []
  const url = 'https://exemplo.test/oda575.pdf'
  const buscarFicha = async ({ equipamento, soWeb }) => {
    chamados.push(equipamento.modelo)
    if (!soWeb) throw new Error('devia ir direto à web')
    if (equipamento.modelo.startsWith('ODA')) return { origem: 'busca_web', url, variantes: ['ODA575-36V-MH'], ...res() }
    if (equipamento.modelo.startsWith('HMF')) return { origem: 'busca_web', url: 'https://exemplo.test/h.pdf', variantes: [], modelo_ficha: 'HMF144T10-570HL', fabricante_ficha: 'Helius', especificacoes: { ...esp, potencia_wp: 570, imp: 11 } }
    throw new ErroFicha('SEM_FICHA', 'não achou')
  }
  const rodar = async () => {
    const x = await iniciarRodada({ gatilho: 'manual', deps: { buscarFicha, extrair: async () => ({}), intervaloMs: 0 } })
    for (let i = 0; x.rodada && i < 100; i++) {
      if ((await SafiraExecucao.findById(x.rodada._id).lean()).status !== 'rodando') break
      await new Promise((f) => setTimeout(f, 50))
    }
    return x
  }
  const x = await rodar()
  ok(x.alvos.length === 3 && chamados.join() === 'ODA575-36V-MH,HMF144T10-570HL,SS-555-72MDH', `pesquisa do mais usado ao menos; excluído fica fora — ${chamados.join()}`)
  const eq = await Equipamento.find().lean()
  ok(eq.length === 1 && eq[0].modelo === 'ODA575-36V-MH' && eq[0].especificacoes.voc === 51.3, 'só a placa comprovada virou cadastro')
  ok(eq[0].datasheet_url === url && eq[0].fonte_dados?.voc?.url === url && eq[0].fonte_dados.voc.aprovado_por === POR_AUTOMATICO, 'cadastro guarda o link da ficha e quem gravou')
  const ps = await listarPropostas()
  const de = (m) => ps.find((p) => p.modelo === m)
  ok(de('ODA575-36V-MH').status === STATUS_PROPOSTA.APROVADA && de('ODA575-36V-MH').decidida_por === POR_AUTOMATICO, 'histórico mostra o cadastro automático')
  ok(de('HMF144T10-570HL').status === STATUS_PROPOSTA.PENDENTE && /Vmp × Imp/.test(de('HMF144T10-570HL').alertas.join()), 'leitura incoerente espera o operador, com o motivo')
  ok(de('SS-555-72MDH').status === STATUS_PROPOSTA.SEM_FICHA && de('SS-555-72MDH').fonte.usos === 1, 'sem ficha: registrado')
  chamados.length = 0
  await rodar()
  ok(!chamados.includes('SS-555-72MDH') && !chamados.includes('HMF144T10-570HL'), 'segunda rodada não repete')
  ok(JSON.stringify(await ProjetoFV.collection.find().toArray()) === antes, 'nenhum projeto foi alterado')
  const antigas = Array.from({ length: 12 }, (_, i) => ({ tipo: 'modulo', modelo: `H${i}`, status: 'sem_ficha', criada_em: new Date(Date.now() + 1000 + i) }))
  await SafiraProposta.insertMany(antigas)
  ok((await listarPropostas({ limite: 5 })).some((p) => p.modelo === 'HMF144T10-570HL'), 'histórico longo não esconde o que espera decisão')

  // ── ficha de família enviada: só o que os projetos usam ────────────────────
  await SafiraProposta.deleteMany({}); await Equipamento.deleteMany({})
  const familia = [560, 570, 575, 580].map((wp) => ({ tipo: 'modulo', fabricante: null, modelo: `ODA${wp}-36V-MH`, especificacoes: { ...esp, potencia_wp: wp, imp: wp / 42.7 } }))
  const enviar = (itens) => propostasPorFicha({ buffer: Buffer.from('%PDF'), arquivo: 'oda.pdf', tipo: 'modulo', soProjetos: true, deps: { extrair: async () => ({ r: { itens }, texto: '' }) } })
  const f1 = await enviar(familia)
  const cad = await Equipamento.find().lean()
  ok(f1.propostas.length === 1 && f1.propostas[0].status === 'aprovada' && cad.length === 1 && cad[0].modelo === 'ODA575-36V-MH', 'família de 4: cadastra só a placa que os projetos usam')
  ok(cad[0].fonte_dados.voc.arquivo === 'oda.pdf' && cad[0].ficha_fabricante?.especificacoes?.voc === 51.3 && cad[0].ficha_fabricante.fonte.sha256?.length === 64, 'guarda o nome do arquivo e a ficha lida')
  ok((await enviar(familia)).propostas.length === 0, 'mesma ficha de novo: nada a fazer')
  const ruim = [{ tipo: 'modulo', fabricante: 'Helius', modelo: 'HMF144T10-570HL', especificacoes: { ...esp, potencia_wp: 570, imp: 11 } }]
  ok((await enviar(ruim)).propostas[0].status === 'pendente' && (await enviar(ruim)).propostas.length === 0 && await Equipamento.countDocuments() === 1, 'leitura incoerente fica na fila, uma vez só')
  ok(moduloDaFicha({ modelo: 'ODA580-36V-MH', especificacoes: { potencia_wp: 580 } }, [mod]) === null, 'outra potência da família não casa')

  // ── a ficha é da família e o leitor não sabe qual (casos reais de 21/12) ───
  const linha = (modelo, wp) => ({ modelo, fabricante: 'Znshine', especificacoes: { ...esp, potencia_wp: wp, imp: wp / 42.7 } })
  const itensZn = [linha('ZXM7-SHLD144 Series 550W', 550), linha('ZXM7-SHLD144 Series 555W', 555), linha('ZXM7-SHLD108 Series 555W', 555)]
  ok(/530 a 550 W e não traz 575 W/.test(potenciaForaDaFicha({ potencia_wp: 575 }, [linha('H 530W', 530), linha('H 550W', 550)])), 'potência fora da ficha: diz a faixa')
  ok(potenciaForaDaFicha({ potencia_wp: 555 }, itensZn) === null, 'potência presente: operador escolhe')
  await SafiraProposta.deleteMany({}); await Equipamento.deleteMany({}); await ProjetoFV.collection.deleteMany({})
  await inserir('Z', painel('ZNSHINE', 'ZXM7-SHLDD144-555/M')); await inserir('Z2', painel('ZNSHINE', 'ZXM7-SHLDD144-555/M'))
  await inserir('H', painel('HONOR SOLAR HY-M10/144H', 'HY-M10/144H 575W')); await inserir('H2', painel('HONOR SOLAR HY-M10/144H', 'HY-M10/144H 575W'))
  await inserir('H3', painel('HONOR SOLAR HY-M10/144H', 'HY-M10/144H 550W'))
  const honor = [530, 550].map((wp) => ({ ...linha(`HY-M10/144H ${wp}W`, wp), fabricante: 'Honor Solar' }))
  const pesquisados = []
  const familiaWeb = async ({ equipamento }) => {
    pesquisados.push(equipamento.modelo)
    const itens = equipamento.modelo.startsWith('ZXM') ? itensZn : honor
    return { origem: 'busca_web', url: 'https://exemplo.test/f.pdf', variantes: itens.map((i) => i.modelo), itens, especificacoes: null, motivo: 'A ficha traz 2 modelo(s)…' }
  }
  const z = await iniciarRodada({ gatilho: 'manual', deps: { buscarFicha: familiaWeb, extrair: async () => ({}), intervaloMs: 0 } })
  for (let i = 0; i < 100 && (await SafiraExecucao.findById(z.rodada._id).lean()).status === 'rodando'; i++) await new Promise((f) => setTimeout(f, 50))
  const h550 = await Equipamento.findOne({ modelo: 'HY-M10/144H 550W' }).lean()
  ok(h550?.datasheet_url === 'https://exemplo.test/f.pdf' && !pesquisados.includes('HY-M10/144H 550W'), 'ficha achada para a de 575 W cadastra a de 550 W, sem nova busca')
  const lz = await listarPropostas()
  ok(lz.find((p) => p.modelo === 'HY-M10/144H 575W').status === 'sem_ficha', '575 W fora da ficha: não pede escolha impossível')
  const pz = lz.find((p) => p.modelo === 'ZXM7-SHLDD144-555/M')
  ok(pz.status === 'escolher_modelo' && pz.fonte.opcoes.length === 3 && !pz.fonte.opcoes[0].especificacoes, 'dúvida de nome: a tela recebe as opções')
  await escolherModelo(pz._id, 'ZXM7-SHLD144 Series 555W')
  const pz2 = await SafiraProposta.findById(pz._id).lean()
  ok(pz2.status === 'pendente' && pz2.modelo === 'ZXM7-SHLDD144-555/M' && pz2.alertas.some((a) => /Confira o nome/.test(a)) && !pz2.fonte.opcoes, 'escolhido: vira pendente com o nome do projeto e o aviso')
  const apz = await aprovarProposta(pz._id, pz2.campos.map((c) => c.key), 'teste')
  ok((await Equipamento.findById(apz.equipamento_id).lean()).especificacoes.potencia_wp === 555, 'aprovado com os dados da coluna de 555 W')
  // Proposta antiga (só nomes): relê o PDF; outra potência vira outra placa.
  const velha = await SafiraProposta.create({ novo: true, tipo: 'modulo', fabricante: 'Honor', modelo: 'HY-M10/144H 575W', status: 'escolher_modelo', variantes: ['HY-M10/144H 530W'], fonte: { origem: 'busca_web', url: 'https://exemplo.test/f.pdf', chave_projeto: 'HYM10144H575' } })
  await escolherModelo(velha._id, 'HY-M10/144H 530W', { deps: { buscarFicha: familiaWeb } })
  const v2 = await SafiraProposta.findById(velha._id).lean()
  ok(v2.modelo === 'HY-M10/144H 530W' && !v2.fonte.chave_projeto && /outra placa/.test(v2.alertas[0]), 'escolher outra potência não finge ser a do projeto')
  let recusa = null
  try { await escolherModelo(velha._id, 'X') } catch (e) { recusa = e.codigo }
  ok(recusa === 'JA_DECIDIDA', 'não escolhe duas vezes')
  await ProjetoFV.collection.deleteMany({})
  for (const [n, m, k] of [['A', 'OSDA', 'ODA575-36V-MH'], ['D', 'HELIUS', 'HMF144T10-570HL'], ['E', 'SUNOVA', 'SS-555-72MDH']]) await inserir(n, painel(m, k))

  // ── só o nome difere e a potência é única: dados à vista, com o aviso ─────
  await SafiraProposta.deleteMany({}); await Equipamento.deleteMany({}); const guardados = await ProjetoFV.collection.find().toArray()
  await ProjetoFV.collection.deleteMany({}); await inserir('Z', painel('ZNSHINE', 'ZXM7-SHLDD144-555/M'))
  const u = await iniciarRodada({ gatilho: 'manual', deps: { extrair: async () => ({}), intervaloMs: 0, buscarFicha: async () => ({ origem: 'busca_web', url: 'https://exemplo.test/z.pdf', variantes: [], itens: itensZn.slice(0, 2), especificacoes: null }) } })
  for (let i = 0; i < 100 && (await SafiraExecucao.findById(u.rodada._id).lean()).status === 'rodando'; i++) await new Promise((f) => setTimeout(f, 50))
  const [pu] = await listarPropostas()
  ok(pu.status === 'pendente' && pu.campos.find((c) => c.key === 'potencia_wp').proposto === 555 && /SHLD144/.test(pu.alertas.join()) && await Equipamento.countDocuments() === 0, 'ZNShine 555: mostra os dados e avisa do nome, sem cadastrar sozinha')
  let vazia = null
  try { await enviar([{ tipo: 'modulo', modelo: 'ZXM7-SHLDD144-555/M', especificacoes: { dimensoes: '2278x1134x30' } }]) } catch (e) { vazia = e.codigo }
  ok(vazia === null || vazia === 'EXTRACAO_VAZIA', 'ficha sem números não vira cartão vazio')
  ok(await SafiraProposta.countDocuments() === 1, 'nenhum cartão vazio criado')
  await ProjetoFV.collection.deleteMany({}); await ProjetoFV.collection.insertMany(guardados)
  const f695 = [{ modelo: 'RSM132-8-695', fabricante: 'Risen', potencia_wp: 695, chave: 'x' }]
  ok(moduloDaFicha({ modelo: 'RSM132-8-695BNDG', especificacoes: { potencia_wp: 695 } }, f695) === f695[0], 'nome contido e mesma potência: candidato')
  ok(motivosParaRevisar(f695[0], { modelo_ficha: 'RSM132-8-695BNDG', fabricante_ficha: 'Risen', especificacoes: { ...esp, potencia_wp: 695, imp: 695 / 42.7, isc: 17.2 } }, { tipo: 'modulo', campos: [] }).length === 1, '… mas nunca cadastra sozinha')
  ok(moduloDaFicha({ modelo: 'ZXM7-UPLDD144 Series 595W', especificacoes: { potencia_wp: 595 } }, [{ modelo: 'ZXM7-UPLDD144-595', potencia_wp: 595 }]) !== null, '"Series" no nome não atrapalha')
  ok(temDadoEletrico({ dados: { variantes: [{ voc_v: '50.5' }] } }) && !temDadoEletrico({ dados: { modelo: 'ODA575', variantes: [{ modelo: 'ODA575', dimensoes: '2278x1134' }] } }), 'leitura só com o nome é reconhecida como vazia')
  const { pdfComoImagem } = await import('../../ai/compactarPdf.js')
  ok(await pdfComoImagem(Buffer.from('nada')) === null, 'PDF inválido: não derruba a leitura')

  // Busca fora do ar: para na primeira falha.
  await SafiraProposta.deleteMany({}); await Equipamento.deleteMany({})
  const y = await iniciarRodada({ gatilho: 'manual', deps: { buscarFicha: async () => { throw new ErroFicha('BUSCA_INDISPONIVEL', 'sem cota') }, extrair: async () => ({}), intervaloMs: 0 } })
  let fim
  for (let i = 0; i < 100; i++) { fim = await SafiraExecucao.findById(y.rodada._id).lean(); if (fim.status !== 'rodando') break; await new Promise((f) => setTimeout(f, 50)) }
  ok(fim.processados === 1 && /2 equipamento/.test(fim.erro ?? ''), `sem cota: para e deixa o resto para depois — ${fim.erro}`)
} finally {
  await mongoose.disconnect(); await srv.stop()
}
if (falhas) { console.error(`${falhas} falha(s)`); process.exit(1) }
console.log('safiraModulosProjetos: ok')
