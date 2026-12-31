/**
 * confrontoMppt.check.js — 2026-12-31
 *
 * Segunda fonte dos MPPTs (busca web × leitura da ficha):
 *   1. resposta da IA: JSON aceito; lixo, negativo, strings > 8 → null;
 *   2. comparação como conjunto (ordem não importa), ±2 % em corrente/Isc;
 *      nº de MPPTs, strings, corrente e Isc divergentes viram diferenças;
 *   3. confirma: site do fabricante visitado pela busca, OU 2+ distribuidores
 *      visitados, iguais, sem destoar dos parecidos do catálogo; senão "indício";
 *   4. lacuna de uma das fontes não diverge (conta como não conferido);
 *   5. rodada (Mongo em memória): divergência vira alerta; ficha que só
 *      confirmava o cadastro volta para a fila; nada é gravado no catálogo.
 *
 *   node backend/src/dominio/__checks__/confrontoMppt.check.js
 */
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { lerRespostaMppt, confrontarMppts, fonteDoFabricante, alertaDoConfronto, SITUACAO_CONFRONTO as S } from '../safira/confrontoMppt.js'

let falhas = 0
const ok = (c, m) => { console.log(`${c ? '✓' : '✗'} ${m}`); if (!c) falhas++ }

const SAJ = [
  { mppts: 1, strings_por_mppt: 2, corrente_max_mppt: 25, isc_max_mppt: 32 },
  { mppts: 1, strings_por_mppt: 1, corrente_max_mppt: 12.5, isc_max_mppt: 16 },
]
const resp = (mppts, fonte_url = 'https://www.saj-electric.com/r5.pdf') => ({ mppts: mppts.map(([strings, corrente_max, isc_max]) => ({ strings, corrente_max, isc_max })), fonte_url })
const VISITOU = ['https://saj-electric.com/downloads/r5.pdf']

// 1. leitura da resposta
const lida = lerRespostaMppt('```json\n{"mppts":[{"strings":2,"corrente_max_a":25,"isc_max_a":"32 A"},{"strings":1,"corrente_max_a":12.5,"isc_max_a":null}],"fonte_url":"https://x.com/a.pdf"}\n```')
ok(lida?.mppts.length === 2 && lida.mppts[0].isc_max === 32 && lida.mppts[1].isc_max === null && lida.fonte_url === 'https://x.com/a.pdf', 'JSON em bloco de código; "32 A" vira 32; null fica lacuna')
ok(lerRespostaMppt('não achei') === null && lerRespostaMppt('{"mppts":[]}') === null, 'sem JSON ou lista vazia → null')
ok(lerRespostaMppt('{"mppts":[{"strings":2,"corrente_max_a":-25}]}').mppts[0].corrente_max === null, 'corrente negativa não vira número')
ok(lerRespostaMppt('{"mppts":[{"strings":12}]}') === null && lerRespostaMppt('{"mppts":[{"strings":1.5}]}') === null, 'strings fora do possível → null')
ok(lerRespostaMppt('{"mppts":[{"strings":1}],"fonte_url":"javascript:alert(1)"}').fonte_url === null, 'fonte só http(s)')

// 2-4. comparação
ok(fonteDoFabricante('https://www.saj-electric.com/x.pdf', 'SAJ') && !fonteDoFabricante('https://loja.com/saj.pdf', 'SAJ') && !fonteDoFabricante('https://ab.com', 'AB'), 'fonte oficial = marca no nome do site (≥ 3 letras)')
ok(confrontarMppts(SAJ, resp([[1, 12.5, 16], [2, 25, 32]]), { fabricante: 'SAJ', fontes: VISITOU }).situacao === S.CONFERE, 'ordem trocada, site do fabricante → confere')
ok(confrontarMppts(SAJ, resp([[2, 25.3, 32], [1, 12.5, 16]]), { fabricante: 'SAJ', fontes: VISITOU }).situacao === S.CONFERE, '25,3 × 25 A dentro de 2 %')
ok(confrontarMppts(SAJ, resp([[2, 25, 32], [1, 12.5, 16]]), { fabricante: 'SAJ' }).situacao === S.INDICIO, 'link do fabricante que a busca não visitou → só indício')
ok(confrontarMppts(SAJ, resp([[2, 25, 32], [1, 12.5, 16]], 'https://loja.com/r5'), { fabricante: 'SAJ' }).situacao === S.INDICIO, 'loja → só indício')
const viaFontes = confrontarMppts(SAJ, resp([[2, 25, 32], [1, 12.5, 16]], null), { fabricante: 'SAJ', fontes: ['https://loja.com/a', 'https://saj-electric.com/b.pdf'] })
ok(viaFontes.situacao === S.CONFERE && viaFontes.fonte === 'https://saj-electric.com/b.pdf', 'fonte oficial achada entre os links da busca')
const isc = confrontarMppts(SAJ, resp([[2, 25, 32], [1, 12.5, 20]]), { fabricante: 'SAJ' })
ok(isc.situacao === S.DIVERGE && isc.diferencas.length === 1 && /Isc: ficha 16 A, web 20 A/.test(isc.diferencas[0]), `Isc diferente num MPPT (${isc.diferencas})`)
ok(/nº de MPPTs: ficha 2, web 3/.test(confrontarMppts(SAJ, resp([[2, 25, 32], [1, 12.5, 16], [1, 12.5, 16]])).diferencas[0]), 'nº de MPPTs diferente')
ok(confrontarMppts(SAJ, resp([[2, 25, 32], [2, 12.5, 16]])).situacao === S.DIVERGE, 'strings diferentes')
const lac = confrontarMppts(SAJ, resp([[2, 25, null], [1, 12.5, 16]]), { fabricante: 'SAJ', fontes: VISITOU })
ok(lac.situacao === S.CONFERE && lac.nao_conferidos === 1, 'lacuna na web não diverge; conta como não conferido')

// Distribuidores (regra do usuário, 2026-12-31)
const site = (url, m) => ({ url, mppts: m.map(([strings, corrente_max, isc_max]) => ({ strings, corrente_max, isc_max })) })
const IG = [[2, 25, 32], [1, 12.5, 16]]
const dois = { porFonte: [site('https://www.lojaA.com/saj-r5', IG), site('https://distB.com.br/r5', IG)] }
const vis = ['https://lojaa.com/x', 'https://distb.com.br/y']
const d2 = confrontarMppts(SAJ, dois, { fabricante: 'SAJ', fontes: vis })
ok(d2.situacao === S.CONFERE && d2.base === 'distribuidores' && d2.sites.length === 2, '2 distribuidores visitados e iguais → confere (base distribuidores)')
ok(confrontarMppts(SAJ, { porFonte: [site('https://lojaA.com/a', IG), site('https://www.lojaA.com/b', IG)] }, { fabricante: 'SAJ', fontes: vis }).situacao === S.INDICIO, 'duas páginas do mesmo site contam como um')
ok(confrontarMppts(SAJ, dois, { fabricante: 'SAJ', fontes: ['https://lojaa.com/x'] }).situacao === S.INDICIO, 'site que a busca não visitou não conta')
const tres = { porFonte: [...dois.porFonte, site('https://lojaC.com/r5', [[2, 25, 32], [1, 12.5, 20]])] }
ok(confrontarMppts(SAJ, tres, { fabricante: 'SAJ', fontes: [...vis, 'https://lojac.com'] }).situacao === S.DIVERGE, 'um terceiro site discordando → diverge')
const parecidos = [[{ mppts: 2, strings_por_mppt: 1, corrente_max_mppt: 13, isc_max_mppt: 16 }], [{ mppts: 2, strings_por_mppt: 1, corrente_max_mppt: 12.5, isc_max_mppt: 16 }], [{ mppts: 2, strings_por_mppt: 1, corrente_max_mppt: 14, isc_max_mppt: 18 }]]
const fora = confrontarMppts(SAJ, dois, { fabricante: 'SAJ', fontes: vis, pares: parecidos })
ok(fora.situacao === S.INDICIO && /longe dos 3 inversores parecidos/.test(fora.pares ?? ''), `destoa dos parecidos → fica indício (${fora.pares})`)
const proximos = [[{ mppts: 2, strings_por_mppt: 2, corrente_max_mppt: 25, isc_max_mppt: 30 }], [{ mppts: 2, strings_por_mppt: 2, corrente_max_mppt: 26, isc_max_mppt: 32 }], [{ mppts: 2, strings_por_mppt: 2, corrente_max_mppt: 25, isc_max_mppt: 34 }]]
ok(confrontarMppts(SAJ, dois, { fabricante: 'SAJ', fontes: vis, pares: proximos }).situacao === S.CONFERE, 'perto dos parecidos → confere')
ok(confrontarMppts(SAJ, dois, { fabricante: 'SAJ', fontes: vis, pares: parecidos.slice(0, 2) }).situacao === S.CONFERE, 'menos de 3 parecidos: não acusa')
const multi = lerRespostaMppt(JSON.stringify({ fontes: [{ url: 'https://a.com', mppts: [{ strings: 2, corrente_max_a: 25, isc_max_a: 32 }] }, { url: 'https://b.com', mppts: [{ strings: 99 }] }] }))
ok(multi.porFonte.length === 1 && multi.porFonte[0].url === 'https://a.com', 'site ilegível é descartado; os outros ficam')
ok(lerRespostaMppt('{"fontes":[]}') === null, 'nenhum site → null')
ok(confrontarMppts(SAJ, null).situacao === S.INCONCLUSIVO && confrontarMppts([], resp([[1, 1, 1]])).situacao === S.INCONCLUSIVO, 'sem resposta ou sem grupos → inconclusivo')
ok(/fonte não oficial/.test(alertaDoConfronto(confrontarMppts(SAJ, resp([[2, 25, 32], [1, 12.5, 20]], 'https://loja.com')))) && alertaDoConfronto(lac) === null, 'alerta só na divergência')

// 5. rodada
const mongo = await MongoMemoryServer.create()
await mongoose.connect(mongo.getUri())
try {
  const { Equipamento } = await import('../../models/Equipamento.js')
  const { SafiraExecucao, SafiraProposta } = await import('../../models/Safira.js')
  const { executarRodada } = await import('../../services/safiraService.js')
  const espCadastro = { potencia_kw: 6, n_mppts: 2, tensao_max_entrada: 550, tensao_mppt_min: 90, tensao_mppt_max: 500, grupos_mppt: SAJ, fases: 1, tensao_ac: '220' }
  // Falta a corrente CA (obrigatório) → é alvo; a ficha traz o mesmo do cadastro + o que falta.
  const eq = await Equipamento.create({ tipo: 'inversor', fabricante: 'SAJ', modelo: 'R5-6K-S2', especificacoes: espCadastro })
  let ficha = { ...espCadastro, corrente_ac_saida: 27.3 }
  let perguntas = 0
  const rodar = async (respWeb) => {
    await SafiraProposta.deleteMany({})
    const ex = await SafiraExecucao.create({ gatilho: 'manual' })
    await executarRodada(ex._id, { ids: [String(eq._id)], deps: {
      intervaloMs: 0, lerCota: async () => ({ podeBuscar: true, folgaParaBaixaPrioridade: true }),
      buscarFicha: async () => ({ origem: 'busca_web', url: 'https://saj-electric.com/r5.pdf', fabricante_ficha: 'SAJ', modelo_ficha: 'R5-6K-S2', especificacoes: ficha }),
      extrair: async () => ({ itens: [] }),
      perguntarMppts: async () => { perguntas++; return respWeb },
    } })
    return SafiraProposta.findOne({ equipamento_id: eq._id }).lean()
  }
  const json = (m) => JSON.stringify({ fontes: [{ url: 'https://saj-electric.com/r5.pdf', mppts: m.map(([s, c, i]) => ({ strings: s, corrente_max_a: c, isc_max_a: i })) }] })
  const VIS = ['https://saj-electric.com/r5.pdf']

  const igual = await rodar({ texto: json([[2, 25, 32], [1, 12.5, 16]]), fontes: VIS })
  ok(perguntas === 1 && igual?.confronto_mppt?.situacao === 'confere' && igual.confronto_mppt.base === 'fabricante' && !igual.alertas.some((a) => /Conferência na web/.test(a)), `igual → confere, sem alerta (${igual?.status}/${igual?.confronto_mppt?.situacao})`)
  const dif = await rodar({ texto: json([[2, 25, 32], [1, 12.5, 20]]), fontes: [] })
  ok(dif?.status === 'pendente' && dif.alertas.some((a) => /diverge da leitura/.test(a)), 'divergência → alerta na proposta pendente')
  const depois = await Equipamento.findById(eq._id).lean()
  ok(depois.especificacoes.grupos_mppt[1].isc_max_mppt === 16, 'catálogo intocado (nada corrigido sozinho)')

  // Ficha que só confirma o cadastro: volta para a fila se a web diverge.
  ficha = { ...espCadastro }
  const conf = await rodar({ texto: json([[2, 25, 32], [1, 12.5, 20]]), fontes: [] })
  ok(conf?.status === 'pendente' && /conferência na web diverge/.test(conf.mensagem ?? ''), `ficha só confirmava, web diverge → volta para decisão (${conf?.status})`)
  const n = perguntas
  await rodar(null)
  ok(perguntas === n + 1, 'sem resposta da web: segue sem confronto')
} finally {
  await mongoose.disconnect(); await mongo.stop()
}

if (falhas) { console.error(`\n${falhas} falha(s).`); process.exit(1) }
console.log('\nTodas as verificações passaram.')
