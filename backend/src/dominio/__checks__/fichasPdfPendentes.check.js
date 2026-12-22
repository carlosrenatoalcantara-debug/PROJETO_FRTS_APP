/**
 * fichasPdfPendentes.check.js — 2026-12-22
 *
 * PDF enviado entra na fila do OneDrive uma vez por documento, sem derrubar o
 * envio; não-PDF, grande demais e fila cheia ficam de fora. Unificar leva o
 * caminho do PDF para o cadastro que fica.
 *
 *   node backend/src/dominio/__checks__/fichasPdfPendentes.check.js
 */
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { guardarPdfEnviado, LIMITE_PDF_BYTES } from '../../services/fichasPdfPendentes.js'
import { FichaPdfPendente } from '../../models/FichaPdfPendente.js'
import { planoUnificacao } from '../safira/integridade.js'

let falhas = 0
const ok = (c, m) => { if (c) console.log('  ok  ', m); else { falhas++; console.log('  FALHA', m) } }
const pdf = (txt) => Buffer.from(`%PDF-1.7\n${txt}\n%%EOF`)

console.log('unificar leva ficha_pdf')
const base = { tipo: 'modulo', fabricante: 'X', modelo: 'M-1', especificacoes: {} }
const p = planoUnificacao({ ...base, _id: 'a', ficha_pdf: null }, { ...base, _id: 'b', ficha_pdf: { caminho: 'Forte Solar/Catálogo/Fichas/Módulos/X/M-1.pdf' } })
ok(p.preenchidos.includes('ficha_pdf') && p.raiz.ficha_pdf?.caminho.endsWith('M-1.pdf'), 'caminho do PDF passa para o que fica')

console.log('fila (Mongo em memória)')
const srv = await MongoMemoryServer.create()
await mongoose.connect(srv.getUri())
try {
  let r = await guardarPdfEnviado({ buffer: pdf('a'), nome: 'a.pdf', tipo: 'modulo', modelos: ['M-1', ' M-1 ', null] })
  ok(r.guardado && /^[a-f0-9]{64}$/.test(r.sha256), 'PDF entra na fila')
  r = await guardarPdfEnviado({ buffer: pdf('a'), modelos: ['M-2'] })
  const linhas = await FichaPdfPendente.find().lean()
  ok(linhas.length === 1 && linhas[0].modelos.join() === 'M-1,M-2', 'mesmo documento = uma linha; modelos somados sem repetir')
  ok(Buffer.from(linhas[0].conteudo.buffer ?? linhas[0].conteudo).subarray(0, 5).toString() === '%PDF-', 'binário guardado como veio')
  ok((await guardarPdfEnviado({ buffer: Buffer.from('<html>') })).motivo === 'nao_pdf', 'não-PDF fica de fora')
  const grande = Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(LIMITE_PDF_BYTES)])
  ok((await guardarPdfEnviado({ buffer: grande })).motivo === 'grande_demais', 'acima de 15 MB fica de fora')
  ok((await guardarPdfEnviado({ buffer: undefined })).guardado === false, 'sem arquivo: não quebra')
  await mongoose.disconnect()
  ok((await guardarPdfEnviado({ buffer: pdf('b') })).motivo === 'erro', 'banco fora: devolve erro sem lançar')
} finally { await mongoose.disconnect().catch(() => {}); await srv.stop() }
console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo ok'); process.exit(falhas ? 1 : 0)
