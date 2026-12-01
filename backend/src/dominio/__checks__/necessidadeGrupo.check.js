/**
 * necessidadeGrupo.check.js — a necessidade do cliente é do grupo de opções
 * (2026-12-01).
 *
 *   1. o que é do grupo (consumo, HSP, perdas, potência necessária) é separado
 *      do que é do kit (módulos mínimos, área, strings);
 *   2. o resumo do kit usa a placa ESCOLHIDA, não a potência necessária;
 *   3. gravar dimensionamento/localização replica nas irmãs, nunca nas
 *      congeladas;
 *   4. a cotação da necessidade só é replicada quando a tela pede.
 *
 *   node backend/src/dominio/__checks__/necessidadeGrupo.check.js
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  dimensionamentoDoGrupo, localizacaoDoGrupo, resumoEnergeticoDoKit, CAMPOS_DIM_DA_OPCAO,
} from '../necessidade/index.js'

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const ler = (rel) => readFileSync(path.resolve(AQUI, '../..', rel), 'utf8')
let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const secao = (t) => console.log(`\n══ ${t}`)

secao('1 · Grupo × kit')
{
  const dim = { potencia_kwp: 8.1, geracao_mensal_kwh: 1038.83, performance_ratio: 0.77,
    num_paineis: 15, area_total_m2: 50.4, num_strings: null, num_inversores: null }
  const g = dimensionamentoDoGrupo(dim)
  ok(g.potencia_kwp === 8.1 && g.geracao_mensal_kwh === 1038.83 && g.performance_ratio === 0.77,
    'potência, geração e eficiência são do grupo')
  ok(CAMPOS_DIM_DA_OPCAO.every((k) => !(k in g)), 'módulos mínimos, área, strings e inversores ficam na opção')
  const l = localizacaoDoGrupo({ latitude: -5.8, longitude: -35.2, irradiancia_kwh_kwp_dia: 5.8,
    fonte_irradiancia: 'inpe_labren', telhado_qualquer: 'x' })
  ok(l.irradiancia_kwh_kwp_dia === 5.8 && l.fonte_irradiancia === 'inpe_labren' && l.latitude === -5.8,
    'HSP, fonte e coordenadas são do lugar')
  ok(!('telhado_qualquer' in l), 'campo fora da lista não viaja')
  ok(Object.keys(dimensionamentoDoGrupo(null)).length === 0, 'sem dados, nada')
}

secao('2 · Resumo do kit pela placa escolhida')
{
  const dim = { potencia_kwp: 8.1, geracao_mensal_kwh: 1038.83 }
  const r1 = resumoEnergeticoDoKit({ modulos: [{ quantidade: 16, potencia_w: 575 }], dimensionamento: dim })
  ok(r1.potencia_kwp === 9.2, `16 × 575 W = 9,2 kWp (${r1.potencia_kwp})`)
  ok(r1.geracao_mensal_kwh === Math.round(9.2 * 1038.83 / 8.1), `geração pela produtividade da necessidade (${r1.geracao_mensal_kwh})`)
  ok(r1.atendimento_pct === 114 && r1.necessidade_kwp === 8.1, `atende 114 % da potência necessária (${r1.atendimento_pct})`)
  const r3 = resumoEnergeticoDoKit({ modulos: [{ quantidade: 16, potencia_w: 580 }], dimensionamento: dim })
  ok(r3.potencia_kwp === 9.28, '16 × 580 W = 9,28 kWp')
  const misto = resumoEnergeticoDoKit({ modulos: [{ quantidade: 8, potencia_w: 575 }, { quantidade: 8, potencia_w: 580 }] })
  ok(misto.potencia_kwp === 9.24 && misto.geracao_mensal_kwh === null && misto.atendimento_pct === null,
    'dois modelos somam; sem necessidade, geração e atendimento ficam nulos')
  ok(resumoEnergeticoDoKit({ modulos: [{ quantidade: 16, potencia_w: null }], dimensionamento: dim }).potencia_kwp === null,
    'placa sem potência: não estima')
  ok(resumoEnergeticoDoKit({ modulos: [], dimensionamento: dim }).potencia_kwp === null, 'sem kit: nulo')
}

secao('3 · Replicação nas irmãs')
{
  const svc = ler('services/NecessidadeDoGrupoService.js')
  ok(svc.includes('resolverCongelamento') && /c\.congelado \? congeladas : editaveis/.test(svc),
    'opção congelada não é alterada — volta em `congeladas`')
  ok(svc.includes("_id: { $ne: projeto._id }") && svc.includes("excluido: { $ne: true }"),
    'só as irmãs, nunca a própria nem as excluídas')
  ok(svc.includes('dimensionamentoDoGrupo(dados)') && svc.includes('localizacaoDoGrupo(dados)'),
    'replica só a parte do grupo')
  const ctrl = ler('controllers/projetosFVController.js')
  ok(/etapa === 'dimensionamento' \|\| etapa === 'localizacao'[\s\S]{0,200}NecessidadeDoGrupoService\.propagarEtapa/.test(ctrl),
    'salvar dimensionamento/localização replica')
  ok(ctrl.includes('kit: resumoEnergeticoDoKit('), 'listagem de opções traz o resumo do kit')
  const ag = ler('controllers/agregadosFvController.js')
  ok(/necessidade_do_grupo === true[\s\S]{0,120}propagarCotacao/.test(ag),
    'cotação só replica quando marcada como necessidade do grupo')
}

console.log(falhas === 0 ? '\nOK — necessidade do grupo, kit da opção.' : `\n${falhas} FALHA(S).`)
process.exit(falhas === 0 ? 0 : 1)
