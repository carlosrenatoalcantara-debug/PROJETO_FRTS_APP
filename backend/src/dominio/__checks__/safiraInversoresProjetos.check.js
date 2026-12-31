/**
 * safiraInversoresProjetos.check.js — 2026-12-31
 *
 *   1. espera: "sem ficha" de busca sem o Gemini volta em 6 h quando ele está
 *      disponível; com o Gemini na busca (ou sem chave agora), 30 dias;
 *   2. rodada: inversor de projeto sem cadastro e sem par no catálogo vira
 *      alvo; a ficha achada vira PROPOSTA de cadastro novo (nunca automático);
 *      nome só com potência ("50K") pede o código sem gastar busca;
 *      com sugestão de "Religar", não é pesquisado.
 *
 *   node backend/src/dominio/__checks__/safiraInversoresProjetos.check.js
 */
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { esperaDaUltima, geminiProcurou, REPESQUISA_DIAS, ESPERA_ERRO_HORAS } from '../safira/safira.js'
import { localizarFichaNaWeb, BuscadorIndisponivel } from '../../services/buscaWebFicha.js'
import { escolherModulosNovos } from '../safira/modulosDosProjetos.js'

let falhas = 0
const ok = (c, m) => { console.log(`${c ? '✓' : '✗'} ${m}`); if (!c) falhas++ }
const H6 = ESPERA_ERRO_HORAS * 3600000; const D30 = REPESQUISA_DIAS * 86400000

const semGemini = { status: 'sem_ficha', mensagem: 'A busca na web (brave) não achou a ficha deste modelo em PDF.' }
const comGemini = { status: 'sem_ficha', mensagem: 'A busca na web (brave + gemini) não achou a ficha deste modelo em PDF.', criada_em: new Date('2027-01-02T00:00:00Z') }
ok(esperaDaUltima(semGemini, { geminiDisponivel: true }) === H6, 'sem ficha sem Gemini, Gemini disponível agora → 6 h')
ok(esperaDaUltima(semGemini) === D30, 'sem chave do Gemini agora → 30 dias (não insiste à toa)')
ok(esperaDaUltima(comGemini, { geminiDisponivel: true }) === D30, 'Gemini já procurou → 30 dias')
ok(esperaDaUltima({ status: 'erro' }) === H6 && esperaDaUltima({ status: 'sem_novidade' }, { geminiDisponivel: true }) === D30, 'erro 6 h; sem novidade 30 dias')
// Gemini que falhou (cota/faturamento) não conta como busca feita
const loc = await localizarFichaNaWeb({ fabricante: 'X', modelo: 'Y-1' }, { buscadores: [['brave', async () => []], ['gemini', async () => { throw new BuscadorIndisponivel('cota') }]] })
ok(loc.buscadores.join(' + ') === 'brave + gemini (sem resposta)', `buscador que falhou fica marcado (${loc.buscadores})`)
const depois = new Date('2027-01-02T00:00:00Z')
ok(!geminiProcurou({ mensagem: 'A busca na web (brave + gemini (sem resposta)) não achou', criada_em: depois }), 'Gemini sem resposta → não procurou')
ok(geminiProcurou({ mensagem: 'A busca na web (brave + gemini) não achou', criada_em: depois }), 'Gemini respondeu → procurou')
ok(!geminiProcurou({ mensagem: 'A busca na web (brave + gemini) não achou', criada_em: new Date('2026-12-26T00:00:00Z') }), 'mensagem antiga (antes da marca) → pesquisa de novo uma vez')
const ontem = new Date(Date.now() - 86400000)
const f = [{ chave: 'A' }, { chave: 'B' }]
const ult = new Map([['A', { ...semGemini, criada_em: ontem }], ['B', { ...comGemini, criada_em: new Date() }]])
ok(escolherModulosNovos(f, ult, { geminiDisponivel: true }).map((x) => x.chave).join() === 'A', 'módulo do projeto: volta o que foi buscado sem o Gemini')

const mongo = await MongoMemoryServer.create()
await mongoose.connect(mongo.getUri())
try {
  const { SafiraExecucao, SafiraProposta } = await import('../../models/Safira.js')
  const { iniciarRodada } = await import('../../services/safiraService.js')
  const orfaos = [
    { id: '1', marca: 'GOODWE', modelo: 'GW15K-SDT-20', potencia_w: 15000, projetos: 1, sugestao: null },
    { id: '2', marca: 'SOLIS', modelo: '50K', potencia_w: 50000, projetos: 1, sugestao: null },
    { id: '3', marca: 'DEYE', modelo: 'SUN-5K-G05', projetos: 2, sugestao: { _id: 'x', modelo: 'SUN-5K-G05' } },
  ]
  const buscas = []
  const deps = {
    intervaloMs: 0, lerCota: async () => ({ podeBuscar: true, folgaParaBaixaPrioridade: true }),
    listarOrfaos: async () => orfaos,
    buscarFicha: async ({ equipamento }) => {
      buscas.push(equipamento.modelo)
      return { origem: 'busca_web', url: 'https://goodwe.com/sdt.pdf', fabricante_ficha: 'GoodWe', modelo_ficha: 'GW15K-SDT-20',
        especificacoes: { potencia_kw: 15, corrente_ac_saida: 22.7, fases: 3, tensao_ac: '380', n_mppts: 2,
          grupos_mppt: [{ mppts: 2, strings_por_mppt: 2, corrente_max_mppt: 25, isc_max_mppt: 32 }] } }
    },
    extrair: async () => ({ itens: [] }),
    perguntarMppts: async () => null,
  }
  const r = await iniciarRodada({ gatilho: 'manual', deps })
  const rotulos = r.alvos.map((a) => a.rotulo)
  ok(rotulos.includes('GOODWE GW15K-SDT-20') && rotulos.includes('SOLIS 50K') && !rotulos.some((x) => /SUN-5K/.test(x)), `alvos: inversores sem par; com "Religar" fica fora (${rotulos})`)
  for (let i = 0; i < 50 && (await SafiraExecucao.findById(r.rodada._id).lean()).status === 'rodando'; i++) await new Promise((x) => setTimeout(x, 100))
  const gw = await SafiraProposta.findOne({ 'fonte.chave_projeto': 'inv:GW15KSDT20' }).lean()
  ok(gw?.novo === true && gw.tipo === 'inversor' && gw.status === 'pendente' && gw.campos.some((c) => c.key === 'grupos_mppt'), `GoodWe: proposta de cadastro novo pendente (${gw?.status})`)
  ok(!gw?.decidida_por, 'inversor nunca é cadastrado sozinho')
  const solis = await SafiraProposta.findOne({ 'fonte.chave_projeto': 'inv:50K' }).lean()
  ok(solis?.status === 'escolher_modelo' && /sem o código do modelo/.test(solis.mensagem) && !buscas.includes('50K'), 'SOLIS 50K: pede o código, sem gastar busca')
  const r2 = await iniciarRodada({ gatilho: 'manual', deps })
  ok(!r2.alvos.some((a) => /GW15K|50K/.test(a.rotulo)), 'proposta aguardando: não pesquisa de novo')
  // Proposta antiga com só opções LV para modelo sem LV: pesquisa de novo (2026-12-31).
  for (let i = 0; i < 50 && (await SafiraExecucao.findOne({ status: 'rodando' }).lean()); i++) await new Promise((x) => setTimeout(x, 100))
  orfaos.push({ id: '4', marca: 'DEYE', modelo: 'SUN-35K-G02', potencia_w: 35000, projetos: 2, sugestao: null },
    { id: '5', marca: 'DEYE', modelo: 'SUN-12K-SG04', potencia_w: 12000, projetos: 1, sugestao: null })
  await SafiraProposta.create([
    { tipo: 'inversor', fabricante: 'DEYE', modelo: 'SUN-35K-G02', novo: true, status: 'escolher_modelo', campos: [],
      fonte: { chave_projeto: 'inv:SUN35KG02', opcoes: [{ modelo: 'SUN-33K-G-LV' }, { modelo: 'SUN-35K-G-LV' }] } },
    { tipo: 'inversor', fabricante: 'DEYE', modelo: 'SUN-12K-SG04', novo: true, status: 'escolher_modelo', campos: [],
      fonte: { chave_projeto: 'inv:SUN12KSG04', opcoes: [{ modelo: 'SUN-12K-SG04LP3' }, { modelo: 'SUN-10K-SG04LP3' }] } },
  ])
  const r3 = await iniciarRodada({ gatilho: 'manual', deps })
  const rot3 = r3.alvos.map((a) => a.rotulo)
  ok(rot3.includes('DEYE SUN-35K-G02'), 'opções só LV para modelo sem LV: pesquisa de novo')
  ok(!rot3.includes('DEYE SUN-12K-SG04'), 'opções da mesma versão: continua esperando a escolha')

  // ── Modelo digitado, religar ao catálogo e aprovar religando (2026-12-31) ──
  const { Equipamento } = await import('../../models/Equipamento.js')
  const { ProjetoFV } = await import('../../models/ProjetoFV.js')
  const svc = await import('../../services/safiraService.js')
  const sumiu1 = new mongoose.Types.ObjectId(); const sumiu2 = new mongoose.Types.ObjectId()
  await ProjetoFV.collection.insertMany([
    { nome: 'A', equipamentos: { inversor: { equipamento_id: sumiu1, marca: 'SOLIS', modelo: '50K', potencia_w: 50000, quantidade: 1 } } },
    { nome: 'B', equipamentos: { inversor: { equipamento_id: sumiu2, marca: 'KEHUA', modelo: 'SPI125K-B', potencia_w: 125000, quantidade: 1 } } },
  ])
  const [s50] = Object.values((await Equipamento.collection.insertMany([
    { tipo: 'inversor', fabricante: 'Solis', modelo: 'S5-GC50K', especificacoes: { potencia_kw: 50 }, ativo: true },
    { tipo: 'inversor', fabricante: 'Solis', modelo: 'S5-GC30K', especificacoes: { potencia_kw: 30 }, ativo: true },
  ])).insertedIds)
  // proposta antiga (sem orfaos/potência gravados), como a do print
  const antiga = await SafiraProposta.create({ tipo: 'inversor', fabricante: 'SOLIS', modelo: '50K', novo: true, status: 'escolher_modelo', campos: [], fonte: { chave_projeto: 'inv:50K', usos: 1 } })
  const cat = await svc.catalogoDaProposta(antiga._id)
  ok(cat.length === 1 && cat[0].modelo === 'S5-GC50K', `catálogo: mesma marca e potência (${cat.map((c) => c.modelo)})`)
  const rel = await svc.religarProposta(antiga._id, String(s50), 'teste')
  const pA = await ProjetoFV.collection.findOne({ nome: 'A' })
  ok(rel.trocados === 1 && String(pA.equipamentos.inversor.equipamento_id) === String(s50), 'religar pela proposta troca a referência do projeto')
  ok((await SafiraProposta.findById(antiga._id)).status === 'aprovada', 'proposta religada sai da fila')

  const kehua = await SafiraProposta.create({ tipo: 'inversor', fabricante: 'KEHUA', modelo: 'SPI125K-B', novo: true, status: 'sem_ficha', campos: [], fonte: { chave_projeto: 'inv:SPI125KB', usos: 1 } })
  let pedido = null
  const rk = await svc.pesquisarModeloDigitado(kehua._id, 'SPI125K-B-H', {
    buscarFicha: async ({ equipamento }) => { pedido = equipamento.modelo; return { origem: 'busca_web', url: 'https://kehua.com/spi.pdf', modelo_ficha: 'SPI125K-B-H',
      especificacoes: { potencia_kw: 125, corrente_ac_saida: 190, fases: 3, tensao_ac: '380', n_mppts: 2, grupos_mppt: [{ mppts: 2, strings_por_mppt: 2, corrente_max_mppt: 30, isc_max_mppt: 40 }] } } },
    extrair: async () => ({ itens: [] }), perguntarMppts: async () => null,
  })
  const k2 = await SafiraProposta.findById(kehua._id).lean()
  ok(pedido === 'SPI125K-B-H' && rk.status === 'pendente' && k2.modelo === 'SPI125K-B-H' && k2.fonte.orfaos?.length === 1, `modelo digitado: pesquisa esse modelo e vira proposta (${rk.status})`)
  ok(k2.alertas.some((a) => /você digitou/.test(a)), 'avisa que o nome difere do projeto')
  const ap = await svc.aprovarProposta(kehua._id, k2.campos.map((c) => c.key), 'teste')
  const pB = await ProjetoFV.collection.findOne({ nome: 'B' })
  ok(ap.criado && ap.religados === 1 && String(pB.equipamentos.inversor.equipamento_id) === ap.equipamento_id, 'aprovar cria o cadastro e religa os projetos')
  const { catalogoParaReligar } = await import('../../services/safiraUnificar.js')
  const busca = await catalogoParaReligar({ tipo: 'inversor', q: 'SOLIS 50' })
  ok(busca.length === 1 && busca[0].modelo === 'S5-GC50K', `catálogo para religar à mão: marca + potência (${busca.map((b) => b.modelo)})`)
  ok((await catalogoParaReligar({ tipo: 'inversor', q: '' })).length === 0, 'busca vazia não lista o catálogo inteiro')
  // Cadastro novo cujo modelo entrou no catálogo depois (SOFAR 1100TL-G3): vira "completar".
  const [sofar] = Object.values((await Equipamento.collection.insertMany([
    { tipo: 'inversor', fabricante: 'SOFARSOLAR', modelo: 'SOFAR 1100TL-G3', especificacoes: { potencia_kw: 1.1 }, ativo: true },
  ])).insertedIds)
  const velha = await SafiraProposta.create({ tipo: 'inversor', fabricante: 'SOFARSOLAR', modelo: 'SOFAR 1100TL-G3', novo: true, status: 'pendente',
    campos: [{ key: 'potencia_kw', label: 'Potência', atual: null, proposto: 1.1, situacao: 'novo' }],
    especificacoes_ficha: { potencia_kw: 1.1, tensao_partida: 70, corrente_ac_saida: 5.1 }, fonte: { origem: 'ficha_enviada', arquivo: 'Catalogo Sofar.pdf' } })
  let conv = null
  try { await svc.aprovarProposta(velha._id, ['potencia_kw'], 'teste') } catch (e) { conv = e.codigo }
  const v2 = await SafiraProposta.findById(velha._id).lean()
  ok(conv === 'CONVERTIDA' && v2.novo === false && String(v2.equipamento_id) === String(sofar) && v2.status === 'pendente'
    && v2.campos.some((c) => c.key === 'tensao_partida') && v2.alertas.some((a) => /completar o cadastro existente/.test(a)), `"Já existe" vira completar o cadastro (${conv}, ${v2.status})`)
  ok((await Equipamento.countDocuments({ modelo: 'SOFAR 1100TL-G3' })) === 1, 'não duplica o cadastro')
  const ap2 = await svc.aprovarProposta(velha._id, v2.campos.map((c) => c.key), 'teste')
  const eqS = await Equipamento.findById(sofar).lean()
  ok(!ap2.criado && eqS.especificacoes.tensao_partida === 70, 'aprovar completa o cadastro existente')
  const velha2 = await SafiraProposta.create({ tipo: 'inversor', fabricante: 'Sofarsolar', modelo: 'SOFAR 1100TL-G3', novo: true, status: 'pendente', campos: [],
    especificacoes_ficha: { potencia_kw: 1.1, refrigeracao: 'Natural' }, fonte: {} })
  await svc.listarPropostas()
  ok((await SafiraProposta.findById(velha2._id).lean()).novo === false, 'a lista já converte antes de mostrar')
  let recusa = null
  try { await svc.pesquisarModeloDigitado(kehua._id, 'X') } catch (e) { recusa = e.codigo }
  ok(recusa === 'JA_DECIDIDA', 'proposta decidida não aceita outro modelo')
} finally {
  await mongoose.disconnect(); await mongo.stop()
}

if (falhas) { console.error(`\n${falhas} falha(s).`); process.exit(1) }
console.log('\nTodas as verificações passaram.')
