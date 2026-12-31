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
import { esperaDaUltima, REPESQUISA_DIAS, ESPERA_ERRO_HORAS } from '../safira/safira.js'
import { escolherModulosNovos } from '../safira/modulosDosProjetos.js'

let falhas = 0
const ok = (c, m) => { console.log(`${c ? '✓' : '✗'} ${m}`); if (!c) falhas++ }
const H6 = ESPERA_ERRO_HORAS * 3600000; const D30 = REPESQUISA_DIAS * 86400000

const semGemini = { status: 'sem_ficha', mensagem: 'A busca na web (brave) não achou a ficha deste modelo em PDF.' }
const comGemini = { status: 'sem_ficha', mensagem: 'A busca na web (brave + gemini) não achou a ficha deste modelo em PDF.' }
ok(esperaDaUltima(semGemini, { geminiDisponivel: true }) === H6, 'sem ficha sem Gemini, Gemini disponível agora → 6 h')
ok(esperaDaUltima(semGemini) === D30, 'sem chave do Gemini agora → 30 dias (não insiste à toa)')
ok(esperaDaUltima(comGemini, { geminiDisponivel: true }) === D30, 'Gemini já procurou → 30 dias')
ok(esperaDaUltima({ status: 'erro' }) === H6 && esperaDaUltima({ status: 'sem_novidade' }, { geminiDisponivel: true }) === D30, 'erro 6 h; sem novidade 30 dias')
const ontem = new Date(Date.now() - 86400000)
const f = [{ chave: 'A' }, { chave: 'B' }]
const ult = new Map([['A', { ...semGemini, criada_em: ontem }], ['B', { ...comGemini, criada_em: ontem }]])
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
} finally {
  await mongoose.disconnect(); await mongo.stop()
}

if (falhas) { console.error(`\n${falhas} falha(s).`); process.exit(1) }
console.log('\nTodas as verificações passaram.')
