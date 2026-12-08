/**
 * seed-catalogo-templates.mjs — P0-CATALOGO-MESTRE-MATERIAIS (Fase 2A)
 *
 * Popula (idempotente) os Templates de Categoria a partir de
 * src/seeds/catalogoTemplates.js. NÃO cadastra nenhum MATERIAL.
 *
 *   npm run catalogo:seed-templates                         # aplica em TODAS as empresas
 *   npm run catalogo:seed-templates -- --empresa=<ObjectId> # só nessa empresa
 *   npm run catalogo:seed-templates -- --dry                # apenas lista, não grava
 *
 * Requer MONGODB_URI (Atlas).
 *
 * 2026-12-08 — gravava com `empresa_id: null`, mas a API lista as categorias
 * pela empresa do usuário (`req.auth.empresa_id`): o template semeado nunca
 * aparecia. Agora grava por empresa.
 */
import 'dotenv/config'
import mongoose from 'mongoose'
import { conectarBD } from '../src/config/database.js'
import { CategoriaMaterial } from '../src/models/CategoriaMaterial.js'
import { Empresa } from '../src/models/Empresa.js'
import { TEMPLATES_CATEGORIA, CHAVES_OBSOLETAS } from '../src/seeds/catalogoTemplates.js'

const DRY = process.argv.includes('--dry')
const ARG_EMPRESA = process.argv.find((a) => a.startsWith('--empresa='))?.split('=')[1] ?? null

/** Empresas-alvo: a do argumento, ou todas as cadastradas. Nunca null. */
async function empresasAlvo() {
  if (ARG_EMPRESA) {
    if (!mongoose.Types.ObjectId.isValid(ARG_EMPRESA)) throw new Error(`--empresa inválido: ${ARG_EMPRESA}`)
    const e = await Empresa.findById(ARG_EMPRESA).select('_id nome').lean()
    if (!e) throw new Error(`Empresa ${ARG_EMPRESA} não encontrada.`)
    return [e]
  }
  return Empresa.find({}).select('_id nome').lean()
}

async function main() {
  // --dry: pré-visualização offline (não conecta ao banco).
  if (DRY) {
    for (const t of TEMPLATES_CATEGORIA) {
      const id = t.atributos.filter(x => x.identidade).map(x => x.chave).join(', ')
      console.log(`• ${t.chave} (${t.classe}) — ${t.atributos.length} atributos · identidade: ${id}`)
    }
    console.log(`\n${TEMPLATES_CATEGORIA.length} templates (dry-run, nada gravado).`)
    if (CHAVES_OBSOLETAS.length) console.log(`Removerá obsoletas: ${CHAVES_OBSOLETAS.join(', ')}`)
    process.exit(0)
  }

  const ok = await conectarBD(3, 2000)
  if (!ok) { console.error('❌ MongoDB indisponível — abortando (templates exigem Atlas).'); process.exit(1) }

  const empresas = await empresasAlvo()
  if (!empresas.length) throw new Error('Nenhuma empresa cadastrada — nada a semear.')
  for (const emp of empresas) {
    const empresa_id = emp._id
    console.log(`
— ${emp.nome ?? empresa_id}`)
    // Remove categorias obsoletas (sem materiais vinculados na DB atual).
    if (CHAVES_OBSOLETAS.length) {
      const del = await CategoriaMaterial.deleteMany({ empresa_id, chave: { $in: CHAVES_OBSOLETAS } })
      if (del.deletedCount) console.log(`🗑  ${del.deletedCount} categorias obsoletas removidas (${CHAVES_OBSOLETAS.join(', ')})`)
    }
    let criados = 0, atualizados = 0
    for (const t of TEMPLATES_CATEGORIA) {
      const r = await CategoriaMaterial.updateOne(
        { empresa_id, chave: t.chave },
        { $set: { ...t, empresa_id, ativo: true } },
        { upsert: true },
      )
      if (r.upsertedCount) criados++; else atualizados++
      console.log(`✓ ${t.chave}`)
    }
    console.log(`✅ Templates: ${criados} criados, ${atualizados} atualizados (total ${TEMPLATES_CATEGORIA.length}).`)
  }
  await mongoose.disconnect()
  process.exit(0)
}

main().catch((e) => { console.error('❌', e.message); process.exit(1) })
