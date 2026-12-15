#!/usr/bin/env node
/**
 * Rotina diária de sanitização LGPD de faturas.
 * Uso: node scripts/sanitizar-pasta.mjs [pastaBase] [--valores]
 * pastaBase (padrão ~/Documents/faturas) contém:
 *   entrada/    faturas originais (.pdf/.txt) — NUNCA são alteradas nem apagadas
 *   limpas/     texto sanitizado, seguro para mostrar a IA/terceiros
 *   recusadas/  relatório (.json: só tipo e linha, sem valores) de quem ainda tem sobra de dado pessoal
 *   estado.json hash do que já foi processado (não reprocessa)
 * Mantenha a pasta base FORA do repositório.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { sanitizarTextoFatura } from '../src/dominio/fatura/sanitizarFatura.js'

const valores = process.argv.includes('--valores')
const base = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? path.join(os.homedir(), 'Documents', 'faturas')
const dir = { entrada: path.join(base, 'entrada'), limpas: path.join(base, 'limpas'), recusadas: path.join(base, 'recusadas') }
for (const d of Object.values(dir)) fs.mkdirSync(d, { recursive: true })
const arqEstado = path.join(base, 'estado.json')
const estado = fs.existsSync(arqEstado) ? JSON.parse(fs.readFileSync(arqEstado, 'utf8')) : {}
const log = (m) => console.log(`[${new Date().toISOString()}] ${m}`)

let ok = 0, recusadas = 0, puladas = 0, falhas = 0
for (const nome of fs.readdirSync(dir.entrada)) {
  const arq = path.join(dir.entrada, nome)
  if (!fs.statSync(arq).isFile() || !/\.(pdf|txt)$/i.test(nome)) continue
  const buf = fs.readFileSync(arq)
  const hash = crypto.createHash('sha256').update(buf).update(String(valores)).digest('hex')
  if (estado[hash]) { puladas++; continue }
  const rotulo = nome.replace(/\.[^.]+$/, '').replace(/[^\w-]+/g, '_').slice(0, 40) + '-' + hash.slice(0, 8)
  try {
    let texto
    if (/\.pdf$/i.test(nome)) { const { default: pdfParse } = await import('pdf-parse'); texto = (await pdfParse(buf)).text }
    else texto = buf.toString('utf8')
    if (!texto.trim()) throw new Error('sem texto extraível (PDF escaneado?)')
    const r = sanitizarTextoFatura(texto, { valores })
    if (r.sobras.length) {
      fs.writeFileSync(path.join(dir.recusadas, rotulo + '.json'), JSON.stringify({ origem: nome, sobras: r.sobras }, null, 2))
      estado[hash] = 'recusada'; recusadas++
      log(`RECUSADA ${nome}: ${r.sobras.length} sobra(s) — veja recusadas/${rotulo}.json`)
    } else {
      fs.writeFileSync(path.join(dir.limpas, rotulo + '.txt'), r.texto, 'utf8')
      estado[hash] = 'ok'; ok++
      log(`OK ${nome} -> limpas/${rotulo}.txt`)
    }
  } catch (e) {
    falhas++; log(`FALHA ${nome}: ${e.message}`)
  }
}
fs.writeFileSync(arqEstado, JSON.stringify(estado, null, 2))
log(`Resumo: ${ok} limpas, ${recusadas} recusadas, ${puladas} já processadas, ${falhas} falhas`)
process.exit(falhas || recusadas ? 1 : 0)
