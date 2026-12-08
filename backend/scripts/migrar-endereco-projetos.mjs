/**
 * migrar-endereco-projetos.mjs — 2026-12-08
 *
 * Projetos antigos sem endereço/UC próprios. Regra do usuário: o 1º projeto do
 * cliente usa o endereço e a UC do cadastro do cliente; cliente com VÁRIAS
 * usinas tem endereços diferentes (não se copia — fica para conferir à mão).
 *
 *   railway run node scripts/migrar-endereco-projetos.mjs              # simula
 *   railway run node scripts/migrar-endereco-projetos.mjs --aplicar    # grava
 *   ... --relatorio=<arquivo.csv>   lista os de clientes com várias usinas
 *
 * Só preenche campo VAZIO; nunca sobrescreve. Opções da proposta e ampliações
 * seguem o projeto-raiz do mesmo cliente. Cada projeto alterado recebe
 * `endereco_migrado: { de: 'cadastro_cliente', em }` para auditoria/reversão.
 */
import 'dotenv/config'
import { writeFileSync } from 'node:fs'
import mongoose from 'mongoose'
import { faturaDoCliente } from '../src/dominio/projeto/faturaDoCliente.js'
import { localizacaoDoCliente } from '../src/dominio/projeto/localizacaoDoCliente.js'

const APLICAR = process.argv.includes('--aplicar')
const RELATORIO = process.argv.find((a) => a.startsWith('--relatorio='))?.split('=')[1] ?? null
const vazio = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '')
const temEndereco = (p) => !vazio(p.localizacao?.endereco_completo) || !vazio(p.fatura_extracao?.numero_cliente)
const raiz = (p) => p.tipo_projeto !== 'opcao' && p.tipo_projeto !== 'ampliacao'

/** $set só dos campos vazios; subdocumento nulo é gravado inteiro (dot-notation em null falha). */
export function setDoProjeto(p, cliente) {
  const fat = faturaDoCliente(cliente)
  const loc = localizacaoDoCliente(cliente)
  const $set = {}
  const preencher = (sub, dados) => {
    const atual = p[sub]
    const novos = Object.fromEntries(Object.entries(dados).filter(([k]) => vazio(atual?.[k])))
    if (!Object.keys(novos).length) return
    if (!atual || typeof atual !== 'object') $set[sub] = novos
    else for (const [k, v] of Object.entries(novos)) $set[`${sub}.${k}`] = v
  }
  preencher('fatura_extracao', fat)
  preencher('localizacao', loc)
  if (!Object.keys($set).length) return null
  if (vazio(p.endereco_completo) && loc.endereco_completo) $set.endereco_completo = loc.endereco_completo
  $set.endereco_migrado = { de: 'cadastro_cliente', em: new Date() }
  return $set
}

async function main() {
  await mongoose.connect(process.env.MONGODB_URI)
  const db = mongoose.connection.db
  const P = db.collection('projetofvs')
  const projetos = await P.find({ excluido: { $ne: true } })
    .project({ clienteId: 1, tipo_projeto: 1, nome: 1, createdAt: 1, localizacao: 1, fatura_extracao: 1, endereco_completo: 1 }).toArray()
  const porCliente = new Map()
  for (const p of projetos) {
    const k = String(p.clienteId ?? '')
    if (!porCliente.has(k)) porCliente.set(k, [])
    porCliente.get(k).push(p)
  }
  const ids = [...porCliente.keys()].filter((k) => mongoose.Types.ObjectId.isValid(k)).map((k) => new mongoose.Types.ObjectId(k))
  const clientes = new Map((await db.collection('clientes').find({ _id: { $in: ids } }).toArray()).map((c) => [String(c._id), c]))

  let alterados = 0, semCadastro = 0, jaTinham = 0
  const conferir = []
  for (const [cid, lista] of porCliente) {
    const raizes = lista.filter(raiz)
    const faltando = lista.filter((p) => !temEndereco(p))
    jaTinham += lista.length - faltando.length
    if (!faltando.length) continue
    if (raizes.length > 1) { for (const p of faltando) conferir.push({ p, n: raizes.length }); continue }
    const cli = clientes.get(cid)
    for (const p of faltando) {
      const $set = cli ? setDoProjeto(p, cli) : null
      if (!$set) { semCadastro++; continue }
      alterados++
      if (APLICAR) await P.updateOne({ _id: p._id }, { $set })
    }
  }
  console.log(JSON.stringify({ modo: APLICAR ? 'APLICADO' : 'SIMULAÇÃO', projetos: projetos.length, ja_tinham: jaTinham,
    preenchidos_do_cadastro: alterados, sem_dados_no_cadastro: semCadastro, a_conferir_varias_usinas: conferir.length }))
  if (RELATORIO) {
    const linhas = ['projeto_id;projeto;cliente_id;usinas_do_cliente;criado_em',
      ...conferir.map(({ p, n }) => [p._id, `"${String(p.nome ?? '').replace(/"/g, "'")}"`, p.clienteId, n, p.createdAt?.toISOString?.() ?? ''].join(';'))]
    writeFileSync(RELATORIO, '﻿' + linhas.join('\n'), 'utf8')
    console.log(`relatório: ${RELATORIO}`)
  }
  await mongoose.disconnect()
}

if (process.argv[1]?.endsWith('migrar-endereco-projetos.mjs')) main().catch((e) => { console.error('❌', e.message); process.exit(1) })
