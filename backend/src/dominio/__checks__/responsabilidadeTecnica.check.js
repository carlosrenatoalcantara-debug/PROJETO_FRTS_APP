/**
 * responsabilidadeTecnica.check.js — 2026-12-06
 *
 * O RT da empresa é técnico em eletrotécnica (CFT): o documento é TRT, não ART.
 * Os textos seguem o registro cadastrado; sem registro, ficam neutros.
 *
 *   node backend/src/dominio/__checks__/responsabilidadeTecnica.check.js
 */
import {
  documentoDeResponsabilidade, registroDoRT,
} from '@fortesolar/fv-shared/projeto/responsabilidade-tecnica'
import { gerarDadosART, gerarChecklistDocumentos } from '../../services/memorialDescritivoService.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

const tecnico = { nome: 'Fulano', tipoRegistro: 'CFT', registro: '12345', uf: 'RN' }
const engenheiro = { nome: 'Beltrano', tipo_registro: 'CREA', numero_registro: '0601', uf: 'RN' }

ok(documentoDeResponsabilidade(tecnico).sigla === 'TRT', 'CFT → TRT')
ok(documentoDeResponsabilidade(engenheiro).sigla === 'ART', 'CREA → ART')
ok(documentoDeResponsabilidade(null).sigla === 'ART/TRT', 'sem RT → neutro, nunca supõe engenheiro')
ok(registroDoRT(tecnico) === 'CFT 12345/RN', `registro do técnico (${registroDoRT(tecnico)})`)
ok(registroDoRT({ tipo_registro: 'CREA', registro: '9' }) === 'CREA 9', 'formato do cadastro de Técnicos')
ok(registroDoRT({ crea: '123/D-SP' }) === 'CREA 123/D-SP', 'formato legado `crea`')

const dados = gerarDadosART({ potencia_kwp: 5 }, {}, { rt: tecnico })
ok(dados.documento.startsWith('TRT') && dados.registro === 'CFT 12345/RN' && dados.responsavel_tecnico === 'Fulano',
  'dados para TRT com o RT do cadastro')
ok(!('valor_art_sugerido' in dados), 'sem taxa inventada')
ok(!JSON.stringify(dados).includes('482/2012'), 'sem a REN 482/2012 (revogada)')

const lista = gerarChecklistDocumentos('RN', 'COSERN', tecnico)
ok(lista.some?.((d) => String(d.documento).startsWith('TRT')) ?? JSON.stringify(lista).includes('TRT'),
  'checklist da COSERN pede TRT quando o RT é técnico')
ok(!JSON.stringify(lista).includes('engenheiro'), 'checklist sem "engenheiro"')

console.log(falhas === 0 ? '\nOK — documento de responsabilidade pelo registro do RT.' : `\n${falhas} falha(s).`)
process.exit(falhas === 0 ? 0 : 1)
