/**
 * temperaturaDoLocal.check.js — 2026-12-15
 *
 * Decisão do RT: o cálculo elétrico usa a temperatura do HISTÓRICO do local
 * (fonte escolhida no projeto: INPE ou NASA); a tabela por UF é só fallback.
 *   1. `temperaturasDeProjeto`: envoltória — vale o mais severo entre o
 *      histórico do local e a tabela UF (decisão do RT: mais segura);
 *      inválido/ausente → UF;
 *   2. unifilar string: Voc máx muda com a Tmín do local;
 *   3. memorial de cálculo diz a origem (histórico × tabela UF).
 *
 *   node backend/src/dominio/__checks__/temperaturaDoLocal.check.js
 */
import { temperaturasDeProjeto } from '@fortesolar/fv-shared/engenharia/normativa'
import { gerarUnifilarDoProjeto } from '../unifilar/index.js'
import { temperaturasDoProjeto } from '../unifilar/adaptarProjeto.js'
import { montarMemorialCalculo } from '../memorial/memorialCalculo.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

// 1 · precedência
ok(temperaturasDeProjeto('RN', { tmin: 16, tmax: 36, fonte: 'nasa_power' }).tmin === 16, 'histórico do local (16 °C) manda sobre a UF')
ok(temperaturasDeProjeto('RN', null).tmin === 18 && temperaturasDeProjeto('RN', null).origem === 'uf', 'sem histórico: tabela da UF (RN 18 °C)')
ok(temperaturasDeProjeto('RN', { tmin: 40, tmax: 36 }).origem === 'uf', 'Tmín ≥ Tmáx: ignorado → UF')
ok(temperaturasDeProjeto('RN', { tmin: 'x', tmax: 36 }).origem === 'uf', 'Tmín não numérica: ignorada → UF')
ok(temperaturasDeProjeto('RN', { tmin: -80, tmax: 36 }).origem === 'uf', 'Tmín fora de faixa física: ignorada → UF')
const tUF = temperaturasDeProjeto('RN', null)
const brando = temperaturasDeProjeto('RN', { tmin: 22, tmax: tUF.tmax - 4, fonte: 'nasa_power' })
ok(brando.tmin === tUF.tmin && brando.tmin_origem === 'uf' && brando.historico.tmin === 22, `histórico mais brando (22 °C): vale a UF ${tUF.tmin} °C`)
ok(brando.tmax === tUF.tmax && brando.tmax_origem === 'uf', `Tmáx local menor que a UF: vale a UF ${tUF.tmax} °C`)
const severo = temperaturasDeProjeto('RN', { tmin: 16, tmax: tUF.tmax + 3 })
ok(severo.tmin_origem === 'local' && severo.tmax === tUF.tmax + 3 && severo.tmax_origem === 'local', 'histórico mais severo nos dois extremos: vale o local')

// 2 · unifilar
const FICHA = { voc: 45.3, vmpp: 37.9, isc: 18.26, coef_temp_voc: -0.25 }
const base = {
  nome: 'P',
  equipamentos: { paineis: [{ equipamento_id: 'm1', marca: 'Z', modelo: 'M', potencia_w: 650, quantidade: 20, ...FICHA }],
    inversor: { equipamento_id: 'i1', marca: 'S', modelo: 'X', potencia_kw: 10, tipo: 'string', quantidade: 1, corrente_ac_saida: 45.5 } },
  arranjos: [{ tipo: 'principal' }],
  engenharia_eletrica: { arranjo: { mppts: [
    { mppt: 1, strings_paralelo: 2, modulos_por_string: 5, total_modulos: 10 },
    { mppt: 2, strings_paralelo: 2, modulos_por_string: 5, total_modulos: 10 },
  ] } },
  dimensionamento: { num_paineis: 20 },
  fatura_extracao: { tipo_ligacao: 'Monofásico', tensao_v: 220 },
  localizacao: { estado: 'RN', uf: 'RN' },
}
const INV = { _id: 'i1', tipo: 'inversor', especificacoes: { corrente_isc_max: 40, tensao_max_entrada: 600, tensao_mppt_min: 120, tensao_mppt_max: 550, corrente_ac_saida: 45.5 } }
const gerar = (p) => gerarUnifilarDoProjeto(p, { inversoresCatalogo: { i1: INV } })
const uUF = gerar(base)
const projLocal = { ...base, localizacao: { ...base.localizacao, temperatura_min_historica_c: 10, temperatura_max_historica_c: 36, fonte_climatica: 'nasa_power' } }
ok(temperaturasDoProjeto(projLocal)?.tmin === 10 && temperaturasDoProjeto(base) === null, 'adapter lê o histórico gravado no projeto; sem ele, null')
const uLoc = gerar(projLocal)
ok(uUF.modelo.temperatura.origem === 'uf' && uUF.modelo.temperatura.tmin === 18, `sem histórico: Tmín 18 °C (UF) — ${uUF.modelo.temperatura.tmin}`)
ok(uLoc.modelo.temperatura.origem === 'local' && uLoc.modelo.temperatura.tmin === 10 && uLoc.modelo.temperatura.fonte === 'nasa_power', 'com histórico: Tmín 10 °C da NASA')
ok(uLoc.especificacoes.voc_max_v > uUF.especificacoes.voc_max_v, `Voc máx sobe no frio do local: ${uUF.especificacoes.voc_max_v} → ${uLoc.especificacoes.voc_max_v} V`)

// 3 · memorial
const nota = (u) => (montarMemorialCalculo({ projeto: base, unifilar: u }).premissas ?? []).find((l) => l.rotulo === 'Temperatura mínima de projeto')?.nota
ok(/Histórico do local \(NASA POWER\)/.test(nota(uLoc) ?? ''), `memorial: "${nota(uLoc)}"`)
ok(/Tabela por UF \(RN\)/.test(nota(uUF) ?? ''), `memorial: "${nota(uUF)}"`)
const uBrando = gerar({ ...base, localizacao: { ...base.localizacao, temperatura_min_historica_c: 22, temperatura_max_historica_c: 30, fonte_climatica: 'nasa_power' } })
ok(uBrando.modelo.temperatura.tmin === 18 && uBrando.especificacoes.voc_max_v === uUF.especificacoes.voc_max_v, 'histórico brando não reduz o Voc máx da UF')
ok(/mais severa que o histórico do local \(NASA POWER\) \(22 °C\)/.test(nota(uBrando) ?? ''), `memorial: "${nota(uBrando)}"`)

console.log(falhas ? `\n${falhas} falha(s)` : '\nTodos os checks passaram')
process.exit(falhas ? 1 : 0)
