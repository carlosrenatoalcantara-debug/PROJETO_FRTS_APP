/**
 * excluirOpcao.check.js — quando uma opção pode sair da proposta.
 *
 *   node backend/src/dominio/__checks__/excluirOpcao.check.js
 */
import { readFileSync } from 'node:fs'
import { vetoExcluirOpcao } from '../opcoes/excluirOpcao.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

ok(vetoExcluirOpcao({ aceita: false, restantes: 2 }) === null, 'opção errada com irmãs: pode excluir')
ok(vetoExcluirOpcao({ aceita: true, restantes: 2 })?.codigo === 'OPCAO_ACEITA', 'opção aceita pelo cliente: não pode')
ok(vetoExcluirOpcao({ aceita: false, restantes: 0 })?.codigo === 'ULTIMA_OPCAO', 'única opção: exclui-se o projeto, não a opção')

const ctrl = readFileSync(new URL('../../controllers/projetosFVController.js', import.meta.url), 'utf8')
const trecho = ctrl.slice(ctrl.indexOf('export const excluirProjetoFV'), ctrl.indexOf('export const duplicarProjetoFV'))
const iOpcao = trecho.indexOf('if (projeto.proposta_grupo_id)')
ok(iOpcao > 0 && iOpcao < trecho.indexOf('podeExcluirDefinitivo(projeto)'), 'opção decide ANTES do hard delete — nunca apaga o histórico')

console.log(falhas ? `\n${falhas} falha(s)` : '\nTodas as verificações passaram.')
process.exit(falhas ? 1 : 0)
