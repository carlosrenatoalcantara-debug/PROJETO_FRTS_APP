/**
 * migrarEnderecoProjetos.check.js — 2026-12-08
 * Migração dos projetos antigos: só campo vazio, subdocumento nulo inteiro, marca a origem.
 *   node backend/src/dominio/__checks__/migrarEnderecoProjetos.check.js
 */
import { setDoProjeto } from '../../../scripts/migrar-endereco-projetos.mjs'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const cli = { endereco_completo: 'Rua do Cliente, 1', cidade: 'Natal', estado: 'RN', numero_cliente: '700', distribuidora: 'COSERN' }

const a = setDoProjeto({ localizacao: null, fatura_extracao: null }, cli)
ok(a.localizacao?.endereco_completo === 'Rua do Cliente, 1' && a.fatura_extracao?.numero_cliente === '700' && a.endereco_migrado?.de === 'cadastro_cliente', 'subdocumentos nulos: grava inteiros e marca a origem')
const b = setDoProjeto({ localizacao: { cidade: 'Parnamirim', temperatura_min_historica_c: 18 }, fatura_extracao: { numero_cliente: '999' } }, cli)
ok(b['localizacao.endereco_completo'] === 'Rua do Cliente, 1' && !('localizacao.cidade' in b) && !('fatura_extracao.numero_cliente' in b) && !('localizacao' in b), 'preenchido não é sobrescrito; resto por dot-notation (clima preservado)')
ok(setDoProjeto({ localizacao: { endereco_completo: 'X', cidade: 'Natal', estado: 'RN' }, fatura_extracao: { numero_cliente: '1', concessionaria: 'C' } }, cli) === null, 'nada a preencher: null (idempotente)')

console.log(falhas ? `\n${falhas} falha(s)` : '\nOK')
process.exit(falhas ? 1 : 0)
