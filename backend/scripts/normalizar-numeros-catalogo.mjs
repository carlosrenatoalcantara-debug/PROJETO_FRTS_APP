/**
 * normalizar-numeros-catalogo.mjs — 2026-12-12
 *
 * Números do catálogo gravados como texto ("2", "20") viram número. Só o
 * tipo muda; o valor é o mesmo. Texto com informação ("2/2", "220/380") fica.
 *
 *   railway run node scripts/normalizar-numeros-catalogo.mjs                      # simula
 *   railway run node scripts/normalizar-numeros-catalogo.mjs --aplicar --backup=<arquivo.json>
 *
 * --aplicar exige --backup: grava antes, por equipamento, o valor antigo de
 * cada campo convertido (para reverter com $set do valor antigo).
 */
import 'dotenv/config'
import { writeFileSync } from 'node:fs'
import mongoose from 'mongoose'
import { normalizarNumerosEspecificacoes } from '../src/dominio/catalogo/numerosEspecificacoes.js'

const APLICAR = process.argv.includes('--aplicar')
const BACKUP = process.argv.find((a) => a.startsWith('--backup='))?.slice('--backup='.length) ?? null

/** $set por campo (dot-notation) dos valores convertidos; null se nada muda. */
export function setDoEquipamento(eq) {
  const { convertidos } = normalizarNumerosEspecificacoes(eq?.especificacoes)
  if (!convertidos.length) return null
  return { $set: Object.fromEntries(convertidos.map((c) => [`especificacoes.${c.campo}`, c.para])), convertidos }
}

async function main() {
  if (APLICAR && !BACKUP) throw new Error('--aplicar exige --backup=<arquivo.json>')
  await mongoose.connect(process.env.MONGODB_URI)
  const E = mongoose.connection.db.collection('equipamentos')
  const docs = await E.find({}, { projection: { tipo: 1, fabricante: 1, modelo: 1, especificacoes: 1 } }).toArray()
  const plano = docs.map((d) => ({ d, r: setDoEquipamento(d) })).filter((x) => x.r)
  const porCampo = {}
  for (const { r } of plano) for (const c of r.convertidos) porCampo[c.campo] = (porCampo[c.campo] ?? 0) + 1
  console.log(JSON.stringify({ modo: APLICAR ? 'APLICADO' : 'SIMULAÇÃO', equipamentos: docs.length,
    a_converter: plano.length, valores: Object.values(porCampo).reduce((a, b) => a + b, 0), por_campo: porCampo }))
  for (const { d, r } of plano) console.log(`  ${d.fabricante} ${d.modelo}: ${r.convertidos.map((c) => `${c.campo} ${JSON.stringify(c.de)}→${c.para}`).join(', ')}`)
  if (APLICAR) {
    writeFileSync(BACKUP, JSON.stringify(plano.map(({ d, r }) => ({ _id: String(d._id),
      antes: Object.fromEntries(r.convertidos.map((c) => [`especificacoes.${c.campo}`, c.de])) })), null, 2), 'utf8')
    console.log(`backup: ${BACKUP}`)
    for (const { d, r } of plano) await E.updateOne({ _id: d._id }, { $set: r.$set })
  }
  await mongoose.disconnect()
}

if (process.argv[1]?.endsWith('normalizar-numeros-catalogo.mjs')) main().catch((e) => { console.error('❌', e.message); process.exit(1) })
