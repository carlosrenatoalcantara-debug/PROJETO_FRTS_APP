/**
 * liberacaoObra.check.js — 2026-12-08
 *
 * Liberação = contrato assinado: a fase "obra" (compra e obra) só abre com a
 * Baseline íntegra E o contrato vigente assinado. Engenharia e homologação
 * seguem abrindo só com a Baseline. As rotas de obra chamam o gate no servidor.
 *
 *   node backend/src/dominio/__checks__/liberacaoObra.check.js
 */
import path from 'node:path'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { avaliarGate, exigirBaseline, FASES_GATE, FASES_BIFURCACAO, MOTIVOS_GATE, ErroGate } from '../gate/index.js'
import { calcularHash } from '../baseline/congelarOrcamento.js'

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..')
let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const ler = (rel) => readFileSync(path.resolve(RAIZ, rel), 'utf8')

const CONTEUDO = { orcamento: { itens: [] }, condicoes: {} }
const BL = { conteudo: CONTEUDO, hash: calcularHash(CONTEUDO) }

ok(FASES_GATE.includes('obra') && FASES_BIFURCACAO.length === 2 && !FASES_BIFURCACAO.includes('obra'), 'obra é fase do gate, fora da bifurcação')

ok(avaliarGate({ fase: 'obra', baseline: null, contrato: { situacao: 'assinado' } }).motivo === MOTIVOS_GATE.SEM_BASELINE, 'sem Baseline: obra bloqueada mesmo com contrato assinado')
ok(avaliarGate({ fase: 'obra', baseline: BL }).motivo === MOTIVOS_GATE.SEM_CONTRATO, 'sem contrato: SEM_CONTRATO')
for (const s of ['gerado', 'enviado']) {
  const r = avaliarGate({ fase: 'obra', baseline: BL, contrato: { numero: 2, situacao: s } })
  ok(!r.liberado && r.motivo === MOTIVOS_GATE.CONTRATO_NAO_ASSINADO && r.mensagem.includes('nº 2'), `contrato ${s}: CONTRATO_NAO_ASSINADO`)
}
ok(avaliarGate({ fase: 'obra', baseline: BL, contrato: { situacao: 'assinado' } }).liberado === true, 'contrato assinado + Baseline: obra liberada')
ok(avaliarGate({ fase: 'obra', baseline: { ...BL, hash: 'x' }, contrato: { situacao: 'assinado' } }).motivo === MOTIVOS_GATE.BASELINE_CORROMPIDA, 'Baseline adulterada vence o contrato')
ok(avaliarGate({ fase: 'engenharia', baseline: BL }).liberado && avaliarGate({ fase: 'homologacao', baseline: BL }).liberado, 'engenharia/homologação não dependem do contrato')

let e = null
try { exigirBaseline({ fase: 'obra', baseline: BL, contrato: { situacao: 'enviado' } }) } catch (x) { e = x }
ok(e instanceof ErroGate && e.status === 409 && e.codigo === 'CONTRATO_NAO_ASSINADO', 'exigirBaseline lança 409 CONTRATO_NAO_ASSINADO')

const svc = ler('backend/src/services/BaselineService.js')
ok(/situacao:\s*\{\s*\$ne:\s*'substituido'\s*\}/.test(svc) && /sort\(\{\s*numero:\s*-1\s*\}\)/.test(svc), 'serviço usa o contrato vigente (mais recente não substituído)')

const ctrl = ler('backend/src/controllers/projetosFVController.js')
for (const h of ['criarEnvioCampo', 'salvarExecucaoObra', 'comissionarAtivoObra', 'emitirAsBuilt']) {
  const ini = ctrl.indexOf(`export const ${h} = `)
  const trecho = ini < 0 ? '' : ctrl.slice(ini, ctrl.indexOf('export const ', ini + 1))
  const m = trecho ? [trecho] : null
  ok(!!m && m[0].includes('_exigirObra(req, p)'), `${h} exige o gate da obra no servidor`)
}
ok(/for \(const fase of FASES_GATE\)/.test(ler('backend/src/controllers/agregadosFvController.js')), 'GET /gate expõe a fase obra')

console.log(falhas ? `\n${falhas} falha(s)` : '\nOK')
process.exit(falhas ? 1 : 0)
