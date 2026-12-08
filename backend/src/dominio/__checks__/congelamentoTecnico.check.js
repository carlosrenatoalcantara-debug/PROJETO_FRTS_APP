/**
 * congelamentoTecnico.check.js — 2026-12-07
 *
 * Marcos que congelam unifilar + memorial:
 *   • homologação enviada congela sempre (registro do que foi enviado);
 *   • Projeto Executivo só com memorial montado e sem não conforme;
 *   • hash muda quando o conteúdo muda e não muda com a mesma entrada.
 *
 *   node backend/src/dominio/__checks__/congelamentoTecnico.check.js
 */
import { readFileSync } from 'node:fs'
import { impedimentoDoMarco, montarCongelamento, rotuloRevisao, MARCOS } from '../memorial/congelamento.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

const completo = { situacao: 'completo', conclusao: { nao_conformes: [] } }
const naoConf = { situacao: 'nao_conforme', conclusao: { nao_conformes: ['Voc máximo'] } }
const impedido = { situacao: 'impedido', impedimento: { motivo: 'Faltam dados na ficha.' } }

ok(impedimentoDoMarco('homologacao_enviada', impedido) === null, 'homologação enviada congela mesmo com memorial impedido')
ok(impedimentoDoMarco('homologacao_enviada', naoConf) === null, 'homologação enviada congela mesmo com não conforme')
ok(impedimentoDoMarco('executivo_emitido', completo) === null, 'Executivo emite com memorial completo')
ok(impedimentoDoMarco('executivo_emitido', { situacao: 'com_lacunas' }) === null, 'lacuna de cadastro não impede o Executivo')
ok(impedimentoDoMarco('executivo_emitido', naoConf)?.codigo === 'MEMORIAL_NAO_CONFORME', 'não conforme impede o Executivo')
ok(impedimentoDoMarco('executivo_emitido', impedido)?.codigo === 'MEMORIAL_IMPEDIDO', 'memorial impedido impede o Executivo')
ok(impedimentoDoMarco('qualquer', completo)?.codigo === 'MARCO_INVALIDO', 'marco desconhecido recusado')
ok(Object.keys(MARCOS).join() === 'homologacao_enviada,executivo_emitido,as_built', 'três marcos (As-Built desde 08/12)')

const em = new Date('2026-12-07T12:00:00Z')
const a = montarCongelamento({ marco: 'executivo_emitido', revisao: 0, unifilar: { svg: '<svg/>', especificacoes: { x: 1 } }, memorial: completo, em })
const b = montarCongelamento({ marco: 'executivo_emitido', revisao: 0, unifilar: { svg: '<svg/>', especificacoes: { x: 1 } }, memorial: completo, em: new Date() })
const c = montarCongelamento({ marco: 'executivo_emitido', revisao: 0, unifilar: { svg: '<svg>2</svg>', especificacoes: { x: 1 } }, memorial: completo, em })
ok(a.hash === b.hash, 'mesmo conteúdo → mesmo hash (o instante não entra)')
ok(a.hash !== c.hash, 'SVG diferente → hash diferente')
ok(a.unifilar_svg === '<svg/>' && a.memorial === completo && a.situacao === 'completo', 'guarda SVG, memorial e situação')
ok(rotuloRevisao(0) === 'Rev 00' && rotuloRevisao(12) === 'Rev 12', 'rótulo de revisão')

// O congelamento nunca é editado: o model não tem rota de update/delete.
const ctrl = readFileSync(new URL('../../controllers/projetosFVController.js', import.meta.url), 'utf8')
ok(!/CongelamentoTecnico\.(updateOne|deleteOne|findOneAndUpdate|deleteMany)/.test(ctrl), 'nenhuma rota altera ou apaga congelamento')
const homolog = readFileSync(new URL('../../controllers/homologacaoController.js', import.meta.url), 'utf8')
ok(/status === 'enviado' && statusAnterior !== 'enviado'/.test(homolog) && /marco: 'homologacao_enviada'/.test(homolog), 'envio à concessionária dispara o congelamento')

console.log(falhas === 0 ? '\nOK — marcos congelam unifilar + memorial.' : `\n${falhas} falha(s).`)
process.exit(falhas === 0 ? 0 : 1)
