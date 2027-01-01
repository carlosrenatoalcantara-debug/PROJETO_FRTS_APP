/**
 * safiraBateria.check.js — 2027-01-01
 *   1. leitura: o que a IA devolve vira especificações com os nomes do esquema;
 *   2. contas da bateria acusam erro de leitura e não acusam ficha boa;
 *   3. cadastro com nomes antigos é lido igual, e a aprovação não deixa o nome velho;
 *   4. veredito em linguagem simples; nunca aprovada sozinha;
 *   5. banco: ficha enviada → proposta → cadastro; IA fora do ar não é "ficha errada";
 *   6. busca: página da Fotus e cache de PDF que traz inversor e bateria.
 *   node backend/src/dominio/__checks__/safiraBateria.check.js
 */
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { normalizarMulti } from '../../ai/normalizarMulti.js'
import { numeroDaFicha, quimicaDaFicha } from '../../ai/normalizarBateria.js'
import { AIOrchestrator } from '../../ai/AIOrchestrator.js'
import { valoresSuspeitos, pendenciasDoCadastro, montarProposta, escolherAlvos } from '../safira/safira.js'
import { vereditoDaProposta, contas } from '../safira/veredito.js'
import { podeSozinha } from '../safira/automatico.js'
import { liberacao } from '../leitura/medicaoSafira.js'
import { GABARITO } from '../leitura/gabaritoFichas.js'
import { fichasDoModelo } from '../../services/catalogoFotus.js'
import { cacheServeAoTipo } from '../../controllers/datasheetGeminiUnificado.js'
import { compararComFicha, aplicarFicha, lacunasDoEquipamento, mesmoValor } from '@fortesolar/fv-shared/equipamentos/comparacao-ficha'

let falhas = 0
const ok = (c, m) => { console.log(`${c ? '✓' : '✗ FALHOU'} ${m}`); if (!c) falhas++ }
const recusa = async (p, codigo) => { try { await p; return false } catch (e) { return e.codigo === codigo } }

// ─── 1. Leitura ──────────────────────────────────────────────────────────────
// Dyness DL5.0C, com os números escritos como na ficha.
const DL = { modelo_variante: 'DL5.0C', capacidade_kwh: '5,12 kWh', capacidade_util_kwh: 4.608, capacidade_ah: 100, tensao_nominal_v: '51,2 V', faixa_tensao_v: '44,8 V ~ 57,6 V', corrente_carga_max_a: 75, corrente_descarga_max_a: 100, profundidade_descarga_pct: '90%', ciclos_vida: '≥ 6000', peso_kg: 49.9, dimensoes: '558x545x150' }
const ler = (variantes, extra = {}) => normalizarMulti({ tipo: 'bateria', fabricante: 'Dyness', modelo: 'DL5.0C', variantes, cabecalho: {}, ...extra })
const [dl] = ler([DL], { cabecalho: { quimica: 'LiFePO₄(LFP)' } })
ok(dl.tipo === 'bateria' && dl.modelo === 'DL5.0C' && dl.especificacoes.capacidade_kwh === 5.12 && dl.especificacoes.tensao_nominal_v === 51.2 && dl.especificacoes.tensao_min_v === 44.8 && dl.especificacoes.tensao_max_v === 57.6 && dl.especificacoes.ciclos_vida === 6000 && dl.especificacoes.profundidade_descarga_pct === 90 && dl.especificacoes.quimica === 'LiFePO4', 'ficha real (Dyness DL5.0C) chega inteira')
const topo = ler([], { cabecalho: { capacidade_kwh: 5.12, capacidade_nominal_v: 51.2, corrente_maxima_descarga_a: 100, ciclos_vida_uteis: 6000, quimica: 'LFP' } })
ok(topo.length === 1 && topo[0].especificacoes.tensao_nominal_v === 51.2 && topo[0].especificacoes.corrente_descarga_max_a === 100, 'formato antigo (números no topo) também é lido')
const bos = ler([{ modelo_variante: 'BOS-W25', capacidade_kwh: 25.6, tensao_nominal_v: 256, capacidade_ah: 100 }, { modelo_variante: 'BOS-W40', capacidade_kwh: 40.96, tensao_nominal_v: 409.6, capacidade_ah: 100 }, { modelo_variante: 'BOS-W40', capacidade_kwh: 1 }, { capacidade_kwh: 9 }], { cabecalho: { capacidade_kwh: 5.12, corrente_carga_max_a: 50, quimica: 'LiFePO4' } })
ok(bos.length === 2 && bos[1].especificacoes.capacidade_kwh === 40.96 && bos[1].especificacoes.corrente_carga_max_a === undefined && bos[1].especificacoes.quimica === 'LiFePO4', 'vários modelos: um item cada, sem repetir e sem herdar capacidade ou corrente do topo')
ok(ler([{ modelo_variante: 'W5-E6', capacidade_kwh: 5120, tensao_nominal_v: 51.2, capacidade_ah: 100 }])[0].especificacoes.capacidade_kwh === 5.12, '5120 Wh lido como kWh é corrigido pela conta V × Ah')
ok(ler([{ modelo_variante: 'SUN-50K-SG01HP3', potencia_kw: 50, n_mppts: 4 }]).length === 0, 'PDF lido pelo inversor: não inventa bateria')
ok(numeroDaFicha('6.000', { contagem: true }) === 6000 && numeroDaFicha('4.608 kWh') === 4.608 && numeroDaFicha('5120 Wh') === 5.12 && numeroDaFicha('44,8 ~ 57,6') === null && numeroDaFicha('120A (30s)') === null && numeroDaFicha(0) === null && numeroDaFicha(Infinity) === null && numeroDaFicha(null) === null, 'número duvidoso vira ausente')
ok(quimicaDaFicha('Fosfato de Ferro e Lítio (LFP)') === 'LiFePO4' && quimicaDaFicha('NMC') === 'Li-NMC' && quimicaDaFicha('Lead-acid') === 'Chumbo-Ácido' && quimicaDaFicha('') === null, 'química com um nome só')
const orq = Object.create(AIOrchestrator.prototype)
orq.extrair = async () => ({ ok: true, provider: 'gemini', tentativas: [], dados: { fabricante: 'Deye', modelo: 'X', tipo: 'inversor', _meta: { variantesRaw: [{ modelo_variante: 'SUN-50K', potencia_nominal_kw: 50 }] } } })
const troca = await orq.extrairMulti({ tipoEsperado: 'bateria' })
ok(!troca.ok && troca.total === 0, 'leitor respondeu pelo inversor do mesmo PDF: não vira bateria')

// ─── 2. Contas ───────────────────────────────────────────────────────────────
const sus = (esp) => valoresSuspeitos({ tipo: 'bateria', modelo: 'X', especificacoes: esp }).map((x) => x.campo)
const E = dl.especificacoes
ok(GABARITO.filter((g) => g.tipo === 'bateria').length === 6 && GABARITO.filter((g) => g.tipo === 'bateria').every((g) => !sus(g.valores).length), '6 fichas reais: nenhuma acusada à toa')
ok(!sus({ capacidade_kwh: 5.12, tensao_nominal_v: 48, capacidade_ah: 100 }).length, '48 V comercial com 5,12 kWh passa')
ok(sus({ ...E, capacidade_kwh: 10.24 }).join() === 'capacidade_kwh', 'energia que não bate com V × Ah')
ok(sus({ capacidade_kwh: 5120 }).join() === 'capacidade_kwh' && sus({ ...E, capacidade_util_kwh: 6 }).join() === 'capacidade_util_kwh', 'Wh no campo de kWh; útil maior que a total')
ok(sus({ tensao_min_v: 57, tensao_max_v: 44 }).join() === 'tensao_min_v' && sus({ ...E, tensao_nominal_v: 60, capacidade_kwh: 6 }).join() === 'tensao_nominal_v', 'faixa invertida; nominal fora da faixa')
ok(sus({ ...E, profundidade_descarga_pct: 9 }).join() === 'profundidade_descarga_pct' && sus({ ...E, potencia_descarga_max_kw: 51.2 }).join() === 'potencia_descarga_max_kw' && !sus({ ...E, potencia_descarga_max_kw: 5.12 }).length, 'profundidade de 9 %; potência que não cabe na corrente')
ok(!sus({}).length && !sus({ capacidade_kwh: null, tensao_nominal_v: '', capacidade_ah: 'abc' }).length, 'vazio ou texto não derruba nem acusa')
ok(sus({ voltagem: 51.2, capacidade_ah: 100, capacidade_kwh: 10 }).join() === 'capacidade_kwh', 'nome antigo (voltagem) entra na conta')

// ─── 3. Nomes antigos ────────────────────────────────────────────────────────
const antigo = { capacidade_kwh: 5.12, voltagem: 51.2, tipo_quimica: 'LiFePO4', poder_ciclos: 5000, dod: 90 }
ok(!lacunasDoEquipamento('bateria', antigo).complementares.includes('tensao_nominal_v'), 'voltagem antiga não conta como lacuna')
const linhas = compararComFicha('bateria', antigo, E)
const sit = Object.fromEntries(linhas.map((l) => [l.campo.key, l.situacao]))
ok(sit.tensao_nominal_v === 'confere' && sit.profundidade_descarga_pct === 'confere' && sit.ciclos_vida === 'diverge' && sit.corrente_carga_max_a === 'novo', 'compara com o nome antigo')
const ap = aplicarFicha(antigo, linhas.map((l) => ({ ...l, marcado: l.campo.key === 'ciclos_vida' })), {}).especificacoes
ok(ap.ciclos_vida === 6000 && !('poder_ciclos' in ap) && ap.voltagem === 51.2, 'aprovado entra com o nome novo e tira o velho')
const lynx = { _id: 'l', tipo: 'bateria', fabricante: 'GoodWe', modelo: 'LX A5.0-30', especificacoes: { capacidade_kwh: 5.12, tensao_min_v: 43.2, tensao_max_v: 58.24, corrente_carga_max_a: 90, corrente_descarga_max_a: 150, profundidade_descarga_pct: 100, ciclos_vida: 6000 } }
ok(!pendenciasDoCadastro(lynx).lacunas.complementares.length && !escolherAlvos([lynx]).length, 'faixa declarada dispensa a nominal: não fica pesquisando para sempre')
ok(escolherAlvos([{ ...lynx, especificacoes: { capacidade_kwh: 5.12 } }]).length === 1, 'bateria incompleta entra na fila da Safira')

// ─── 4. Veredito ─────────────────────────────────────────────────────────────
const fonte = { origem: 'busca_web', url: 'https://x.com/a.pdf', modelo_ficha: 'DL5.0C', fabricante_ficha: 'Dyness' }
const eq = (especificacoes) => ({ _id: new mongoose.Types.ObjectId(), tipo: 'bateria', fabricante: 'Dyness', modelo: 'DL5.0C', especificacoes })
const prop = (esp, lido = E) => { const q = eq(esp); return { ...montarProposta(q, pendenciasDoCadastro(q).lacunas, { ...fonte, especificacoes: lido }), alertas: [] } }
const so = vereditoDaProposta(prop({}))
ok(so.nivel === 'amarelo' && so.pergunta.itens.some((x) => /capacidade: 5,12 kWh/.test(x)) && so.pergunta.itens.some((x) => /51,2 V/.test(x)), `uma fonte só: pede para ler na etiqueta (${so.pergunta?.itens.join(' | ')})`)
const verde = prop({ capacidade_kwh: 5.12, tensao_nominal_v: 51.2, capacidade_ah: 100 })
ok(vereditoDaProposta(verde).nivel === 'verde', 'cadastro e ficha concordam: verde')
const errada = vereditoDaProposta(prop({}, { ...E, capacidade_kwh: 10.24 }))
ok(errada.nivel === 'vermelho' && /contas da ficha não fecham \(capacidade\)/.test(errada.porque.join()), 'conta não fecha: vermelho')
// `aprovar` são chaves internas, não aparecem na tela.
const textos = JSON.stringify([so, vereditoDaProposta(verde), errada, vereditoDaProposta(prop({ capacidade_kwh: 5.12, tensao_nominal_v: 48 }))].map((v) => ({ ...v, aprovar: null })))
ok(!/placa|inversor do|MPPT|undefined|NaN|_/.test(textos.replace(/https?:\S+/g, '')), 'texto simples, sem falar de placa nem nome de campo')
ok(contas('bateria', { capacidade_kwh: 5.12 }, 'X').completo === false && contas('bateria', E, 'X').completo === true, 'ficha incompleta não conta como conferida')
ok(!liberacao('bateria', { status: 'concluida', amostra: false, em: new Date(), resumo: { bateria: { lidas_pela_ia: 50, erros_silenciosos: 0 } } }).liberado, 'bateria nunca é liberada para aprovação automática')
ok(podeSozinha({ ...verde, veredito: vereditoDaProposta(verde) }, eq({ capacidade_kwh: 5.12, tensao_nominal_v: 51.2, capacidade_ah: 100 }), mesmoValor) === true, '(a trava é a liberação, não o veredito)')

// ─── 6. Busca e cache ────────────────────────────────────────────────────────
const lista = [{ marca: 'DEYE', titulo: 'BATERIA DE LITIO SE-F5-51.2V-100AH - 950001001', url: 'u1' }, { marca: 'DYNESS', titulo: 'BATERIA DE LITIO DL5.0C - 950001009', url: 'u2' }, { marca: 'ENOLT', titulo: 'BATERIA DE LITIO W5-E6 - 950001011', url: 'u3' }]
const acha = (fabricante, modelo, tipo = 'bateria') => fichasDoModelo(lista, { fabricante, modelo, tipo }).certas.join()
ok(acha('Deye', 'SE-F5') === 'u1' && acha('Dyness', 'DL5.0C') === 'u2' && acha('Enolt', 'W5-E6') === 'u3' && acha('Dyness', 'SE-F5') === '' && acha('Deye', 'SE-F5', 'inversor') === '', 'acha a bateria na página da Fotus, só na marca certa')
const env = (tipo, variantes) => ({ tipoDocumento: tipo, dados: { tipo, ...(variantes ? { variantes } : {}) } })
ok(!cacheServeAoTipo(env('inversor', []), 'bateria') && !cacheServeAoTipo(env('bateria', []), 'inversor') && !cacheServeAoTipo(env('bateria'), 'bateria') && cacheServeAoTipo(env('bateria', []), 'bateria') && cacheServeAoTipo(env('inversor', []), 'inversor') && cacheServeAoTipo(env('modulo', []), 'modulo'), 'leitura guardada de inversor não volta como bateria; a antiga sem modelos é relida')

// ─── 5. Banco ────────────────────────────────────────────────────────────────
const mongod = await MongoMemoryServer.create()
await mongoose.connect(mongod.getUri())
const { propostasPorFicha, aprovarProposta, listarPropostas } = await import('../../services/safiraService.js')
const { aprovarVerdes } = await import('../../services/safiraAutomatico.js')
const { Equipamento } = await import('../../models/Equipamento.js')
const { SafiraProposta, SafiraConfig } = await import('../../models/Safira.js')
const pdf = Buffer.from('%PDF-1.4 x')
const extrair = async () => ({ r: { itens: [dl] }, texto: '' })
const { propostas: [nova] } = await propostasPorFicha({ buffer: pdf, arquivo: 'dl.pdf', tipo: 'bateria', deps: { extrair } })
ok(nova.tipo === 'bateria' && nova.novo === true && nova.status === 'pendente' && nova.campos.some((c) => c.key === 'corrente_descarga_max_a'), 'ficha enviada vira proposta de bateria nova')
ok((await listarPropostas({})).find((p) => String(p._id) === String(nova._id))?.veredito?.nivel === 'amarelo', 'listada com veredito')
const r = await aprovarProposta(nova._id, nova.campos.map((c) => c.key), 'teste')
const salvo = await Equipamento.findById(r.equipamento_id).lean()
ok(r.criado && salvo.tipo === 'bateria' && salvo.especificacoes.capacidade_kwh === 5.12 && salvo.especificacoes.corrente_carga_max_a === 75 && salvo.especificacoes.quimica === 'LiFePO4' && salvo.utilizavel_em_projeto === true, 'aprovada: no catálogo e pronta para usar')
ok(!pendenciasDoCadastro(salvo).lacunas.suspeitos.length, `cadastro novo não volta como pendência ${JSON.stringify(pendenciasDoCadastro(salvo).lacunas)}`)
const { propostas: [dnv] } = await propostasPorFicha({ buffer: pdf, tipo: 'bateria', deps: { extrair } })
ok(!dnv.novo && dnv.status === 'sem_novidade' && await Equipamento.countDocuments({ tipo: 'bateria' }) === 1, 'mesma ficha de novo: não duplica')
ok(await recusa(propostasPorFicha({ buffer: pdf, tipo: 'bateria', deps: { extrair: async () => ({ r: { itens: [], estado: 'limite_gemini' } }) } }), 'LEITURA_INDISPONIVEL'), 'IA sem cota: diz para tentar depois')
ok(await recusa(propostasPorFicha({ buffer: pdf, tipo: 'bateria', deps: { extrair: async () => ({ r: { itens: [], estado: 'sem_modelos' } }) } }), 'EXTRACAO_VAZIA') && await recusa(propostasPorFicha({ buffer: pdf, tipo: 'estrutura' }), 'TIPO_INVALIDO'), 'sem modelo e tipo desconhecido são recusados')
await SafiraConfig.updateOne({ _id: 'safira' }, { $set: { aprovar_sozinha: true } }, { upsert: true })
await Equipamento.updateOne({ _id: salvo._id }, { $unset: { 'especificacoes.corrente_carga_max_a': '' } })
await propostasPorFicha({ buffer: pdf, tipo: 'bateria', deps: { extrair } })
const sim = { liberado: true, motivo: '' }
const { liberacoes } = await import('../../services/safiraMedicao.js')
ok((await liberacoes()).bateria === undefined && !(await aprovarVerdes({ deps: { liberacoes: async () => ({ modulo: sim, inversor: sim }) } })).length && await SafiraProposta.countDocuments({ tipo: 'bateria', status: 'pendente' }) === 1, 'com tudo ligado, a bateria ainda espera a pessoa')
await mongoose.disconnect(); await mongod.stop()

console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo')
process.exit(falhas ? 1 : 0)
