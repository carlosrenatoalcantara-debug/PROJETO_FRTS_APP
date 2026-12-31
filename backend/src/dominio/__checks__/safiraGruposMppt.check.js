/**
 * safiraGruposMppt.check.js — aprovação da Safira com grupos de MPPT (2026-12-14).
 *
 *   node backend/src/dominio/__checks__/safiraGruposMppt.check.js
 */
import { compararComFicha, aplicarFicha } from '@fortesolar/fv-shared/equipamentos/comparacao-ficha'
import { valorRevisado, lacunasCobertas, valoresSuspeitos } from '../safira/safira.js'
import { normalizarEntradasPorMppt } from '../../equipamentos/inversores/index.js'
import { mapearEspecificacoes } from '../../ai/normalizarMulti.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const chaves = (linhas) => linhas.map((l) => l.campo.key)

// Caso do vídeo/print: SAJ R5-6K-S2 — duas linhas de strings, corrente só a maior.
const cadastro = { potencia_kw: 6, n_mppts: 2, entradas_por_mppt: [1, 1], strings_por_mppt: '1/1', corrente_max_por_mppt: 15, corrente_max_entrada: 30, tensao_max_entrada: 550 }
const fichaSemGrupos = { potencia_kw: 6, n_mppts: 2, strings_por_mppt: '2/1', corrente_max_por_mppt: 25, tensao_max_entrada: 550 }
const l1 = compararComFicha('inversor', cadastro, fichaSemGrupos)
ok(!chaves(l1).includes('strings_por_mppt'), 'linha duplicada "Strings por MPPT" não aparece mais')
const ent = l1.find((l) => l.campo.key === 'entradas_por_mppt')
ok(ent && ent.proposto === '2/1', 'strings da ficha seguem como entradas por MPPT (2/1)')

const grupos = [{ mppts: 1, strings_por_mppt: 2, corrente_max_mppt: 25, isc_max_mppt: 32 }, { mppts: 1, strings_por_mppt: 1, corrente_max_mppt: 12.5, isc_max_mppt: 16 }]
const fichaComGrupos = { ...fichaSemGrupos, corrente_isc_max: 32, grupos_mppt: grupos }
const l2 = compararComFicha('inversor', cadastro, fichaComGrupos)
const lg = l2.find((l) => l.campo.key === 'grupos_mppt')
ok(lg && lg.proposto === '1×2 25 A / Isc 32 A + 1×1 12,5 A / Isc 16 A', 'linha única dos grupos, em texto')
ok(!['n_mppts', 'entradas_por_mppt', 'corrente_max_por_mppt', 'corrente_isc_max', 'strings_por_mppt'].some((k) => chaves(l2).includes(k)), 'grupos substituem as 4 linhas antigas')
const ap = aplicarFicha(cadastro, l2.map((l) => ({ ...l, marcado: l.campo.key === 'grupos_mppt' })))
ok(Array.isArray(ap.especificacoes.grupos_mppt) && ap.especificacoes.grupos_mppt.length === 2, 'aprovar grava a lista (não o texto)')

// Revisão digitada pelo operador
ok(Array.isArray(valorRevisado('grupos_mppt', '1×2 25 A / Isc 32 A + 1×1 12,5 A / Isc 16 A')), 'revisão em texto vira lista')
ok(valorRevisado('grupos_mppt', 'bobagem') === null, 'revisão ilegível não grava')
// Tabela de MPPTs (2026-12-31): a tela manda a lista; inválida não grava.
const daTabela = valorRevisado('grupos_mppt', [{ mppts: 1, strings_por_mppt: 2, corrente_max_mppt: 25, isc_max_mppt: 32 }, { mppts: 1, strings_por_mppt: 1, corrente_max_mppt: 12.5, isc_max_mppt: null }])
ok(Array.isArray(daTabela) && daTabela.length === 2 && daTabela[1].isc_max_mppt === null, 'revisão da tabela vira lista; Isc vazio fica lacuna')
ok(valorRevisado('grupos_mppt', [{ mppts: 1, strings_por_mppt: null, corrente_max_mppt: 25, isc_max_mppt: 32 }]) === null, 'tabela sem strings não grava')
ok(valorRevisado('grupos_mppt', [{ mppts: 1, strings_por_mppt: 2, corrente_max_mppt: -5, isc_max_mppt: 32 }]) === null, 'corrente negativa não grava')

// Lacunas cobertas: grupos cobrem nº MPPT, entradas, corrente e Isc
const cob = lacunasCobertas({ obrigatorios: [], complementares: ['n_mppts', 'corrente_max_por_mppt'] }, [{ key: 'grupos_mppt', situacao: 'diverge' }])
ok(cob.includes('n_mppts') && cob.includes('corrente_max_por_mppt'), 'grupos contam como lacunas cobertas')

// Micro: sem linha de grupos
const micro = compararComFicha('inversor', { tipo_topologia: 'MICRO', entradas: 4 }, { tipo_topologia: 'MICRO', entradas: 4, grupos_mppt: grupos })
ok(!chaves(micro).includes('grupos_mppt'), 'micro não recebe grupos')

// Corrente total conferida pelos grupos (soma real)
const susp = valoresSuspeitos({ tipo: 'inversor', especificacoes: { n_mppts: 2, corrente_max_por_mppt: 25, corrente_max_entrada: 50, grupos_mppt: grupos } })
ok(susp.some((s) => s.campo === 'corrente_max_entrada' && /37,5/.test(s.motivo)), 'total 50 A > soma real 37,5 A é apontado')
const okTot = valoresSuspeitos({ tipo: 'inversor', especificacoes: { n_mppts: 2, corrente_max_por_mppt: 25, corrente_max_entrada: 37.5, grupos_mppt: grupos } })
ok(!okTot.some((s) => s.campo === 'corrente_max_entrada'), 'total = soma real não é apontado')

// MPPT sem corrente/Isc próprio → a Safira vai atrás (pendência)
const lac = valoresSuspeitos({ tipo: 'inversor', especificacoes: { n_mppts: 2, corrente_max_por_mppt: 30, grupos_mppt: [{ mppts: 1, strings_por_mppt: 2, corrente_max_mppt: 30, isc_max_mppt: 37.5 }, { mppts: 1, strings_por_mppt: 1, corrente_max_mppt: null, isc_max_mppt: null }] } })
const lg2 = lac.find((s) => s.campo === 'grupos_mppt')
ok(lg2 && /corrente máx\. do\(s\) MPPT 2/.test(lg2.motivo) && /Isc máx\. do\(s\) MPPT 2/.test(lg2.motivo), `MPPT 2 sem corrente/Isc vira pendência: ${lg2?.motivo}`)
const kehua = valoresSuspeitos({ tipo: 'inversor', especificacoes: { n_mppts: 2, corrente_max_por_mppt: 15, grupos_mppt: [{ mppts: 2, strings_por_mppt: 1, corrente_max_mppt: 15, isc_max_mppt: null }] } })
ok(kehua.some((s) => s.campo === 'grupos_mppt' && /Isc máx\. do\(s\) MPPT 1, 2/.test(s.motivo)), 'Kehua sem Isc vira pendência')
ok(!valoresSuspeitos({ tipo: 'inversor', especificacoes: { n_mppts: 2, grupos_mppt: grupos } }).some((s) => s.campo === 'grupos_mppt'), 'grupos completos: sem pendência')

// Leitor: mppts_detalhe → grupos_mppt
const esp = mapearEspecificacoes({ n_mppts: 2, mppts_detalhe: [{ strings: 2, corrente_max_a: 25, isc_max_a: 32 }, { strings: 1, corrente_max_a: 12.5, isc_max_a: 16 }] })
ok(Array.isArray(esp.grupos_mppt) && esp.grupos_mppt[1].corrente_max_mppt === 12.5, 'leitor grava grupos a partir do detalhe por MPPT')
ok(mapearEspecificacoes({ n_mppts: 3, mppts_detalhe: [{ strings: 2 }] }).grupos_mppt === undefined, 'detalhe incoerente é descartado')
ok(normalizarEntradasPorMppt({ n_mppts: 2, strings_por_mppt: '2/1' }).join('/') === '2/1', 'sanidade: 2/1')

console.log(falhas ? `\n${falhas} falha(s)` : '\nTodas as verificações passaram.')
process.exit(falhas ? 1 : 0)
