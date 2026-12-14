/**
 * migrarGruposMppt.js — cria `especificacoes.grupos_mppt` nos inversores STRING/HÍBRIDO
 * a partir dos campos atuais (2026-12-14).
 *
 * - Só ACRESCENTA `grupos_mppt` + `grupos_mppt_meta`. Campos antigos intocados:
 *   o motor (unifilar, sugestão de strings, proteção CC) lê exatamente o mesmo.
 * - Micro e otimizador: fora (ficam como estão).
 * - Inversor com dado que não se traduz (strings implausíveis, nº de valores
 *   ≠ nº de MPPT): não recebe grupos; sai na lista de revisão manual.
 *
 * Uso (do diretório backend/):
 *   node src/scripts/migrarGruposMppt.js                       # simulação, não grava
 *   node src/scripts/migrarGruposMppt.js --aplicar --backup <arquivo.json>
 *
 * --aplicar exige --backup: grava antes, em <arquivo.json>, `_id` e
 * `especificacoes` de TODOS os inversores.
 */
import 'dotenv/config'
import mongoose from 'mongoose'
import { writeFileSync } from 'fs'
import { Equipamento } from '../models/Equipamento.js'
import { sincronizarGruposMppt, ACAO_SINCRONIA, mpptsDosGrupos } from '../equipamentos/inversores/index.js'

const args = process.argv.slice(2)
const aplicar = args.includes('--aplicar')
const iBackup = args.indexOf('--backup')
const arquivoBackup = iBackup >= 0 ? args[iBackup + 1] : null
if (aplicar && !arquivoBackup) { console.error('--aplicar exige --backup <arquivo.json>'); process.exit(2) }

await mongoose.connect(process.env.MONGODB_URI)
const docs = await Equipamento.find({ tipo: 'inversor' }).select('fabricante modelo especificacoes').lean()

if (aplicar) {
  writeFileSync(arquivoBackup, JSON.stringify(docs.map((d) => ({ _id: String(d._id), fabricante: d.fabricante, modelo: d.modelo, especificacoes: d.especificacoes })), null, 1))
  console.log(`backup: ${docs.length} inversores → ${arquivoBackup}`)
}

const porAcao = {}
const revisar = []
const comLacuna = []
let gravados = 0
for (const d of docs) {
  const r = sincronizarGruposMppt(d.especificacoes || {}, { fabricante: d.fabricante, modelo: d.modelo })
  porAcao[r.acao] = (porAcao[r.acao] || 0) + 1
  const nome = `${d.fabricante} ${d.modelo}`
  if (r.acao === ACAO_SINCRONIA.SEM_DADOS || r.acao === ACAO_SINCRONIA.GRUPOS_INVALIDOS) revisar.push(`${nome} — ${[...r.lacunas, ...r.avisos].join('; ') || 'sem dados'}`)
  if (r.acao !== ACAO_SINCRONIA.CRIADO) continue
  const linhas = mpptsDosGrupos(r.alteracoes.grupos_mppt)
  if (linhas.some((l) => l.corrente_max == null || l.isc_max == null)) {
    comLacuna.push(`${nome} — ${r.alteracoes.grupos_mppt.map((g) => `${g.mppts}×${g.strings_por_mppt}str ${g.corrente_max_mppt ?? '?'}A isc ${g.isc_max_mppt ?? '?'}A`).join(' + ')}`)
  }
  if (aplicar) {
    // Direto na coleção: só os dois campos novos, sem hooks.
    const res = await Equipamento.collection.updateOne(
      { _id: d._id, 'especificacoes.grupos_mppt': { $exists: false } },
      { $set: { 'especificacoes.grupos_mppt': r.alteracoes.grupos_mppt, 'especificacoes.grupos_mppt_meta': r.alteracoes.grupos_mppt_meta } },
    )
    gravados += res.modifiedCount
  }
}
await mongoose.disconnect()

console.log(`${aplicar ? 'APLICADO' : 'SIMULAÇÃO (nada gravado)'} — ${docs.length} inversores`)
console.log('por ação:', JSON.stringify(porAcao))
if (aplicar) console.log('gravados:', gravados)
console.log(`\nRevisão manual (${revisar.length}):`)
for (const l of revisar) console.log('  ' + l)
console.log(`\nCom corrente/Isc em aberto em algum MPPT (${comLacuna.length}):`)
for (const l of comLacuna) console.log('  ' + l)
