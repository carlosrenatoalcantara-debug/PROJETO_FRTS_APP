/**
 * placarLeitor.check.js — 2026-12-13 (etapa 4)
 *   node backend/src/dominio/__checks__/placarLeitor.check.js
 */
import { compararLeitura, resumirPlacar, montarDicas, chaveFabricante, esperadoDoCadastro, RESULTADO as R } from '../leitura/placar.js'
import { dicasLigadas, dicasParaLeitura } from '../../services/leitorAprendizado.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

ok(chaveFabricante('Trina Solar') === 'trina' && chaveFabricante('TRINA') === 'trina' && chaveFabricante('Trinasolar') === 'trina', 'fabricante: Trina Solar = TRINA = Trinasolar')
ok(chaveFabricante('Canadian Solar') === 'canadian' && chaveFabricante('') === '', 'fabricante: Canadian / vazio')

const esp = esperadoDoCadastro('inversor', { potencia_kw: 5, corrente_max_por_mppt: 16, entradas_por_mppt: '2/1', cor: 'azul', fases: null })
ok(Object.keys(esp).join() === 'potencia_kw,entradas_por_mppt,corrente_max_por_mppt', 'esperado: só campos do placar e presentes')

const cmp = compararLeitura('inversor', esp, { potencia_kw: '5.0', corrente_max_por_mppt: 32 })
const res = Object.fromEntries(cmp.map((c) => [c.key, c.resultado]))
ok(res.potencia_kw === R.ACERTO, '"5.0" = 5 (tolerância numérica)')
ok(res.corrente_max_por_mppt === R.ERRO && res.entradas_por_mppt === R.FALTOU, '32 ≠ 16 é erro; ausente é "faltou"')
ok(cmp.find((c) => c.key === 'corrente_max_por_mppt').label.length > 3, 'campo leva o rótulo legível')

const p = resumirPlacar([{ campos: cmp }, { estado: 'limite_gemini', campos: null }])
ok(p.lidos === 1 && p.nao_lidos === 1 && p.campos_avaliados === 3 && p.acerto_pct === 33.3, `resumo: não lido fica fora da % (${p.acerto_pct})`)
ok(p.por_campo.corrente_max_por_mppt.pct === 0 && p.por_campo.potencia_kw.pct === 100, 'resumo por campo')
ok(resumirPlacar([]).acerto_pct === null, 'sem casos: % nula, não 0')

const erros = [
  { modelo: 'SUN-5K-G05', key: 'corrente_max_por_mppt', label: 'Corrente por MPPT', lido: 32, esperado: 16 },
  { modelo: 'SUN-8K-G05', key: 'corrente_max_por_mppt', label: 'Corrente por MPPT', lido: 32, esperado: 16 },
  { modelo: 'SUN-8K-G05', key: 'n_mppts', label: 'MPPTs', lido: 4, esperado: 2 },
]
const d = montarDicas(erros, { excluirModelo: 'SUN-8K-G05' })
ok(d.includes('SUN-5K-G05') && !d.includes('SUN-8K-G05'), 'deixa-um-fora: o modelo medido não recebe as próprias correções')
ok(montarDicas(erros).split('\n').filter((l) => l.startsWith('- ')).length === 2, 'mesma correção em dois modelos entra uma vez')
ok(montarDicas([], {}) === '' && montarDicas([{ modelo: 'X', key: 'a', lido: null, esperado: 1 }]) === '', 'sem erro concreto: sem texto')
ok(/OUTROS modelos/.test(d) && /leia sempre o valor DESTE documento/.test(d), 'texto avisa que os valores são de outros modelos')

ok(dicasLigadas({}) === false && dicasLigadas({ LEITOR_DICAS: '1' }) === true, 'correções desligadas por padrão (LEITOR_DICAS=1 liga)')
ok(await dicasParaLeitura({ tipo: 'inversor', fabricante: 'Deye' }) === '', 'desligado: nem consulta o banco')
ok(await dicasParaLeitura({ tipo: 'carregador_ev', fabricante: 'Deye', ligado: true }) === '', 'tipo fora do placar: sem correções')

const { equivalente } = await import('../leitura/placar.js')
ok(equivalente('2,2,2,2,2,2', 2) && equivalente(2, '2/2') && !equivalente('2/1', 2) && !equivalente('2,3', '2,3,4'), 'lista de valores iguais = o valor; "2/1" ≠ 2')
ok(!equivalente('220/380', 220), '"220/380" não vira 220')

console.log(falhas ? `\nfalhas=${falhas}` : '\nfalhas=0')
process.exit(falhas ? 1 : 0)
