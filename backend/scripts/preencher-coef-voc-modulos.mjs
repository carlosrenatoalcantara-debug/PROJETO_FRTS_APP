/**
 * Preenche `especificacoes.coef_temp_voc` (%/°C) dos módulos que não o declaram,
 * a partir dos DATASHEETS OFICIAIS, linha "Temperature coefficient of Voc".
 *
 * ── Regras ───────────────────────────────────────────────────────────────────
 *  • SIMULAÇÃO por padrão: lê, compara e imprime a tabela. Só grava com --aplicar.
 *  • Só preenche quando o coeficiente (e o alias coef_temp_voc_pct_c) está AUSENTE.
 *    Valor já existente nunca é sobrescrito: se diferir da ficha, é só reportado.
 *  • Só os módulos da tabela abaixo, casados por fabricante + modelo EXATOS.
 *  • Nenhum campo novo: grava só `especificacoes.coef_temp_voc`. Passa por `save()`
 *    para o hook pre('save') recalcular a qualidade (que usa o coeficiente).
 *  • A conexão vem de MONGODB_URI, informada por quem roda. Nunca é impressa.
 *
 * ── Uso (PowerShell, a partir de backend/) ───────────────────────────────────
 *   $env:MONGODB_URI = '<sua conexão com permissão de escrita>'
 *   node scripts/preencher-coef-voc-modulos.mjs               # simulação
 *   node scripts/preencher-coef-voc-modulos.mjs --aplicar     # grava
 *
 * ── Fontes (datasheets oficiais lidos em 2026-11-23) ─────────────────────────
 *   Trina TSM-DE18 540-560W ................ −0,25  (Tallmax M DE18 540-560)
 *   Trina TSM-NE19R 625-650W ............... −0,24  (Vertex NE19R 625-650, 2025 C)
 *   Risen RSM110-8-530BMDG-550BMDG ......... −0,25  (RSM110-8-540BMDG)
 *   Sirius SIRIUS-HD144P-545 ............... −0,300 (ficha 545 W)
 *   Sirius SIRIUS-HD144N-550 ............... −0,260 (ficha 550 W)
 *   ZNShine ZXMR-UOLDD144 570-605W ......... −0,23  (série UOLDD144)
 *   ZNShine ZXMR-UPLDD144 590-615W ......... −0,23  (série UPLDD144)
 *   ZNShine ZXNR-BD132 620-650W ............ −0,23  (ZXNR-BD132 2507.E)
 *   Renesola RS6-560~580NBG-E3 ............. −0,25  (versão RS-T6-014-A)
 *
 * Fora desta tabela, de propósito (sem ficha correspondente): Trina TSM-NEG21C,
 * TCL HSM-ND66-GR615 e os "ZNShine Módulo-5xxW".
 */
import mongoose from 'mongoose'
import { pathToFileURL } from 'node:url'
import { Equipamento } from '../src/models/Equipamento.js'

const APLICAR = process.argv.includes('--aplicar')

const sufixos = (prefixo, lista, sufixo = 'W') => lista.map((n) => `${prefixo}${n}${sufixo}`)

/** [fabricante, modelos[], coef %/°C, fonte] */
export const TABELA = [
  ['Trina Solar', ['TSM-DE18', ...sufixos('TSM-DE18-', [545, 550, 555, 560])], -0.25, 'Trina TSM-DE18 540-560W'],
  ['Trina Solar', ['TSM-NE19R'], -0.24, 'Trina Vertex NE19R 625-650W'],
  ['Risen Energy', sufixos('RSM110-8-530BMDG-550BMDG-', [530, 535, 540, 545, 550]), -0.25, 'Risen RSM110-8-530BMDG-550BMDG'],
  ['Sirius Energias Renováveis', ['SIRIUS-HD144P-545'], -0.3, 'Sirius HD144P 545W'],
  ['Sirius Energias Renováveis', ['SIRIUS-HD144N-550'], -0.26, 'Sirius HD144N 550W'],
  ['ZNShine Solar', sufixos('ZXMR-UOLDD144-', [570, 575, 580, 585, 590, 595, 600, 605]), -0.23, 'ZNShine ZXMR-UOLDD144'],
  ['ZNShine Solar', ['ZXMR-UPLDD144', ...sufixos('ZXMR-UPLDD144-', [590, 595, 600, 605, 610, 615])], -0.23, 'ZNShine ZXMR-UPLDD144'],
  ['ZNShine Solar', sufixos('ZXNR-BD132-', [620, 625, 630, 635, 640, 645, 650]), -0.23, 'ZNShine ZXNR-BD132'],
  ['Renesola', sufixos('RS6-560~580NBG-E3-', [560, 565, 570, 575, 580]), -0.25, 'Renesola RS6-560~580NBG-E3'],
]

const vazio = (v) => v === null || v === undefined || v === ''

async function main() {
  const uri = process.env.MONGODB_URI
  if (!uri) { console.error('Defina MONGODB_URI antes de rodar (não é lida de arquivo).'); process.exit(2) }
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 20000 })

  const total = TABELA.reduce((s, [, m]) => s + m.length, 0)
  const res = { preencher: 0, ja_igual: 0, diverge: 0, ausente: 0, ambiguo: 0, gravado: 0 }
  console.log(`${APLICAR ? 'APLICANDO' : 'SIMULAÇÃO'} — ${total} módulos na tabela\n`)

  for (const [fabricante, modelos, coef, fonte] of TABELA) {
    for (const modelo of modelos) {
      const docs = await Equipamento.find({ tipo: 'modulo', fabricante, modelo })
      if (docs.length === 0) { res.ausente += 1; console.log(`  ausente   ${fabricante} | ${modelo}`); continue }
      if (docs.length > 1) { res.ambiguo += 1; console.log(`  ambíguo   ${fabricante} | ${modelo} (${docs.length} documentos) — não alterado`); continue }
      const d = docs[0]
      const atual = d.especificacoes?.coef_temp_voc ?? d.especificacoes?.coef_temp_voc_pct_c
      if (!vazio(atual)) {
        if (Number(atual) === coef) { res.ja_igual += 1; console.log(`  já igual  ${modelo}  (${atual})`) }
        else { res.diverge += 1; console.log(`  DIVERGE   ${modelo}  catálogo=${atual}  ficha=${coef}  — NÃO sobrescrito`) }
        continue
      }
      res.preencher += 1
      console.log(`  preencher ${modelo}  vazio → ${coef}  [${fonte}]`)
      if (APLICAR) {
        d.especificacoes = { ...d.especificacoes, coef_temp_voc: coef }
        d.markModified('especificacoes')
        await d.save()
        res.gravado += 1
      }
    }
  }

  console.log('\nResumo:', JSON.stringify(res))
  if (!APLICAR) console.log('Nada foi gravado. Rode com --aplicar para gravar os "preencher".')
  await mongoose.disconnect()
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error('Falha:', e.message); process.exit(1) })
}
