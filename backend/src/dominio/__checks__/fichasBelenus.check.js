/**
 * fichasBelenus.check.js — 2027-01-01
 *   1. produto do site: potência, marca, rede; acessório fica de fora;
 *   2. qual produto serve ao equipamento e qual variante da ficha é a do produto;
 *   3. leitura do site: pausa, 429, cache de um dia, fora do ar;
 *   4. levas: amostra, custo, já cadastrado não paga, IA fora do ar, fila sem repetição.
 *   5. cadastro sozinho: só com modelo e números escritos no PDF e site confirmando.
 *   node backend/src/dominio/__checks__/fichasBelenus.check.js
 */
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { produtoDaVitrine, datasheetDoDetalhe, produtosDoEquipamento, itensDoProduto, avisosDoSite, ordemDeLeitura } from '../safira/belenus.js'
import { listaBelenus, viaBelenus, limparListaBelenus } from '../../services/catalogoBelenus.js'
import { duvidasDaFicha, numeroNoTexto } from '../safira/provaDistribuidor.js'
import { localizarFichaNaWeb } from '../../services/buscaWebFicha.js'

let falhas = 0
const ok = (c, m) => { console.log(`${c ? '✓' : '✗ FALHOU'} ${m}`); if (!c) falhas++ }
const recusa = async (p, codigo) => { try { await p; return false } catch (e) { return e.codigo === codigo } }

// ─── 1. Produto ──────────────────────────────────────────────────────────────
const P = (sku, descricaoProduto, tipo, categoria = '', imagemMarca = '') => produtoDaVitrine({ sku, descricaoProduto, imagemMarca: `https://x/${imagemMarca}` }, { tipo, familia: 1, categoria })
const sg6 = P('INVSG-MO-220V-6KW', 'INVERSOR DE CORRENTE MONOFASICO 2MPPT 220V 6KW SUNGROW', 'inversor', 'Monofásico/220V', 'sungrow.png')
ok(sg6.potencia === 6 && sg6.mppts === 2 && sg6.marca === 'SUNGROW' && !sg6.rede_127, 'inversor: potência, MPPTs e marca')
const ja = P('MFJA', 'MODULO BIFACIAL 132 CEL. N TYPE 720W CABO 1.4M JA SOLAR', 'modulo', '', 'jasolar.png')
ok(ja.potencia === 720 && ja.marca === 'JA SOLAR' && ja.mppts === null, 'placa: Wp, sem confundir com células ou cabo')
const bat = P('BATDE', 'BATERIA DE LITIO SE-F5 5,12KWH 51,2V BT DEYE', 'bateria', '', 'deye.png')
ok(bat.potencia === 5.12 && bat.marca === 'DEYE' && P('B2', 'BATERIA DE LITIO DL5.0C 5.12KHW 51.2V - BT - DYNESS', 'bateria').potencia === 5.12, 'bateria: kWh, mesmo escrito "KHW"')
ok(P('MINVEN', 'MICROINVERSOR DE CORRENTE MONO/BIF 220V 475W ENPHASE', 'inversor').potencia === 0.475, 'micro em W')
ok(P('X', 'BALANCEADOR DE CARGA', 'inversor') === null && P('', 'INVERSOR 5KW', 'inversor') === null && produtoDaVitrine(null, { tipo: 'modulo' }) === null, 'acessório, sem código ou vazio: fora')
const deyeLV = P('INVDE-TR-220V-40KW', 'INVERSOR DE CORRENTE TRIFASICO 4MPPT 220V 40KW DEYE', 'inversor', 'Trifásico/220V')
const deye = P('INVDE-TR-380V-40KW', 'INVERSOR DE CORRENTE TRIFASICO 3MPPT 380V 40KW DEYE', 'inversor', 'Trifásico/380V')
ok(deyeLV.rede_127 && !deye.rede_127 && [deyeLV, bat, deye, ja].sort(ordemDeLeitura).map((p) => p.sku).join() === 'MFJA,INVDE-TR-380V-40KW,BATDE,INVDE-TR-220V-40KW', 'rede 127/220 V por último')
ok(P('G', 'INVERSOR 2MPPT 220V 5KW GROWATT', 'inversor', '', 'growatt%20sem%20fundo.png').figura === 'growatt' && P('G', 'INVERSOR 2MPPT 220V 5KW GROWATT', 'inversor', '', '100%.png') !== null, 'nome de figura com espaço ou % solto não derruba')
const det = (...arquivos) => ({ embalagemProduto: { arquivos } })
ok(datasheetDoDetalhe(det({ titulo: 'INMETRO_X', url: 'INMETRO_X.pdf' }, { titulo: 'Datasheet_X', url: 'Datasheet_X 1.pdf' })) === 'https://belenus.com.br/api/arquivo/download/Datasheet_X%201.pdf', 'pega a ficha, não o INMETRO')
ok(datasheetDoDetalhe(det({ titulo: 'DATASHEET', url: 'https://outro.com/a.pdf' })) === null && datasheetDoDetalhe(det({ titulo: 'DATASHEET', url: '../../x.pdf' }))?.startsWith('https://belenus.com.br/api/arquivo/download/..%2F') && datasheetDoDetalhe({}) === null && datasheetDoDetalhe(null) === null, 'link de outro site não entra; sem arquivo = null')

// ─── 2. Equipamento × produto × variante ─────────────────────────────────────
const L = [sg6, ja, bat, deyeLV, deye]
const serve = (fabricante, modelo, tipo, potencia) => produtosDoEquipamento(L, { fabricante, modelo, tipo, potencia }).map((p) => p.sku).join()
ok(serve('Sungrow', 'SG6.0RS-L', 'inversor', 6) === sg6.sku && serve('JA Solar', 'JAM66D46-720/LB', 'modulo', 720) === 'MFJA' && serve('Deye', 'SE-F5', 'bateria', 5.12) === 'BATDE', 'mesma marca e potência')
ok(serve('Solis', 'X-6K', 'inversor', 6) === '' && serve('Sungrow', 'SG5.0RS-L', 'inversor', 5) === '' && serve(null, 'SG6.0RS-L', 'inversor', 6) === '' && serve('Sungrow', 'SG6.0RS-L', 'inversor', null) === '', 'outra marca, outra potência ou sem dado: nada')
ok(serve('Deye', 'SUN-40K-G04', 'inversor', 40) === deye.sku && serve('Deye', 'SUN-40K-G03-LV', 'inversor', 40) === deyeLV.sku, 'LV e sem LV não se misturam')
const hib = P('INVSG-H', 'INVERSOR DE CORRENTE HIBRIDO EU MONOFASICO 2 MPPT 220V 6KW SUNGROW', 'inversor')
const top = (topologia) => produtosDoEquipamento([sg6, hib], { fabricante: 'Sungrow', modelo: 'SG6.0RS-L', tipo: 'inversor', potencia: 6, topologia }).map((p) => p.sku).join()
ok(top('STRING') === sg6.sku && top('HYBRID') === 'INVSG-H' && top('hibrido') === 'INVSG-H' && top('MICRO').includes(',') && top(null).includes(','), 'híbrido e comum não se misturam')
const it = (modelo, potencia_kw, n_mppts) => ({ modelo, fabricante: 'Sungrow', especificacoes: { potencia_kw, n_mppts, corrente_ac_saida: 27 } })
ok(itensDoProduto([it('SG4', 4, 2), it('SG5', 5, 2), it('SG6', 6, 2)], sg6).map((i) => i.modelo).join() === 'SG6', 'só a potência vendida, não a família toda')
ok(itensDoProduto([it('A6', 6, 1), it('B6', 6, 2)], sg6).map((i) => i.modelo).join() === 'B6' && !itensDoProduto([it('SG8', 8, 2)], sg6).length && !itensDoProduto(null, sg6).length, 'MPPT desempata; potência diferente não se adivinha')
ok(avisosDoSite(it('SG6', 6, 1), sg6).length === 1 && !avisosDoSite(it('SG6', 6, 2), sg6).length && !avisosDoSite(it('SG6', 6, null), sg6).length, 'site e ficha com MPPTs diferentes: aviso')

// ─── 3. Site ─────────────────────────────────────────────────────────────────
const SITE = {
  ItensMenu: { data: [{ departamentoNome: 'Energia Solar', subs: [{ familiaId: 10, departamentoNome: 'Painel Fotovoltaico' }, { familiaId: null, departamentoId: 5, departamentoNome: 'Inversor Fotovoltaico', tipoLayout: 'layout4' }, { familiaId: 99, departamentoNome: 'Sistemas de Fixação' }] }, { departamentoNome: 'Pneus', subs: [{ familiaId: 1, departamentoNome: 'Painel' }] }] },
  'CatalogoDepartamento/submenu': { data: [{ nomeDepartamento: 'ON GRID', familiaId: 0, filhos: [{ nomeDepartamento: 'Monofásico/220V', familiaId: 11 }, { nomeDepartamento: 'MEDIDORES', familiaId: 12 }] }] },
  10: [{ sku: ja.sku, descricaoProduto: ja.descricao, imagemMarca: 'x/jasolar.png' }], 11: [{ sku: sg6.sku, descricaoProduto: sg6.descricao, imagemMarca: 'x/sungrow.png' }],
}
let pedidos = []; let recusar = 0
const fetchFn = async (url, op) => {
  const rota = url.split('/api/catalogo/')[1]; const corpo = op.body ? JSON.parse(op.body) : {}
  pedidos.push(rota)
  if (recusar-- > 0) return { ok: false, status: 429 }
  const json = rota === 'catalogo/vitrine' ? { produtos: [{ opcoes: SITE[corpo.familia] }] } : rota === 'NormasTecnicas/NormasProduto' ? det({ titulo: 'DATASHEET', url: `${corpo.sku}.pdf` }) : SITE[rota]
  return { ok: true, status: 200, json: async () => json }
}
const esperas = []; const op = { fetchFn, dormir: async (ms) => { esperas.push(ms) }, agora: Date.now() }
recusar = 1
const lista = await listaBelenus(op)
ok(lista.map((p) => p.sku).join() === 'MFJA,INVSG-MO-220V-6KW' && pedidos.filter((r) => r === 'catalogo/vitrine').length === 2, 'lê só as categorias de equipamento')
ok(esperas.every((ms) => ms >= 1000) && esperas.some((ms) => ms > 5000), 'um pedido por vez, com pausa; no 429 espera mais')
pedidos = []
await listaBelenus({ ...op, agora: op.agora + 3600000 })
ok(!pedidos.length, 'lista vale um dia')
const fora = { ...op, fetchFn: async () => { throw new Error('fora') }, agora: op.agora + 25 * 3600000 }
ok((await listaBelenus(fora)).length === 2, 'caiu: usa a última boa')
const urls = await viaBelenus({ fabricante: 'Sungrow', modelo: 'SG6.0RS-L', tipo: 'inversor', potencia: 6 }, op)
ok(urls?.join() === 'https://belenus.com.br/api/arquivo/download/INVSG-MO-220V-6KW.pdf' && await viaBelenus({ fabricante: 'Fronius', modelo: 'Primo', tipo: 'inversor', potencia: 6 }, op) === null, 'buscador: link da ficha; sem produto = pulado')
let outro = 0
const b = await localizarFichaNaWeb({ fabricante: 'Sungrow', modelo: 'SG6.0RS-L', tipo: 'inversor', potencia: 6 }, { buscadores: [['belenergy', (x) => viaBelenus(x, op)], ['gemini', async () => { outro++; return [] }]] })
ok(b.candidatos.length === 1 && outro === 0, 'achou na BelEnergy: não gasta a busca do Gemini')
limparListaBelenus()
ok(await viaBelenus({ fabricante: 'Sungrow', modelo: 'SG6.0RS-L', tipo: 'inversor', potencia: 6 }, fora) === null, 'nunca leu e está fora: segue para os outros')
limparListaBelenus()

// ─── Prova da ficha ──────────────────────────────────────────────────────────
ok(['Isc 27.3 A', 'Isc 27,30A', '(27.3)'].every((t) => numeroNoTexto(27.3, t)) && ['1100 V', '1.100 V', '1,100V', '1 100 V'].every((t) => numeroNoTexto(1100, t)), 'número escrito de vários jeitos')
ok(!numeroNoTexto(27.3, '127.3 A') && !numeroNoTexto(27.3, '27.35') && !numeroNoTexto(16, '160 A, 16.5 A, 3.16') && !numeroNoTexto(100, '1,100 V') && !numeroNoTexto(0, '0') && !numeroNoTexto(null, 'x'), 'pedaço de outro número não vale')
const ENCHE = 'Ficha tecnica do inversor monofasico para sistemas fotovoltaicos conectados a rede. '.repeat(6)
const TXT = `${ENCHE} SG4.0RS-L SG5.0RS-L SG6.0RS-L | Tensao max. 600 V | MPPT 40 - 560 V | Corrente por MPPT 16 A | Curto 20 A | Saida 27.3 A`
const ESP6 = { potencia_kw: 6, n_mppts: 2, corrente_ac_saida: 27.3, tensao_ac: '220', fases: 1, tensao_max_entrada: 600, tensao_mppt_min: 40, tensao_mppt_max: 560, corrente_max_por_mppt: 16, corrente_isc_max: 20, entradas_por_mppt: [1, 1] }
const IT = { modelo: 'SG6.0RS-L', fabricante: 'Sungrow', especificacoes: ESP6 }
const duv = (item = {}, prod = {}, ctx = {}) => duvidasDaFicha({ ...IT, ...item }, { ...sg6, ...prod }, { texto: TXT, ...ctx })
ok(duv().length === 0, `tudo escrito e confirmado: sem dúvida (${duv().join('; ')})`)
ok(/imagem/.test(duv({}, {}, { texto: '' })) && /não está escrito/.test(duv({ modelo: 'SG6.0RT-X' })) && /21,5/.test(duv({ especificacoes: { ...ESP6, corrente_isc_max: 21.5 } })), 'ficha imagem, modelo ou número que não está no PDF: fila')
ok(/MPPT/.test(duv({}, { mppts: 3 })) && /MPPT/.test(duv({}, { mppts: null })) && /marca/.test(duv({ fabricante: 'Solis' })) && /127/.test(duv({}, { rede_127: true })) && /aviso/.test(duv({}, {}, { alertas: ['x'] })), 'site não confirma, outra marca, outra rede ou aviso: fila')
ok(/um modelo só/.test(duv({ modelo: 'SG4.0/5.0/6.0RS-L' })) && /um modelo só/.test(duv({ modelo: 'S5-GR3P(5-20)K' })) && /um modelo só/.test(duv({ modelo: 'SUN-10/12K-SG05LP1' })) && !/um modelo só/.test(duv({ modelo: 'JAM66D46-720/LB' })) && /obrigatório/.test(duv({ especificacoes: { ...ESP6, tensao_max_entrada: null } })) && duvidasDaFicha(null, sg6).length > 0, 'nome de família ou dado faltando: fila')
ok(['corrente_isc_max', 'corrente_max_por_mppt', 'corrente_ac_saida', 'potencia_kw'].every((k) => /obrigatório/.test(duv({ especificacoes: { ...ESP6, [k]: null } }))), 'limite de segurança não lido: fila')
const MIC = { tipo: 'inversor', marca: 'HOYMILES', figura: 'hoymiles', potencia: 2.25, mppts: 4, topologia: 'MICRO' }
const micro = (esp) => duvidasDaFicha({ modelo: 'HMS-2250DW-4T', fabricante: 'Hoymiles', especificacoes: { tipo_topologia: 'MICRO', entradas: 4, potencia_kw: 2.25, corrente_ac_saida: 10.23, tensao_max_entrada: 65, ...esp } }, MIC, { texto: `${ENCHE} HMS-2250DW-4T 10.23 A 65 V 16 A` }).join('; ')
ok(micro({ corrente_max_entrada: 16 }) === '' && /15/.test(micro({ corrente_max_entrada: 15 })) && /obrigatório/.test(micro({ tensao_max_entrada: null })), `micro: regra própria (${micro({ corrente_max_entrada: 16 })})`)
const placa = (esp) => duvidasDaFicha({ modelo: 'JAM66D46-720/LB', fabricante: 'JA Solar', especificacoes: { potencia_wp: 720, voc: 49.42, vmp: 41.38, isc: 18.42, imp: 17.4, coef_temp_voc: -0.25, ...esp } }, ja, { texto: `${ENCHE} JAM66D46 -720/LB 720 49.42 41.38 18.42 17.40` }).join('; ')
ok(placa({}) === '' && /contas/.test(placa({ vmp: 49.42 })) && /obrigatório/.test(placa({ coef_temp_voc: null })), `placa provada entra; coluna trocada não (${placa({})})`)
const grupos = (isc) => duv({ especificacoes: { ...ESP6, grupos_mppt: [{ mppts: 2, strings_por_mppt: 1, corrente_max_mppt: 16, isc_max_mppt: isc }] } })
ok(!grupos(20).length && /44/.test(grupos(44)), 'tabela de MPPTs também é conferida no PDF')
const soTabela = (g) => duv({ especificacoes: { ...ESP6, corrente_max_por_mppt: null, corrente_isc_max: null, grupos_mppt: [1, 2].map((_, i) => ({ mppts: 1, strings_por_mppt: 1, corrente_max_mppt: 16, isc_max_mppt: g[i] })) } }).join('; ')
ok(!/obrigatório|16|20/.test(soTabela([20, 20])) && /não achei.*13/.test(soTabela([20, 13])) && /obrigatório/.test(soTabela([20, null])), `tabela com correntes diferentes: cada uma é conferida (${soTabela([20, 20])})`)

// ─── 4. Levas ────────────────────────────────────────────────────────────────
const mongod = await MongoMemoryServer.create()
await mongoose.connect(mongod.getUri())
const { situacaoDistribuidor, iniciarLeituraDistribuidor, AMOSTRA, LEVA } = await import('../../services/fichasDistribuidor.js')
const { FichaDistribuidor, LeituraDistribuidor } = await import('../../models/FichaDistribuidor.js')
const { SafiraProposta } = await import('../../models/Safira.js')
const { Equipamento } = await import('../../models/Equipamento.js')
const { registrarUsoGemini } = await import('../../ai/filaGemini.js')
const kws = Array.from({ length: 30 }, (_, i) => i + 1)
const prods = kws.map((k) => P(`INV-${k}`, `INVERSOR DE CORRENTE MONOFASICO 2MPPT 220V ${k}KW SUNGROW`, 'inversor', 'Monofásico/220V', 'sungrow.png'))
const ESP = (k) => ({ potencia_kw: k, n_mppts: 2, corrente_ac_saida: Math.round((k * 1000) / 220 * 10) / 10, tensao_ac: '220', fases: 1, tensao_max_entrada: 600, tensao_mppt_min: 40, tensao_mppt_max: 560, corrente_max_por_mppt: 16, corrente_isc_max: 20 })
await Equipamento.create({ tipo: 'inversor', fabricante: 'Sungrow', modelo: 'SG2.0RS-S', especificacoes: { ...ESP(2), grupos_mppt: [{ mppts: 2, strings_por_mppt: 1, corrente_max_mppt: 16, isc_max_mppt: 20 }], tensao_partida: 50, frequencia_hz: 60 } })
let leituras = 0
const deps = {
  lista: async () => prods, esperar: true, ficha: async (p) => (p.potencia === 3 ? null : `https://belenus.com.br/api/arquivo/download/${p.sku}.pdf`),
  baixar: async (u) => { if (/INV-4\.pdf/.test(u)) throw new Error('O link respondeu 404.'); return Buffer.from(`%PDF ${u}`) },
  texto: async (buf) => (/INV-2\.pdf/.test(buf) ? 'Inversor SG2.0RS-S ficha' : ''),
  extrair: async (_b, p) => { leituras++; registrarUsoGemini?.({ promptTokenCount: 10000, candidatesTokenCount: 2000 }); return { r: { provider: 'gemini', itens: [p.potencia, p.potencia + 100].map((k) => ({ modelo: `SG${k}.0RS-L`, fabricante: 'Sungrow', especificacoes: ESP(k) })) }, texto: '' } },
}
let s = await situacaoDistribuidor({ deps })
ok(s.faltam === 30 && s.leva === AMOSTRA && !s.testada && s.custo_todas === null, 'antes do teste: leva pequena e custo desconhecido')
await iniciarLeituraDistribuidor({ por: 'x', deps })
s = await situacaoDistribuidor({ deps })
ok(s.ultima.status === 'concluida' && s.ultima.feitas === AMOSTRA && s.resumo.sem_ficha === 1 && s.resumo.erro === 1, `teste: ${AMOSTRA} fichas; sem ficha e link quebrado não param (${JSON.stringify(s.resumo)})`)
ok(s.resumo.ja_tenho === 1 && leituras === 2, 'modelo completo no catálogo e escrito no PDF: não paga leitura')
const props = await SafiraProposta.find().lean()
ok(props.length === 2 && props.every((p) => p.novo && p.status === 'pendente' && p.fonte.origem === 'distribuidor' && /^https:\/\/belenus/.test(p.fonte.url)) && !props.some((p) => /^SG10\d/.test(p.modelo)), 'vira proposta com o link; só o modelo vendido')
ok(s.testada && s.leva === LEVA && s.custo_por_ficha > 0 && Math.abs(s.custo_todas - s.custo_por_ficha * s.faltam) < 1e-9 && s.todas === s.faltam, `custo medido: R$ ${s.custo_por_ficha?.toFixed(3)} por ficha`)
ok(s.nao_entraram.length === 2 && s.nao_entraram.every((f) => f.motivo), 'diz o que não entrou e por quê')
await FichaDistribuidor.deleteOne({ sku: 'INV-1' })
await iniciarLeituraDistribuidor({ deps: { ...deps, lista: async () => prods.slice(0, 1) } })
ok(await SafiraProposta.countDocuments() === 2, 'mesma ficha outra vez: não repete na fila')
ok(await recusa(iniciarLeituraDistribuidor({ deps: { ...deps, lista: async () => prods.slice(0, 5) } }), 'NADA_A_LER'), 'nada novo: avisa (link quebrado só volta no dia seguinte)')
ok(await recusa(iniciarLeituraDistribuidor({ deps: { ...deps, lista: async () => [] } }), 'LEITURA_INDISPONIVEL'), 'site fora do ar: avisa')
const antes = await FichaDistribuidor.countDocuments()
await iniciarLeituraDistribuidor({ deps: { ...deps, extrair: async () => ({ r: { provider: 'internal', itens: [{ modelo: 'X', especificacoes: {} }], estado: 'ok' } }) } })
s = await situacaoDistribuidor({ deps })
ok(s.ultima.status === 'falhou' && /não respondeu/.test(s.ultima.erro) && await FichaDistribuidor.countDocuments() === antes, 'IA fora do ar: para e não marca como lida')
await LeituraDistribuidor.create({ status: 'rodando' })
ok(await recusa(iniciarLeituraDistribuidor({ deps }), 'EM_ANDAMENTO'), 'uma leva por vez')
await LeituraDistribuidor.updateOne({ status: 'rodando' }, { $set: { atualizado_em: new Date(Date.now() - 20 * 60000) } })
ok(!(await situacaoDistribuidor({ deps })).rodando, 'servidor reiniciou: destrava')

// ─── 5. Cadastro sozinho ─────────────────────────────────────────────────────
await LeituraDistribuidor.deleteMany({ status: 'falhou' }); await FichaDistribuidor.deleteMany({}); await SafiraProposta.deleteMany({}); await Equipamento.deleteMany({})
const loja = [sg6, { ...sg6, sku: 'OUTRO', potencia: 5 }, { ...sg6, sku: 'LV', potencia: 4, rede_127: true }]
const depsA = { ...deps, lista: async () => loja, ficha: async (p) => `https://belenus.com.br/api/arquivo/download/${p.sku}.pdf`, texto: async () => TXT,
  extrair: async () => { leituras++; registrarUsoGemini({ promptTokenCount: 10000 }); return { r: { provider: 'gemini', itens: [[4, 18.2], [5, 22.7], [6, 27.3]].map(([k, a]) => ({ modelo: `SG${k}.0RS-L`, fabricante: 'Sungrow', especificacoes: { ...ESP6, potencia_kw: k, corrente_ac_saida: a } })) }, texto: TXT } } }
leituras = 0
s = await situacaoDistribuidor({ deps: depsA })
ok(s.todas === 2 && s.faltam === 3, '"ler todas" deixa a rede 127/220 V para o fim')
await iniciarLeituraDistribuidor({ todas: true, deps: depsA })
s = await situacaoDistribuidor({ deps: depsA })
const eqs = await Equipamento.find().lean()
ok(eqs.length === 1 && eqs[0].modelo === 'SG6.0RS-L' && eqs[0].especificacoes.corrente_ac_saida === 27.3 && /belenus/.test(eqs[0].datasheet_url), 'ficha provada: entra no catálogo com o link')
ok(eqs[0].fonte_dados.corrente_ac_saida.aprovado_por === 'Safira (automático)', 'fica marcado que entrou sozinho')
const fila = await SafiraProposta.find({ status: 'pendente' }).lean()
ok(fila.length === 1 && fila[0].modelo === 'SG5.0RS-L' && fila[0].alertas.some((a) => /Não cadastrei sozinha.*22,7/.test(a)), 'número que não está no PDF: fila, com o motivo')
ok(leituras === 1 && s.resumo.cadastrados === 1 && s.ultima.cadastrados === 1 && s.ultima.propostas === 1, 'PDFs com o mesmo texto: uma leitura só')
await iniciarLeituraDistribuidor({ todas: true, deps: depsA })
ok((await FichaDistribuidor.findOne({ sku: 'LV' }).lean())?.estado && await Equipamento.countDocuments() === 1, 'rede 127/220 V: lida por último e nunca entra sozinha')
await mongoose.disconnect(); await mongod.stop()

console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo')
process.exit(falhas ? 1 : 0)
