/**
 * leituraEstados.check.js — 2026-12-13
 * Falha de leitura nunca vira "ficha não encontrada"; a fila do Gemini
 * serializa as leituras e uma falha não trava as seguintes.
 *   node backend/src/dominio/__checks__/leituraEstados.check.js
 */
import { ESTADO_LEITURA as E, estadoDaLeitura, mensagemDoEstado, ESTADOS_TEMPORARIOS } from '../leitura/estadoLeitura.js'
import { naFilaGemini, ehErroDeCota, esperaPedidaMs } from '../../ai/filaGemini.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const t = (provider, ok_, motivo, pulado) => ({ provider, ok: ok_, motivo, pulado })
const texto = 'x'.repeat(500)

ok(estadoDaLeitura({ ok: true, total: 2 }, texto) === E.OK, 'leu 2 modelos → ok')
ok(estadoDaLeitura({ ok: false, tentativas: [t('gemini', false, 'COTA_GEMINI: tente em 37s'), t('internal', true)] }, texto) === E.COTA, 'Gemini 429 → limite_gemini')
ok(estadoDaLeitura({ ok: false, tentativas: [t('gemini', false, '429 RESOURCE_EXHAUSTED')] }, texto) === E.COTA, '429 cru também é cota')
ok(estadoDaLeitura({ ok: false, tentativas: [t('gemini', false, 'INTERPRETACAO: JSON inválido')] }, texto) === E.INTERPRETACAO, 'JSON inválido → falha_interpretacao')
ok(estadoDaLeitura({ ok: false, tentativas: [t('claude', false, 'credit balance is too low')] }, texto) === E.IA_INDISPONIVEL, 'IA fora do ar com texto → ia_indisponivel')
ok(estadoDaLeitura({ ok: false, tentativas: [t('claude', false, 'credit balance is too low')] }, '') === E.ILEGIVEL, 'PDF scan sem IA → ilegivel')
ok(estadoDaLeitura({ ok: false, tentativas: [t('gemini', true)] }, texto) === E.SEM_MODELOS, 'IA leu mas sem modelo → sem_modelos')
ok(estadoDaLeitura({ ok: false, tentativas: [t('openai', false, 'sem chave', true)] }, texto) === E.SEM_MODELOS, 'provedor pulado não conta como falha de IA')
ok(Object.values(E).every((e) => mensagemDoEstado(e).length > 10), 'todo estado tem mensagem em português')
ok(ESTADOS_TEMPORARIOS.has(E.COTA) && !ESTADOS_TEMPORARIOS.has(E.SEM_MODELOS), 'cota é temporária; sem_modelos não')

ok(ehErroDeCota(new Error('[429 Too Many Requests] quota')) && !ehErroDeCota(new Error('404 not found')), 'ehErroDeCota separa 429 de 404')
ok(esperaPedidaMs(new Error('Please retry in 37.5s')) === 38500, 'espera pedida "retry in 37.5s" → 38,5 s (com folga)')
ok(esperaPedidaMs({ message: 'x', errorDetails: [{ retryDelay: '12s' }] }) === 13000, 'retryDelay estruturado')
ok(esperaPedidaMs(new Error('falhou')) === null, 'sem pedido de espera → null')

// fila: serial, com intervalo, e erro não trava a seguinte
const marcas = []
const tarefa = (n, falha) => async () => { marcas.push([n, 'ini', Date.now()]); await new Promise((r) => setTimeout(r, 30)); marcas.push([n, 'fim', Date.now()]); if (falha) throw new Error('boom'); return n }
const t0 = Date.now()
const rs = await Promise.allSettled([naFilaGemini(tarefa(1), { intervaloMs: 80 }), naFilaGemini(tarefa(2, true), { intervaloMs: 80 }), naFilaGemini(tarefa(3), { intervaloMs: 80 })])
const ini = (n) => marcas.find((m) => m[0] === n && m[1] === 'ini')[2]
const fim = (n) => marcas.find((m) => m[0] === n && m[1] === 'fim')[2]
ok(ini(2) >= fim(1) && ini(3) >= fim(2), 'fila: uma de cada vez')
ok(ini(2) - fim(1) >= 70 && ini(3) - fim(2) >= 70, 'fila: respeita o intervalo mínimo')
ok(rs[0].value === 1 && rs[1].status === 'rejected' && rs[2].value === 3, 'fila: erro da 2ª não trava a 3ª')
ok(Date.now() - t0 < 2000, 'fila: não fica presa')

// módulo: IA repete o nome da família em todas as potências → não descarta 5 de 6
const { normalizarModulo } = await import('../../ai/normalizarMulti.js')
const trina = normalizarModulo({ fabricante: 'Trina', modelo: 'TSM-NEG21C.20', variantes: [715, 720, 725, 730, 735, 740].map((p) => ({ modelo_variante: 'TSM-NEG21C.20', potencia_w: p })) })
ok(trina.length === 6 && trina[0].modelo === 'TSM-NEG21C.20 715W', `6 potências com o mesmo nome viram 6 itens (${trina.length})`)
const proprios = normalizarModulo({ fabricante: 'Trina', modelo: 'X', variantes: [610, 615].map((p) => ({ modelo_variante: `TSM-${p}NEG21C.20`, potencia_w: p })) })
ok(proprios.map((i) => i.modelo).join() === 'TSM-610NEG21C.20,TSM-615NEG21C.20', 'nome próprio por coluna continua valendo')
const { semPotencia } = await import('../../services/fichaFabricanteService.js')
ok(semPotencia('CS7N-665MB-AG') === semPotencia('CS7N-MB-AG') && semPotencia('TSM-700NEG21C.20') === 'TSMNEG21C20', 'modelo sem a potência casa com a ficha da família')

console.log(falhas ? `\nfalhas=${falhas}` : '\nfalhas=0')
process.exit(falhas ? 1 : 0)
