/**
 * migrate-numero-unidade-consumidora.js
 *
 * Migração idempotente de UC legacy → canonical
 *
 * Precedência:
 * 1. numero_unidade_consumidora já preenchido → preservar
 * 2. codigo_instalacao comprovado → usar como novo canonical
 * 3. Sem fonte confiável → não migrar
 * 4. NUNCA usar codigo_cliente como UC
 *
 * Uso:
 * node migrate-numero-unidade-consumidora.js --dry-run      # Preview
 * node migrate-numero-unidade-consumidora.js --staging      # Real staging
 * node migrate-numero-unidade-consumidora.js --confirm      # Force (requer --staging)
 */

import mongoose from 'mongoose'
import { ProjetoFV } from '../src/models/ProjetoFV.js'

const args = process.argv.slice(2)
const isDryRun = args.includes('--dry-run')
const isStaging = args.includes('--staging')
const isConfirmed = args.includes('--confirm')

if (!isDryRun && !isStaging) {
  console.error('❌ Erro: use --dry-run ou --staging')
  process.exit(1)
}

if (!isStaging && !isDryRun) {
  console.error('❌ Produção não é permitida. Use --staging')
  process.exit(1)
}

if (!isDryRun && !isConfirmed) {
  console.error('❌ Requer --confirm para escrita real. Tente --dry-run primeiro.')
  process.exit(1)
}

const MODE = isDryRun ? 'DRY-RUN' : (isStaging ? 'STAGING' : 'UNKNOWN')
console.log(`\n🔄 Iniciando migração: ${MODE}`)
console.log(`Data: ${new Date().toISOString()}`)

// ─────────────────────────────────────────────────────────────────────────
// CONECTAR MONGODB
// ─────────────────────────────────────────────────────────────────────────

async function conectar() {
  if (mongoose.connection.readyState === 1) {
    console.log('✓ MongoDB já conectado')
    return
  }

  const mongoUri = process.env.MONGODB_URI || 'mongodb://localhost:27017/fortesolar'
  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 5000 })
  console.log('✓ MongoDB conectado')
}

// ─────────────────────────────────────────────────────────────────────────
// CLASSIFICAR DOCUMENTO
// ─────────────────────────────────────────────────────────────────────────

function classificarDocumento(doc) {
  const estado = {
    id: doc._id?.toString() || 'unknown',
    ja_canonico: doc.numero_unidade_consumidora != null,
    tem_codigo_inst: doc.codigo_instalacao != null,
    tem_codigo_cli: doc.codigo_cliente != null,
  }

  if (estado.ja_canonico) {
    return { categoria: 'ja_canonicos', estado }
  }

  if (estado.tem_codigo_inst) {
    return { categoria: 'candidatos_a_migracao', estado }
  }

  if (estado.tem_codigo_cli && !estado.tem_codigo_inst) {
    // NUNCA usar cliente como UC
    return { categoria: 'ambíguos_apenas_cliente', estado }
  }

  return { categoria: 'sem_fonte_confiavel', estado }
}

// ─────────────────────────────────────────────────────────────────────────
// EXECUTAR MIGRAÇÃO
// ─────────────────────────────────────────────────────────────────────────

async function migrar() {
  try {
    await conectar()

    const BATCH_SIZE = 100
    const stats = {
      total_analisado: 0,
      ja_canonicos: 0,
      candidatos_a_migracao: 0,
      ambíguos: 0,
      sem_fonte_confiavel: 0,
      erros: 0,
      modificados: 0,
    }

    const amostras = {
      ja_canonicos: [],
      candidatos_a_migracao: [],
      ambíguos: [],
      sem_fonte_confiavel: [],
    }

    // Stream para evitar memory leak
    const stream = ProjetoFV.find().stream()
    let batch = []

    for await (const doc of stream) {
      stats.total_analisado++

      try {
        const { categoria, estado } = classificarDocumento(doc)
        stats[categoria] = (stats[categoria] || 0) + 1

        // Coletar amostras (max 3 por categoria)
        if (amostras[categoria].length < 3) {
          amostras[categoria].push({
            id: estado.id,
            numero_uc: doc.numero_unidade_consumidora,
            codigo_inst: doc.codigo_instalacao,
          })
        }

        // Candidato a migração
        if (categoria === 'candidatos_a_migracao') {
          batch.push({
            id: doc._id,
            numero_uc_novo: doc.codigo_instalacao,
          })
        }

        // Processar batch
        if (batch.length >= BATCH_SIZE) {
          if (!isDryRun) {
            await executarBatch(batch, stats)
          }
          batch = []
        }
      } catch (e) {
        stats.erros++
        console.error(`  ❌ Erro ao processar doc ${doc._id}: ${e.message}`)
      }
    }

    // Último batch
    if (batch.length > 0) {
      if (!isDryRun) {
        await executarBatch(batch, stats)
      }
    }

    // ─────────────────────────────────────────────────────────────────────
    // RELATÓRIO
    // ─────────────────────────────────────────────────────────────────────

    console.log(`\n📊 RELATÓRIO DE MIGRAÇÃO (${MODE})`)
    console.log(`━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`)
    console.log(`Total analisado:           ${stats.total_analisado}`)
    console.log(`Já canônicos:              ${stats.ja_canonicos}`)
    console.log(`Candidatos migração:       ${stats.candidatos_a_migracao}`)
    console.log(`Ambíguos (só cliente):     ${stats.ambíguos}`)
    console.log(`Sem fonte confiável:       ${stats.sem_fonte_confiavel}`)
    console.log(`Erros:                     ${stats.erros}`)
    console.log(`Modificados (real):        ${stats.modificados}`)
    console.log(`━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`)

    console.log(`\n📋 AMOSTRAS POR CATEGORIA`)
    for (const [cat, items] of Object.entries(amostras)) {
      if (items.length > 0) {
        console.log(`\n  ${cat}:`)
        items.forEach(item => {
          console.log(`    - ID: ${item.id}`)
          console.log(`      numero_uc: ${item.numero_uc}`)
          console.log(`      codigo_inst: ${item.codigo_inst}`)
        })
      }
    }

    console.log(`\n✓ Migração ${MODE} concluída`)
    console.log(`  Próximo passo: ${isDryRun ? 'revisar amostras e rodar com --staging --confirm' : 'validar staging e executar regressão'}`)

  } catch (e) {
    console.error(`❌ Erro fatal: ${e.message}`)
    process.exit(1)
  } finally {
    await mongoose.disconnect()
  }
}

async function executarBatch(batch, stats) {
  const operacoes = batch.map(item => ({
    updateOne: {
      filter: { _id: item.id },
      update: {
        $set: {
          numero_unidade_consumidora: item.numero_uc_novo,
        },
      },
    },
  }))

  const resultado = await ProjetoFV.bulkWrite(operacoes)
  stats.modificados += resultado.modifiedCount
}

migrar()
