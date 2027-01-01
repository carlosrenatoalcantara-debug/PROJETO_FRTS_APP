/**
 * safiraEstudo.check.js — 2027-01-01
 *   1. regras: limite digitado, resposta da IA, marcas a estudar;
 *   2. conferência de MPPTs não muda cadastro e não repete;
 *   3. modelos novos: provado entra, duvidoso vai para a fila, sem ficha não suja a fila;
 *   6. catálogo inteiro e pendência de cadastro existente, pelo mesmo procedimento;
 *   5. fila: o Google confirma os números sem ver a leitura;
 *   4. travas: limite em reais, cota grátis, desligado, fila cheia, serviço fora do ar.
 *   node backend/src/dominio/__checks__/safiraEstudo.check.js
 */
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { limiteValido, lerModelos, marcasParaEstudar, perguntaModelos, perguntaNumeros, lerNumeros } from '../safira/estudo.js'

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

const CS = ['voc', 'isc']
const q = perguntaNumeros({ tipo: 'modulo', fabricante: 'Trina', modelo: 'TSM-550' }, CS)
ok(/TSM-550/.test(q) && /voc/.test(q) && !/imp:/.test(q), 'pergunta ao Google: modelo exato e só os campos pedidos')
const LN = (modelo, valores) => lerNumeros(JSON.stringify({ modelo, valores }), { modelo: 'TSM-550' }, CS)
ok(LN('TSM 550', { voc: '49,5', isc: null }).voc === 49.5 && LN('TSM-555', { voc: 49.5 }) === null && lerNumeros('sei lá', { modelo: 'x' }, CS) === null && !Object.keys(LN('TSM-550', { voc: '45 a 50', isc: -1 })).length, 'resposta: outro modelo, faixa ou negativo não valem')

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
  perguntar: async (q) => { if (/modelo exato/.test(q)) return { texto: '', fontes: [] }; perguntas++; return { texto: J([{ modelo: 'SG6.0RS-L', potencia: 6 }, { modelo: 'SG8.0RS-L', potencia: 8 }, { modelo: 'SG9.9ZZ-L', potencia: 9.9 }, { modelo: 'SG5.0RS-L', potencia: 5 }]), fontes: [] } },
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

// ─── 5. Fila ─────────────────────────────────────────────────────────────────
await SafiraProposta.deleteMany({}); await SafiraEstudo.deleteMany({})
const { propostaNova } = await import('../safira/safira.js')
const naFila = (modelo, esp, motivo, mais = []) => SafiraProposta.create(propostaNova({ tipo: 'inversor', fabricante: 'Sungrow', modelo, especificacoes: esp },
  { alertas: [...mais, `Não cadastrei sozinha: ${motivo}`], fonte: { origem: 'distribuidor', url: 'https://x.com/a.pdf', modelo_ficha: modelo, fabricante_ficha: 'Sungrow' } }))
const IMG = 'a ficha é só imagem e não consigo conferir os números no texto'
const dois = [{ mppts: 1, strings_por_mppt: 1, corrente_max_mppt: 16, isc_max_mppt: 20 }, { mppts: 1, strings_por_mppt: 2, corrente_max_mppt: 32, isc_max_mppt: 40 }]
const DES = (kw, ca) => ({ ...ESP(kw, ca), grupos_mppt: dois, entradas_por_mppt: [1, 2], corrente_max_por_mppt: 32, corrente_isc_max: 40 })
await naFila('SG10.0AA', ESP(10, 45.5), IMG)
await naFila('SG10.1BB', ESP(10, 45.5), IMG)
await naFila('SG10.2CC', ESP(10, 45.5), IMG)
await naFila('SG10.3DD', ESP(10, 45.5), IMG)
await naFila('SG10.4EE', ESP(10, 45.5), IMG)
await naFila('SG10.5FF', DES(10, 45.5), IMG)
await naFila('SG10.6GG', DES(10, 45.5), IMG)
await naFila('SG10.7HH', ESP(10, 45.5), 'a marca da ficha não é a do site')
await naFila('SG10.8II', ESP(10, 45.5), 'há aviso na leitura', ['Confira Voc: estranho.'])
await naFila('SG10.9JJ', ESP(10, 45.5), `${IMG}; o site não confirma o número de MPPTs`)
let vistas = []
const W = { n_mppts: 2, corrente_ac_saida: 45.45, tensao_max_entrada: 600, corrente_max_por_mppt: 16, corrente_isc_max: 20 }
const daFila = { ...deps, texto: async () => '',
  perguntar: async (p) => {
    vistas.push(p)
    const modelo = p.match(/modelo exato "([^"]+)"/)[1]
    const valores = /BB/.test(modelo) ? { ...W, corrente_isc_max: 25 } : /CC/.test(modelo) ? { ...W, corrente_isc_max: null } : /FF|GG/.test(modelo) ? { ...W, corrente_max_por_mppt: 32, corrente_isc_max: 40 } : /JJ/.test(modelo) ? { ...W, n_mppts: null } : W
    return { texto: JSON.stringify({ modelo: /DD/.test(modelo) ? 'SG12.0DD' : modelo, valores }), fontes: /EE/.test(modelo) ? [] : ['https://sungrowpower.com/a'] }
  },
  perguntarMppts: async ({ modelo }) => (/GG/.test(modelo) ? { texto: JSON.stringify({ fontes: [{ url: 'https://sungrowpower.com/a', mppts: [{ strings: 1, corrente_max_a: 16, isc_max_a: 20 }, { strings: 2, corrente_max_a: 32, isc_max_a: 40 }] }] }), fontes: ['https://sungrowpower.com/a'] } : null),
}
ok((await situacaoEstudo()).fila.a_conferir === 8, 'marca trocada e leitura suspeita não gastam busca: são de uma pessoa')
r = await estudar({ soFila: true, deps: daFila })
const entrou = (await Equipamento.find({ modelo: /^SG10/ }).select('modelo').lean()).map((e) => e.modelo.slice(-2)).sort().join()
ok(entrou === 'AA,GG' && r.feito.resolvidos === 2 && r.feito.mppt === 0, `só entra o que o Google confirma por inteiro (${entrou}, ${JSON.stringify(r.feito)})`)
ok(vistas.length === 8 && vistas.every((p) => !/45[.,]5|\b600\b/.test(p)), 'a pergunta não mostra o que a Safira leu')
const aviso = async (m) => (await SafiraProposta.findOne({ modelo: m }).lean()).alertas.at(-1)
ok(/outro valor: corrente_isc_max 25 \(li 20\)/.test(await aviso('SG10.1BB')), 'número diferente: fica na fila e diz qual')
ok(/nem o PDF nem o Google confirmam: 20/.test(await aviso('SG10.2CC')) && /modelo exato/.test(await aviso('SG10.3DD')) && /modelo exato/.test(await aviso('SG10.4EE')), 'número ausente, outro modelo ou resposta sem página: fica')
ok(/confirmam: 16, 20/.test(await aviso('SG10.5FF')) && /MPPTs/.test(await aviso('SG10.9JJ')), 'entradas diferentes ou nº de MPPTs sem confirmação: fica')
vistas = []; await estudar({ soFila: true, deps: daFila })
ok(vistas.length === 0, 'não pergunta de novo o que já conferiu')
await SafiraProposta.deleteMany({}); await SafiraEstudo.deleteMany({}); await Equipamento.deleteMany({ modelo: /^SG10/ })

// ─── 6. Catálogo inteiro ─────────────────────────────────────────────────────
await Equipamento.deleteMany({})
const MOD = { potencia_wp: 550, voc: 49.9, vmp: 41.96, isc: 14, imp: 13.11, coef_temp_voc: -0.27 }
const placa = (modelo, esp, mais = {}) => Equipamento.create({ tipo: 'modulo', fabricante: 'Trina Solar', modelo, especificacoes: esp, ...mais })
const P1 = await placa('TSM-550AA', MOD); const P2 = await placa('TSM-550BB', MOD); await placa('TSM-550CC', MOD)
await placa('TSM-550DD', MOD, { ficha_aproximada: { modelo_da_ficha: 'x' } })
const G550 = { potencia_wp: 550, voc: 49.9, vmp: 41.96, isc: 14, imp: 13.11 }
const noGoogle = { ...deps, lista: async () => [], texto: async () => '', perguntar: async (p) => {
  const modelo = p.match(/modelo exato "([^"]+)"/)?.[1]
  if (!modelo) return { texto: '{"modelos":[]}', fontes: [] }
  vistas.push(modelo)
  return { texto: JSON.stringify({ modelo, valores: /BB/.test(modelo) ? { ...G550, isc: 14.8 } : /CC/.test(modelo) ? {} : G550 }), fontes: ['https://trina.com/a'] }
} }
vistas = []; r = await estudar({ deps: noGoogle }); s = await situacaoEstudo()
ok(r.feito.catalogo === 3 && !vistas.includes('TSM-550DD') && s.catalogo.confere === 1 && s.catalogo.diverge === 1 && s.catalogo.sem_confirmacao === 1 && s.catalogo.faltam === 0, `catálogo conferido; ficha aproximada fica fora (${JSON.stringify(s.catalogo)})`)
ok(s.divergem[0]?.nome === 'Trina Solar TSM-550BB' && /cadastro 14, Google 14,8/.test(s.divergem[0].diferencas[0]) && (await Equipamento.findById(P2._id).lean()).especificacoes.isc === 14, 'diferença: mostra os dois valores e não muda o cadastro')
vistas = []; await estudar({ deps: noGoogle })
ok(vistas.length === 0, 'catálogo já conferido não gasta busca')
await Equipamento.updateOne({ _id: P1._id }, { $set: { 'especificacoes.voc': 49.8 } }); await estudar({ deps: noGoogle })
ok(vistas.join() === 'TSM-550AA', 'cadastro mudou: confere só ele')

const { montarProposta, pendenciasDoCadastro } = await import('../safira/safira.js')
const { desfazerAutomatica } = await import('../../services/safiraAutomatico.js')
const comFalta = async (modelo, tirar, ficha = MOD, mais = {}) => {
  const esp = { ...MOD }; for (const k of tirar) delete esp[k]
  const eq = (await placa(modelo, { ...esp, ...mais })).toObject()
  const pr = montarProposta(eq, pendenciasDoCadastro(eq).lacunas, { especificacoes: ficha, origem: 'busca_web', url: 'https://trina.com/f.pdf', modelo_ficha: modelo, fabricante_ficha: 'Trina Solar' })
  return { eq, p: await SafiraProposta.create(pr) }
}
await SafiraProposta.deleteMany({})
const F1 = await comFalta('TSM-550EE', ['isc'])
const F2 = await comFalta('TSM-550BBF', ['isc'])
const F3 = await comFalta('TSM-550GG', ['isc'], MOD, { voc: 52 })
r = await estudar({ soFila: true, deps: noGoogle })
const e1 = await Equipamento.findById(F1.eq._id).lean()
ok(e1.especificacoes.isc === 14 && (await SafiraProposta.findById(F1.p._id).lean()).status === 'aprovada', `campo vazio confirmado: preenche (${JSON.stringify(r.feito)})`)
ok(!(await Equipamento.findById(F2.eq._id).lean()).especificacoes.isc && (await Equipamento.findById(F3.eq._id).lean()).especificacoes.voc === 52 && !(await Equipamento.findById(F3.eq._id).lean()).especificacoes.isc, 'Google diferente, ou proposta que troca valor existente: fica com a pessoa')
await desfazerAutomatica(F1.p._id, 'dono')
ok((await Equipamento.findById(F1.eq._id).lean()).especificacoes.isc === undefined, 'preenchimento dá para desfazer')
await SafiraProposta.deleteMany({}); await SafiraEstudo.deleteMany({}); await Equipamento.deleteMany({})
await cria('SG5.0RS-L', ESP(5, 22.7)); await cria('SG4.0RS-L', ESP(4, 18.2))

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
