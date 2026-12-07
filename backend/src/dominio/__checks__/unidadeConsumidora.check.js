/**
 * unidadeConsumidora.check.js — 2026-12-07
 *
 * Número da UC (padrão atual) / conta contrato (antigo) vem de UMA função,
 * com a precedência certa: folha conferida → numero_cliente da fatura →
 * codigo_instalacao (legado) → cadastro do cliente. Antes, contrato,
 * proposta, folha e memorial liam codigo_instalacao primeiro.
 *
 *   node backend/src/dominio/__checks__/unidadeConsumidora.check.js
 */
import { readFileSync } from 'node:fs'
import { unidadeConsumidora, numeroDaUC } from '../cliente/unidadeConsumidora.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

const fe = { numero_cliente: '7001234567', codigo_instalacao: '999' }
ok(numeroDaUC({ projeto: { fatura_extracao: fe } }) === '7001234567', 'número da UC vence o código de instalação legado')
ok(unidadeConsumidora({ projeto: { fatura_extracao: fe, homologacao: { folha: { dados: { uc_codigo: '111' } } } } }).fonte === 'folha', 'o conferido na folha vence a fatura')
ok(numeroDaUC({ projeto: { fatura_extracao: { codigo_instalacao: '999' } } }) === '999', 'sem número da UC: cai no legado')
ok(unidadeConsumidora({ projeto: {}, cliente: { numero_cliente: ' 55 ' } }).fonte === 'cliente', 'sem fatura: cadastro do cliente')
ok(numeroDaUC({}) === null, 'nada: null, sem inventar')

// Nenhum documento volta a ler codigo_instalacao antes do número da UC.
for (const f of ['../templates/documentoContrato.js', '../proposta/documentoProposta.js', '../memorial/memorialCalculo.js', '../homologacao/folhaHomologacao.js']) {
  const src = readFileSync(new URL(f, import.meta.url), 'utf8')
  ok(/numeroDaUC\(/.test(src) && !/codigo_instalacao\)\s*\?\?\s*txt\(fe\.numero_cliente|fe\.codigo_instalacao \?\? fe\.numero_cliente|digitos\(fe\.codigo_instalacao\) \|\| digitos\(fe\.numero_cliente/.test(src), `${f.split('/').pop()} usa a função única`)
}

console.log(falhas === 0 ? '\nOK — UC de uma fonte só.' : `\n${falhas} falha(s).`)
process.exit(falhas === 0 ? 0 : 1)
