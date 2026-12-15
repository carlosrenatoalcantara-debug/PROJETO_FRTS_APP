#!/usr/bin/env node
/**
 * Uso: node scripts/sanitizar-fatura.mjs <fatura.pdf|texto.txt> [saida.txt] [--valores]
 * Lê a fatura LOCALMENTE, mascara dados pessoais (LGPD) e grava o texto limpo.
 * Recusa gravar se sobrar algo que pareça dado pessoal. Só então mostre o resultado a terceiros/IA.
 * --valores: também zera kWh/kW/R$ (use para fatura de pessoa física).
 */
import fs from 'node:fs'
import path from 'node:path'
import { sanitizarTextoFatura } from '../src/dominio/fatura/sanitizarFatura.js'

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const valores = process.argv.includes('--valores')
const [entrada, saidaArg] = args
if (!entrada) { console.error('Uso: node scripts/sanitizar-fatura.mjs <fatura.pdf|.txt> [saida.txt] [--valores]'); process.exit(2) }

let texto
if (entrada.toLowerCase().endsWith('.pdf')) {
  const { default: pdfParse } = await import('pdf-parse')
  texto = (await pdfParse(fs.readFileSync(entrada))).text
} else texto = fs.readFileSync(entrada, 'utf8')

const r = sanitizarTextoFatura(texto, { valores })
console.log('Mascarado:', r.mascarados)
if (r.sobras.length) {
  console.error('RECUSADO: ainda parece haver dado pessoal (tipo/linha):', r.sobras)
  process.exit(1)
}
const saida = saidaArg ?? path.join(path.dirname(entrada), path.basename(entrada).replace(/\.[^.]+$/, '') + '.sanitizada.txt')
fs.writeFileSync(saida, r.texto, 'utf8')
console.log('Gravado:', saida, '\nConfira a olho antes de compartilhar: nada garante 100%.')
