/**
 * safiraFaltantes.check.js — auditoria da Safira (2027-01-01)
 *
 *   1. PDFs do 1º buscador de outro modelo → os outros buscadores ainda procuram;
 *   2. espera crescente, nunca pesquisado primeiro, vaga garantida aos projetos;
 *   3. uma ficha ilegível não para a rodada; duas seguidas param;
 *   4. lista de faltantes: diz o motivo, pesquisa um item na hora (até rejeitado);
 *   5. ficha anexada (PDF ou link) fica ligada ao projeto; aprovar religa;
 *   6. rodada cortada por deploy é retomada uma vez só.
 *
 *   node backend/src/dominio/__checks__/safiraFaltantes.check.js
 */
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { buscarFicha, ErroFicha } from '../../services/fichaFabricanteService.js'
import { localizarFichaNaWeb, pdfsDaPagina } from '../../services/buscaWebFicha.js'
import { esperaDaUltima, geminiProcurou } from '../safira/safira.js'
import { escolherModulosNovos } from '../safira/modulosDosProjetos.js'
import { inversorSemCodigo, situacaoDoOrfao } from '../safira/orfaos.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const H = 3600000

// ── 1. escalada de buscadores ────────────────────────────────────────────────
const pdf = (t) => Buffer.from(`%PDF-1.4 ${t}`)
const baixarDoc = async (url) => ({ pdf: pdf(url), url })
const extrairWeb = async (b) => ({ itens: [{ modelo: String(b).includes('certo') ? 'ODA575-36V-MH' : 'XPTO-999', especificacoes: { potencia_wp: 575 } }] })
const buscadores = (gemini) => [['brave', async () => ['https://a.com/errado.pdf']], ['gemini', gemini]]
let chamadasGemini = 0
const comGemini = (alvo, o) => localizarFichaNaWeb(alvo, { ...o, buscadores: buscadores(async () => { chamadasGemini++; return ['https://osda.com/certo.pdf'] }) })
const eq = { tipo: 'modulo', fabricante: 'Osda', modelo: 'ODA575-36V-MH', especificacoes: { potencia_wp: 575 } }
const r1 = await buscarFicha({ equipamento: eq, soWeb: true, extrair: extrairWeb, localizar: comGemini, baixarDoc })
ok(r1.modelo_ficha === 'ODA575-36V-MH' && chamadasGemini === 1 && r1.buscadores.join() === 'brave,gemini', `PDF errado do Brave: Gemini procura e acha (${r1.buscadores})`)
let msg = ''
try { await buscarFicha({ equipamento: eq, soWeb: true, extrair: extrairWeb, baixarDoc, localizar: (a, o) => localizarFichaNaWeb(a, { ...o, buscadores: buscadores(async () => []) }) }) } catch (e) { msg = e.message }
ok(/brave \+ gemini/.test(msg), `ninguém achou: a mensagem diz que o Gemini também procurou (${msg.slice(0, 60)}…)`)
let lidas = 0
try { await buscarFicha({ equipamento: eq, soWeb: true, baixarDoc, localizar: comGemini, extrair: async () => { lidas++; return { itens: [], estado: 'limite_gemini' } } }) } catch (e) { msg = e.codigo }
ok(msg === 'LEITURA_INDISPONIVEL' && lidas === 1, 'leitura sem cota: não gasta outra busca')
const so530 = async (b) => ({ itens: [{ modelo: String(b).includes('certo') ? 'HY-M10/144H 575W' : 'HY-M10/144H 530W', especificacoes: { potencia_wp: String(b).includes('certo') ? 575 : 530 } }] })
const r2 = await buscarFicha({ equipamento: { ...eq, modelo: 'HY-M10/144H 575W' }, soWeb: true, extrair: so530, localizar: comGemini, baixarDoc })
ok(r2.especificacoes?.potencia_wp === 575, 'ficha da família sem a potência: continua procurando')

const hn = { tipo: 'modulo', fabricante: 'Hanersun', modelo: 'HN18-72H 585W', especificacoes: { potencia_wp: 585 } }
const lerHn = (fabricante) => async () => ({ itens: [575, 585].map((w) => ({ modelo: `HN18N-72HT${w}W`, fabricante, especificacoes: { potencia_wp: w } })) })
const r3 = await buscarFicha({ equipamento: hn, soWeb: true, extrair: lerHn('Hanersun Technology'), localizar: comGemini, baixarDoc })
ok(r3.especificacoes === null && r3.variantes.join() === 'HN18N-72HT585W', 'só achou nome parecido: devolve para perguntar, sem adotar')
msg = ''
try { await buscarFicha({ equipamento: hn, soWeb: true, extrair: lerHn('Outra Marca'), localizar: comGemini, baixarDoc }) } catch (e) { msg = e.codigo }
ok(msg === 'SEM_FICHA', 'nome parecido de outra marca continua sem ficha')
ok(pdfsDaPagina('<a href="/z/pp/166-EN-144-V2.pdf">', 'https://www.enfsolar.com/pv/x', 'TPS 550M').length === 1, 'página de um produto só: pega o PDF mesmo sem nome de ficha')
ok(pdfsDaPagina('<a href="/a.pdf"><a href="/b.pdf"><a href="/c.pdf">', 'https://x.com', 'TPS 550M').length === 0, 'página com vários PDFs sem nome: não chuta')

// ── 2. espera e ordem ────────────────────────────────────────────────────────
const sf = (n) => ({ status: 'sem_ficha', mensagem: 'x (brave)', tentativas: n })
ok([1, 2, 3].map((n) => esperaDaUltima(sf(n), { geminiDisponivel: true }) / H).join() === '6,12,24', 'sem ficha: 6, 12, 24 h…')
ok(esperaDaUltima(sf(99), { geminiDisponivel: true }) === 720 * H && esperaDaUltima({ status: 'erro', tentativas: 9 }) === 24 * H, 'tetos: 30 dias e 24 h')
ok(geminiProcurou({ mensagem: 'A ficha achada é de 530 W', buscadores: ['brave', 'gemini'], criada_em: '2027-01-02T00:00:00Z' }), 'lista de buscadores vale quando a mensagem não cita')
const antigo = new Date(Date.now() - 20 * 86400000); const recente = new Date(Date.now() - 86400000)
ok(escolherModulosNovos([{ chave: 'A' }, { chave: 'B' }, { chave: 'C' }], new Map([['A', { ...sf(1), criada_em: recente }], ['B', { ...sf(1), criada_em: antigo }]]), { geminiDisponivel: true }).map((x) => x.chave).join() === 'C,B,A', 'nunca pesquisado primeiro, depois o mais antigo')
ok(inversorSemCodigo('SOLIS', 'SOLIS 50K') && inversorSemCodigo('SOLIS', '50K') && !inversorSemCodigo('DEYE', 'SUN-35K-G02') && !inversorSemCodigo(null, null), 'nome só com potência')
ok(situacaoDoOrfao('modulo', { marca: 'X', modelo: 'ABC550-72M', potencia_w: 550 }, null, [{ modelo: 'ABC550-72M', ativo: false }]).codigo === 'outro_no_catalogo', 'cadastro desativado é dito')

// ── banco ────────────────────────────────────────────────────────────────────
const srv = await MongoMemoryServer.create()
await mongoose.connect(srv.getUri())
try {
  const { SafiraExecucao, SafiraProposta } = await import('../../models/Safira.js')
  const { Equipamento } = await import('../../models/Equipamento.js')
  const { ProjetoFV } = await import('../../models/ProjetoFV.js')
  const svc = await import('../../services/safiraService.js')
  const { orfaosComSituacao, fichaParaFaltante } = await import('../../services/safiraFaltantes.js')
  const { retomarRodada } = await import('../../services/safiraAgenda.js')
  const lerCota = async () => ({ podeBuscar: true, folgaParaBaixaPrioridade: true })
  const esperar = async (id) => { for (let i = 0; i < 200; i++) { const e = await SafiraExecucao.findById(id).lean(); if (e.status !== 'rodando') return e; await new Promise((f) => setTimeout(f, 30)) } return null }
  const ids = {}
  const projeto = async (nome, campo, item) => { ids[nome] = new mongoose.Types.ObjectId(); const x = { equipamento_id: ids[nome], quantidade: 1, ...item }
    await ProjetoFV.collection.insertOne({ nome, equipamentos: campo === 'paineis' ? { paineis: [x] } : { inversor: x } }) }
  const refDe = async (nome) => { const p = await ProjetoFV.collection.findOne({ nome }); return String((p.equipamentos.inversor ?? p.equipamentos.paineis[0]).equipamento_id) }
  const placa = { potencia_wp: 575, voc: 51.6, vmp: 42.7, isc: 14.2, imp: 13.47, coef_temp_voc: -0.25, noct: 45, fusivel_serie_max: 30, dimensoes: '2278x1134x30' }
  const inversor = (kw) => ({ potencia_kw: kw, corrente_ac_saida: kw * 1.52, fases: 3, tensao_ac: '380', n_mppts: 2, grupos_mppt: [{ mppts: 2, strings_por_mppt: 2, corrente_max_mppt: 30, isc_max_mppt: 40 }] })

  // Vaga garantida: 20 cadastros que travam cálculo não tiram os módulos dos projetos da rodada.
  for (let i = 0; i < 20; i++) await Equipamento.create({ tipo: 'inversor', fabricante: 'Kehua', modelo: `SPI${6000 + i}`, preco_sugerido: 0, especificacoes: { potencia_kw: 6 } })
  await projeto('M1', 'paineis', { marca: 'OSDA', modelo: 'ODA575-36V-MH', potencia_w: 575 })
  await projeto('M2', 'paineis', { marca: 'HELIUS', modelo: 'HMF144T10-570HL', potencia_w: 570 })
  let tentadas = 0
  const ilegivel = async () => { tentadas++; throw new ErroFicha('LEITURA_INDISPONIVEL', 'sem leitura') }
  const r = await svc.iniciarRodada({ gatilho: 'manual', deps: { lerCota, intervaloMs: 0, extrair: async () => ({}), buscarFicha: ilegivel } })
  const rot = r.alvos.map((a) => a.rotulo)
  ok(rot.length === 15 && rot.some((x) => /ODA575/.test(x)) && rot.some((x) => /HMF144/.test(x)) && /SPI/.test(rot[0]), 'rodada de 15: os módulos dos projetos entram')
  await esperar(r.rodada._id)
  ok(tentadas === 2, `leitura fora do ar: para só na 2ª seguida (${tentadas})`)
  await Equipamento.deleteMany({}); await SafiraProposta.deleteMany({})

  // Arquivo do SolarMarket: continua pesquisado, depois dos projetos atuais, e o projeto não muda.
  {
    const item = { equipamento_id: new mongoose.Types.ObjectId(), marca: 'AAA', modelo: 'AAA-500-XYZ', potencia_w: 500, quantidade: 1 }
    for (const nome of ['ARQ1', 'ARQ2', 'ARQ3']) await ProjetoFV.collection.insertOne({ nome, origem: { tipo: 'import_solarmarket' }, equipamentos: { paineis: [item] } })
    const foto = async () => JSON.stringify(await ProjetoFV.collection.find({ nome: /^ARQ/ }).toArray()); const antes = await foto()
    const nada = { lerCota, intervaloMs: 0, extrair: async () => ({}), buscarFicha: async () => { throw new ErroFicha('SEM_FICHA', 'não achei') } }
    for (const [faltantes, nome] of [[undefined, 'rodada normal'], [{ tipo: 'modulo' }, 'pesquisar os que faltam']]) {
      const x = await svc.iniciarRodada({ gatilho: 'manual', ...(faltantes ? { faltantes } : {}), deps: nada }); await esperar(x.rodada._id)
      ok(x.alvos.length === 3 && /AAA-500/.test(x.alvos[2].rotulo), `${nome}: o do arquivo entra, por último, mesmo sendo o mais usado`)
      await SafiraProposta.deleteMany({})
    }
    ok(await foto() === antes, 'pesquisar não altera o projeto')
    await ProjetoFV.collection.deleteMany({ nome: /^ARQ/ })
  }

  // Motivos e busca na hora
  const buscadas = []
  const semNada = async ({ equipamento }) => { buscadas.push(equipamento.modelo); throw new ErroFicha('SEM_FICHA', 'A busca na web (brave + gemini) não achou a ficha.') }
  const deps = { lerCota, intervaloMs: 0, extrair: async () => ({}), buscarFicha: semNada, perguntarMppts: async () => null }
  const sit = async (tipo = 'modulo') => Object.fromEntries((await orfaosComSituacao({ tipo })).map((o) => [o.modelo, o.situacao.codigo]))
  ok((await sit())['ODA575-36V-MH'] === 'nunca', 'nunca pesquisado: dito na lista')
  const p1 = await svc.iniciarRodada({ gatilho: 'manual', faltantes: { tipo: 'modulo' }, deps })
  await esperar(p1.rodada._id)
  ok(p1.alvos.length === 2 && buscadas.length === 2 && (await sit())['ODA575-36V-MH'] === 'sem_ficha', 'pesquisar os que faltam: todos, e o motivo muda')
  await SafiraProposta.updateMany({ modelo: 'HMF144T10-570HL' }, { $set: { status: 'rejeitada' } })
  const p2 = await svc.iniciarRodada({ gatilho: 'manual', faltantes: { tipo: 'modulo' }, deps }); await esperar(p2.rodada._id)
  ok(p2.alvos.length === 1 && /rejeitada/.test(p2.ignorados[0].motivo), 'rejeitado não volta no "todos"; explica')
  const p3 = await svc.iniciarRodada({ gatilho: 'manual', faltantes: { tipo: 'modulo', ids: [String(ids.M2)] }, deps }); await esperar(p3.rodada._id)
  ok(p3.alvos.length === 1 && /HMF144/.test(p3.alvos[0].rotulo), 'rejeitado volta quando pedido')

  // Ficha anexada ao módulo: proposta ligada, aprovar cadastra e religa
  const lerPlaca = async () => ({ itens: [{ modelo: 'ODA575-36V-MH', fabricante: 'Osda', especificacoes: placa }] })
  const a = await fichaParaFaltante({ tipo: 'modulo', id: String(ids.M1), buffer: pdf('osda'), arquivo: 'osda.pdf', deps: { extrair: lerPlaca } })
  ok(a.proposta.status === 'pendente' && a.proposta.fonte.orfaos[0] === String(ids.M1) && a.proposta.fonte.arquivo === 'osda.pdf', 'módulo: ficha anexada vira proposta ligada ao projeto')
  ok((await sit())['ODA575-36V-MH'] === 'na_fila' && await Equipamento.countDocuments() === 0, 'sai de "sem ficha"; nada cadastrado sem aprovação')
  const ap = await svc.aprovarProposta(a.proposta._id, a.proposta.campos.map((c) => c.key), 'teste')
  ok(ap.religados === 1 && await refDe('M1') === ap.equipamento_id, 'aprovar religa o projeto do módulo')

  // Inversor só com a potência no nome: nasce com o código da ficha; 150K não serve a 50K
  await projeto('S', 'inversor', { marca: 'SOLIS', modelo: '50K', potencia_w: 50000 })
  ok((await sit('inversor'))['50K'] === 'sem_codigo', '"50K": diz que o projeto não traz o código')
  const ler = (...ms) => ({ perguntarMppts: async () => null, extrair: async () => ({ itens: ms.map(([m, kw]) => ({ modelo: m, fabricante: 'Solis', especificacoes: inversor(kw) })) }) })
  const s150 = await fichaParaFaltante({ tipo: 'inversor', id: String(ids.S), buffer: pdf('s150'), deps: ler(['S5-GC150K', 150]) })
  ok(s150.proposta.status === 'escolher_modelo' && /150 kW e o projeto usa 50 kW/.test(s150.proposta.mensagem), 'S5-GC150K não passa por "50K"')
  const s50 = await fichaParaFaltante({ tipo: 'inversor', id: String(ids.S), buffer: pdf('s50'), deps: ler(['S5-GC40K', 40], ['S5-GC50K', 50]) })
  ok(s50.proposta.status === 'pendente' && s50.proposta.modelo === 'S5-GC50K' && s50.proposta.alertas.some((x) => /chama de "50K"/.test(x)), `cadastro nasce com o código da ficha (${s50.proposta.modelo})`)
  const ap50 = await svc.aprovarProposta(s50.proposta._id, s50.proposta.campos.map((c) => c.key), 'teste')
  ok(ap50.religados === 1 && await refDe('S') === ap50.equipamento_id, 'aprovar religa o inversor')

  // Ficha em "Cadastrar por ficha" (sem dizer o projeto): liga pelo código igual
  await projeto('D', 'inversor', { marca: 'DEYE', modelo: 'SUN-6.6K-G05P1-EU-AM2', potencia_w: 6600 })
  await projeto('D2', 'inversor', { marca: 'DEYE', modelo: 'SUN 6.6K G05P1 EU AM2', potencia_w: 6600 })
  const geral = await svc.propostasPorFicha({ buffer: pdf('deye'), arquivo: 'deye.pdf', tipo: 'inversor', deps: { extrair: async () => ({ r: { itens: [
    { modelo: 'SUN-6K-G05P1-EU-AM2', fabricante: 'Deye', especificacoes: inversor(6) }, { modelo: 'SUN-6.6K-G05P1-EU-AM2', fabricante: 'Deye', especificacoes: inversor(6.6) }] }, texto: '' }) } })
  const [p6, p66] = geral.propostas
  ok(!p6.fonte.chave_projeto && p66.fonte.orfaos?.length === 2, 'ficha geral: só o modelo do projeto fica ligado')
  const ap66 = await svc.aprovarProposta(p66._id, p66.campos.map((c) => c.key), 'teste')
  ok(ap66.religados === 2 && (await Equipamento.findById(ap66.equipamento_id).lean()).ficha_fabricante?.especificacoes?.potencia_kw === 6.6, 'aprovar religa os dois e guarda a leitura da ficha')
  // Modelo já cadastrado: completar o cadastro também religa, e a tela sabe que é só religar
  await projeto('K', 'inversor', { marca: 'GOODWE', modelo: 'GW15K', potencia_w: 15000 })
  const [cad] = Object.values((await Equipamento.collection.insertMany([{ tipo: 'inversor', fabricante: 'GoodWe', modelo: 'GW15K-SDT-20', especificacoes: { potencia_kw: 15 }, ativo: true }])).insertedIds)
  const link = []
  const g = await fichaParaFaltante({ tipo: 'inversor', id: String(ids.K), url: 'https://goodwe.com/sdt.pdf', deps: { perguntarMppts: async () => null, buscarFicha: async (x) => { link.push(x.url)
    return { origem: 'url_informada', url: x.url, modelo_ficha: 'GW15K-SDT-20', fabricante_ficha: 'GoodWe', especificacoes: inversor(15), itens: [], variantes: [] } } } })
  ok(link[0] === 'https://goodwe.com/sdt.pdf' && g.ja_no_catalogo?._id === String(cad), 'link aceito; avisa que o modelo já está no catálogo')
  let e1 = null; let e2 = null; let e3 = null
  try { await fichaParaFaltante({ tipo: 'inversor', id: String(ids.K) }) } catch (e) { e1 = e.codigo }
  try { await fichaParaFaltante({ tipo: 'inversor', id: String(ids.S), buffer: pdf('x') }) } catch (e) { e2 = e.codigo }
  const n = await SafiraProposta.countDocuments()
  try { await fichaParaFaltante({ tipo: 'inversor', id: String(ids.K), buffer: Buffer.from('nao e pdf') }) } catch (e) { e3 = e.codigo }
  ok(e1 === 'SEM_ARQUIVO' && e2 === 'NAO_ENCONTRADA' && e3 === 'NAO_E_PDF' && await SafiraProposta.countDocuments() === n, `recusas claras, sem gravar (${e1}, ${e2}, ${e3})`)
  ok(await refDe('K') === String(ids.K), 'anexar ficha não mexe no projeto sem confirmação')

  // Retomada
  const inicios = []
  const iniciar = async (x) => { inicios.push(x.por); await SafiraExecucao.create({ gatilho: x.gatilho, disparada_por: x.por, status: 'falhou' }); return {} }
  await retomarRodada({ iniciar }); await retomarRodada({ iniciar })
  ok(inicios.length === 1, 'retoma uma vez; queda repetida não vira laço')

  // ── Nome parecido: da busca até o projeto religado ───────────────────────
  await projeto('HN', 'paineis', { marca: 'HANERSUN HN18-72H', modelo: 'HN18-72H 585W', potencia_w: 585 })
  const lerParecida = async () => ({ itens: [{ modelo: 'HN18N-72HT585W', fabricante: 'Hanersun', especificacoes: { ...placa, potencia_wp: 585, vmp: 43.4, imp: 13.48 } }] })
  const ph = await svc.iniciarRodada({ gatilho: 'manual', faltantes: { tipo: 'modulo', ids: [String(ids.HN)] },
    deps: { lerCota, intervaloMs: 0, extrair: lerParecida, buscarFicha: (x) => buscarFicha({ ...x, localizar: comGemini, baixarDoc }) } })
  await esperar(ph.rodada._id)
  const hnP = (await svc.listarPropostas()).find((x) => /^HN18/.test(x.modelo ?? ''))
  ok(hnP?.status === 'pendente' && hnP.veredito?.nivel === 'amarelo' && hnP.veredito.pergunta.modelo === 'HN18N-72HT585W', `nome parecido: pergunta o que está na etiqueta (${hnP?.status}, ${hnP?.veredito?.nivel})`)
  const antesHn = await Equipamento.countDocuments({ modelo: /^HN18/ })
  const apH = await svc.aprovarProposta(hnP._id, hnP.veredito.aprovar, 'teste', { identidade: { fabricante: 'Hanersun', modelo: hnP.veredito.pergunta.modelo } })
  const novoHn = await Equipamento.findById(apH.equipamento_id).lean()
  ok(antesHn === 0 && novoHn?.modelo === 'HN18N-72HT585W' && apH.religados === 1 && await refDe('HN') === String(apH.equipamento_id), 'confirmado: cadastra com o nome da etiqueta e religa o projeto')

  // ── 7. a lista leva o veredito e não leva a leitura bruta ─────────────────
  const idV = new mongoose.Types.ObjectId()
  await SafiraProposta.create({ _id: idV, tipo: 'modulo', fabricante: 'JA', modelo: 'JAM-550', novo: true, status: 'pendente',
    especificacoes_ficha: { potencia_wp: 550, voc: 49.9, vmp: 50.5, isc: 13.98, imp: 13.11, coef_temp_voc: -0.27 },
    ficha: { especificacoes: { voc: 49.9 }, versoes_consideradas: [] }, fonte: { origem: 'busca_web', modelo_ficha: 'JAM-550' },
    campos: [{ key: 'vmp', label: 'Vmp (V)', atual: null, proposto: 50.5, situacao: 'novo' }] })
  const naLista = (await svc.listarPropostas()).find((p) => String(p._id) === String(idV))
  ok(naLista?.veredito?.nivel === 'vermelho', 'lista: Vmp maior que Voc sai com veredito vermelho')
  ok(naLista && !('especificacoes_ficha' in naLista) && !('ficha' in naLista), 'lista: a leitura bruta não vai para a tela')
} finally { await mongoose.disconnect(); await srv.stop() }
console.log(falhas ? `\n${falhas} falha(s)` : '\nsafiraFaltantes: ok')
process.exit(falhas ? 1 : 0)
