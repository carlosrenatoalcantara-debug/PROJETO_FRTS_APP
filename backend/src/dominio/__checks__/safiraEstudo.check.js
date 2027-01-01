/**
 * safiraEstudo.check.js — 2027-01-01
 *   1. regras: limite digitado, resposta da IA, marcas a estudar;
 *   2. conferência de MPPTs não muda cadastro e não repete;
 *   3. modelos novos: provado entra, duvidoso vai para a fila, sem ficha não suja a fila;
 *   4. travas: limite em reais, cota grátis, desligado, fila cheia, serviço fora do ar.
 *   node backend/src/dominio/__checks__/safiraEstudo.check.js
 */
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { limiteValido, lerModelos, marcasParaEstudar, perguntaModelos } from '../safira/estudo.js'

let falhas = 0
const ok = (c, m) => { console.log(`${c ? '✓' : '✗ FALHOU'} ${m}`); if (!c) falhas++ }
const recusa = async (p) => { try { await p; return false } catch (e) { return e.codigo === 'SEM_CAMPOS' } }

// ─── 1. Regras ───────────────────────────────────────────────────────────────
ok(limiteValido('20,50') === 20.5 && limiteValido(0) === 0 && [null, '', 'abc', -1, 1000, true, [5], NaN].every((v) => limiteValido(v) === null), 'limite: aceita vírgula e zero; recusa o resto')
const J = (modelos) => `\`\`\`json\n${JSON.stringify({ modelos })}\n\`\`\``
ok(lerModelos(J([{ modelo: 'SG6.0RS-L', potencia: '6' }, { modelo: 'SG6.0 RS-L', potencia: 6 }]), { tipo: 'inversor' }).length === 1, 'mesmo modelo com outra grafia: um só')
ok(lerModelos(J([{ modelo: 'SUN-5~12K-G05', potencia: 5 }, { modelo: 'S5-GR3P(5-20)K', potencia: 5 }, { modelo: 'inversor', potencia: 5 }, { modelo: '123456', potencia: 5 }, { modelo: 'SUN-12K-G05-LV', potencia: 12 }, { modelo: 'SG9999RS', potencia: 9999 }, { modelo: 'SG5.0RS', potencia: null }, { modelo: 5, potencia: 5 }, null]), { tipo: 'inversor' }).length === 0, 'família, nome genérico, LV, potência absurda ou ausente: fora')
ok(lerModelos('não achei', { tipo: 'modulo' }) === null && lerModelos('{"modelos":[]}', { tipo: 'modulo' }).length === 0 && lerModelos(null) === null, 'resposta ilegível ≠ nenhum modelo')
ok(/380 V trifásica/.test(perguntaModelos({ tipo: 'inversor', fabricante: 'Deye' })) && !/380/.test(perguntaModelos({ tipo: 'modulo', fabricante: 'X' })), 'inversor: só para a rede da região')
const mk = marcasParaEstudar({ produtos: [{ tipo: 'inversor', marca: 'SOLIS' }, { tipo: 'inversor', marca: 'LVONLY', rede_127: true }], equipamentos: [...Array(3)].map(() => ({ tipo: 'modulo', fabricante: 'Trina Solar' })).concat([{ tipo: 'modulo', fabricante: 'Rara' }, { tipo: 'inversor', fabricante: 'Não especificado' }]) })
ok(mk.map((m) => m.chave).join() === 'marca:inversor:solis,marca:modulo:trina', 'marcas à venda primeiro; rara, sem nome e só 127/220 V ficam fora')
ok(marcasParaEstudar({ produtos: [{ tipo: 'inversor', marca: 'SOLIS' }], estudadas: new Map([['marca:inversor:solis', new Date()]]) }).length === 0, 'marca vista há pouco não repete')

const mongod = await MongoMemoryServer.create()
await mongoose.connect(mongod.getUri())
const { estudar, situacaoEstudo, mudarConfigEstudo, POR_VEZ } = await import('../../services/safiraEstudo.js')
const { SafiraEstudo } = await import('../../models/SafiraEstudo.js')
const { SafiraProposta, SafiraExecucao } = await import('../../models/Safira.js')
const { Equipamento } = await import('../../models/Equipamento.js')
const { Contador } = await import('../../models/Contador.js')
const { ErroFicha } = await import('../../services/fichaFabricanteService.js')
const { registrarUsoGemini } = await import('../../ai/filaGemini.js')

const G = (isc = 20) => [{ mppts: 2, strings_por_mppt: 1, corrente_max_mppt: 16, isc_max_mppt: isc }]
const ESP = (kw, ca) => ({ potencia_kw: kw, n_mppts: 2, entradas_por_mppt: [1, 1], grupos_mppt: G(), corrente_ac_saida: ca, tensao_ac: '220', fases: 1, tensao_max_entrada: 600, tensao_mppt_min: 40, tensao_mppt_max: 560, corrente_max_por_mppt: 16, corrente_isc_max: 20 })
const web = (isc = 20) => ({ texto: JSON.stringify({ fontes: [{ url: 'https://sungrowpower.com/a', mppts: [1, 2].map(() => ({ strings: 1, corrente_max_a: 16, isc_max_a: isc })) }] }), fontes: ['https://sungrowpower.com/a'] })
const cria = (modelo, esp) => Equipamento.create({ tipo: 'inversor', fabricante: 'Sungrow', modelo, especificacoes: esp })
const A = await cria('SG5.0RS-L', ESP(5, 22.7)); await cria('SG4.0RS-L', ESP(4, 18.2))
await cria('SUN-15K-LV', { ...ESP(15, 39.4), fases: 3, tensao_ac: '127/220' })
const TXT = `${'Ficha tecnica do inversor monofasico para sistemas fotovoltaicos conectados a rede. '.repeat(6)} SG6.0RS-L 600 V 16 A 20 A 27.3 A`
let perguntas = 0; let mppts = 0; let buscas = 0
const deps = {
  esperar: true, intervaloMs: 0, lista: async () => [{ tipo: 'inversor', marca: 'SUNGROW' }],
  perguntarMppts: async ({ modelo }) => { mppts++; registrarUsoGemini({ promptTokenCount: 1000, candidatesTokenCount: 500 }); return web(/SG4/.test(modelo) ? 30 : 20) },
  perguntar: async () => { perguntas++; return { texto: J([{ modelo: 'SG6.0RS-L', potencia: 6 }, { modelo: 'SG8.0RS-L', potencia: 8 }, { modelo: 'SG9.9ZZ-L', potencia: 9.9 }, { modelo: 'SG5.0RS-L', potencia: 5 }]), fontes: [] } },
  buscarFicha: async ({ equipamento: e }) => {
    buscas++
    if (/ZZ/.test(e.modelo)) throw new ErroFicha('SEM_FICHA', 'não achei')
    return { origem: 'busca_web', url: 'https://sungrowpower.com/f.pdf', variantes: [e.modelo], modelo_ficha: e.modelo, fabricante_ficha: 'Sungrow', especificacoes: /6\.0/.test(e.modelo) ? ESP(6, 27.3) : ESP(8, 36.4) }
  },
  baixar: async () => Buffer.from('%PDF'), texto: async () => TXT,
}

// ─── 2 e 3 ───────────────────────────────────────────────────────────────────
let r = await estudar({ deps })
let s = await situacaoEstudo()
ok(r.feito.mppt === 2 && s.mppt.confere === 1 && s.mppt.diverge === 1 && s.divergem[0].nome === 'Sungrow SG4.0RS-L', `MPPTs: confirma um, aponta o outro; rede 127/220 V fora (${JSON.stringify(s.mppt)})`)
ok((await Equipamento.findById(A._id).lean()).especificacoes.corrente_isc_max === 20 && await SafiraProposta.countDocuments({ novo: { $ne: true } }) === 0, 'conferir não muda cadastro nem enche a fila')
const novo = await Equipamento.findOne({ modelo: 'SG6.0RS-L' }).lean()
ok(novo?.fonte_dados?.corrente_ac_saida?.aprovado_por === 'Safira (automático)' && r.feito.cadastrados === 1, `modelo novo provado: cadastrado (${JSON.stringify(r.feito)})`)
const fila = await SafiraProposta.find({ status: 'pendente' }).lean()
ok(fila.length === 1 && fila[0].modelo === 'SG8.0RS-L' && fila[0].alertas.some((a) => /Não cadastrei sozinha/.test(a)) && fila[0].fonte.origem === 'descoberta', 'duvidoso: fila com o motivo')
ok(s.modelos.sem_ficha === 1 && buscas === 3, 'sem ficha: só anota; o que já está no catálogo nem é procurado')
ok(s.gasto_mes > 0 && s.gasto_mes < 0.1, `gasto lançado: R$ ${s.gasto_mes}`)
const antes = [perguntas, buscas]
r = await estudar({ deps })
ok(r.feito.mppt === 0 && perguntas === antes[0] && buscas === antes[1], 'de novo: nada se repete, nem o recém-cadastrado, que já foi confirmado')
await Equipamento.updateOne({ _id: A._id }, { $set: { 'especificacoes.grupos_mppt': G(22) } })
mppts = 0; await estudar({ deps })
ok(mppts === 1, 'tabela do cadastro mudou: confere outra vez')

// ─── 4. Travas ───────────────────────────────────────────────────────────────
const parado = async (d = {}) => { mppts = 0; perguntas = 0; buscas = 0; const x = await estudar({ deps: { ...deps, ...d } }); return !x.iniciado && mppts + perguntas + buscas === 0 ? x.motivo : null }
await mudarConfigEstudo({ limite_mes: '0' })
ok(/limite/.test(await parado() ?? ''), 'limite zero: não gasta nada')
await mudarConfigEstudo({ limite_mes: 10 })
const mes = `gemini_estudo:${new Date().toISOString().slice(0, 7)}`
await Contador.updateOne({ _id: mes }, { $set: { seq: 9700 } })
ok(/limite de R\$ 10,00/.test(await parado() ?? ''), 'perto do limite: para antes de passar')
await Contador.updateOne({ _id: mes }, { $set: { seq: 0 } })
ok(/grátis/.test(await parado({ lerCota: async () => ({ folgaParaBaixaPrioridade: false }) }) ?? ''), 'cota grátis no fim: guarda para os projetos')
await mudarConfigEstudo({ ligado: false })
ok(/desligado/.test(await parado() ?? '') && (await situacaoEstudo()).config.limite_mes === 10, 'desligado: não estuda e mantém o limite')
await mudarConfigEstudo({ ligado: true })
ok(await recusa(mudarConfigEstudo({ limite_mes: 'abc' })) && await recusa(mudarConfigEstudo({ ligado: 'sim' })) && await recusa(mudarConfigEstudo({})), 'configuração inválida: recusa')
const ex = await SafiraExecucao.create({ gatilho: 'manual', status: 'rodando' })
ok(/outra pesquisa/.test(await parado() ?? ''), 'não mistura com a pesquisa em andamento')
await SafiraExecucao.deleteOne({ _id: ex._id })
await SafiraEstudo.deleteMany({})
r = await estudar({ deps: { ...deps, perguntarMppts: async () => { mppts++; return null } } })
ok(/não está respondendo/.test(r.feito.parou) && r.feito.mppt === 0 && await SafiraEstudo.countDocuments({ assunto: 'mppt' }) === 0, 'busca muda: para e não marca como conferido')
const M = (k) => ({ _id: `modelo:inversor:sungrow:SG${k}0RT`, assunto: 'modelo', estado: 'novo', tipo: 'inversor', fabricante: 'Sungrow', modelo: `SG${k}0RT`, potencia: k * 10, em: new Date(k) })
await SafiraEstudo.create([M(1), M(2)])
r = await estudar({ deps: { ...deps, buscarFicha: async ({ equipamento: e }) => { if (/SG10/.test(e.modelo)) throw new Error('pdf estranho'); throw new ErroFicha('BUSCA_INDISPONIVEL', 'sem cota') } } })
ok((await SafiraEstudo.findById(M(1)._id).lean()).estado === 'erro' && (await SafiraEstudo.findById(M(2)._id).lean()).estado === 'novo' && r.feito.parou === 'sem cota', 'erro de um modelo não trava a fila; serviço fora do ar para e tenta depois')
await SafiraProposta.insertMany([...Array(20)].map((_, i) => ({ novo: true, tipo: 'inversor', modelo: `Z${i}`, status: 'pendente', fonte: { origem: 'descoberta' } })))
buscas = 0; r = await estudar({ deps })
ok(/esperando você decidir/.test(r.feito.parou) && buscas === 0, 'fila cheia: não procura mais modelo')
ok(POR_VEZ.mppt * 3 <= 100, 'ritmo cabe na cota do mês')
await mongoose.disconnect(); await mongod.stop()

console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo')
process.exit(falhas ? 1 : 0)
