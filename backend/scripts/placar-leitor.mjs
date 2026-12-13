/**
 * placar-leitor.mjs — 2026-12-13 (etapa 4)
 *
 * Mede o leitor de fichas contra casos verificados (ficha + valores aprovados).
 *
 *   node scripts/placar-leitor.mjs --semear                 # mostra quantos casos sairiam das fichas guardadas
 *   node scripts/placar-leitor.mjs --semear --aplicar       # grava os casos (coleção nova leitor_casos; catálogo intocado)
 *   node scripts/placar-leitor.mjs [--max=10] [--tipo=modulo]            # placar SEM correções (só mostra)
 *   node scripts/placar-leitor.mjs --gravar                 # idem, grava o placar e os erros conhecidos de cada caso
 *   node scripts/placar-leitor.mjs --propor                 # cada divergência vira proposta da Safira para você arbitrar
 *   node scripts/placar-leitor.mjs --ab [--gravar]          # A/B: sem × com correções, só nos casos que têm correções
 *                                                           #      de OUTROS modelos do mesmo fabricante (deixa-um-fora)
 *
 * Erro conhecido do leitor só nasce da SUA decisão na proposta (o cadastro também erra).
 *
 * Relê de verdade (sem cache). Não altera o catálogo.
 */
import 'dotenv/config'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import mongoose from 'mongoose'
import { LeitorCaso, LeitorPlacar } from '../src/models/Leitor.js'
import { compararLeitura, resumirPlacar, RESULTADO, chaveFabricante, esperadoDoCadastro } from '../src/dominio/leitura/placar.js'
import { escolherVariante } from '../src/dominio/equipamento/fichaFabricante.js'
import { baixarPdf } from '../src/services/fichaFabricanteService.js'
import { extrairVariantesDoPdf } from '../src/controllers/datasheetMultiController.js'
import { dicasParaLeitura, _limparCacheDicas, propostaDeArbitragem, ORIGEM_PLACAR } from '../src/services/leitorAprendizado.js'
import { SafiraProposta } from '../src/models/Safira.js'

const arg = (n) => process.argv.find((a) => a === `--${n}` || a.startsWith(`--${n}=`))
const val = (n) => arg(n)?.split('=')[1]
const MAX = Number(val('max')) || Infinity
const TIPO = val('tipo') || null
const GRAVAR = !!arg('gravar')
const PROPOR = !!arg('propor')
const PASTA = arg('pasta')?.slice(8) || null
const sha = (b) => createHash('sha256').update(b).digest('hex')

async function semear() {
  const E = mongoose.connection.db.collection('equipamentos')
  const eqs = await E.find({ 'ficha_fabricante.fonte.url': { $type: 'string' }, tipo: { $in: ['modulo', 'inversor'] } })
    .project({ tipo: 1, fabricante: 1, modelo: 1, especificacoes: 1, 'ficha_fabricante.fonte': 1 }).toArray()
  let n = 0
  for (const e of eqs) {
    const esperado = esperadoDoCadastro(e.tipo, e.especificacoes)
    if (Object.keys(esperado).length < 2) continue
    n++
    console.log(`  ${e.tipo.padEnd(8)} ${e.fabricante} ${e.modelo} — ${Object.keys(esperado).length} campos`)
    if (!arg('aplicar')) continue
    await LeitorCaso.updateOne({ equipamento_id: e._id }, { $set: {
      tipo: e.tipo, fabricante: e.fabricante, fabricante_chave: chaveFabricante(e.fabricante), modelo: e.modelo,
      potencia_wp: Number(e.especificacoes?.potencia_wp) || null,
      url: e.ficha_fabricante.fonte.url, sha256: e.ficha_fabricante.fonte.sha256 ?? null, esperado, origem: 'ficha_guardada',
    } }, { upsert: true })
  }
  console.log(`\n${n} caso(s) ${arg('aplicar') ? 'gravados' : 'sairiam (use --aplicar para gravar)'} de ${eqs.length} ficha(s) guardada(s).`)
}

/** Lê um caso. comDicas: false = sem correções; true = com as de OUTROS modelos do fabricante. */
async function medir(caso, buf, comDicas) {
  const { r } = await extrairVariantesDoPdf(buf, { tipoEsperado: caso.tipo, fabricante: caso.fabricante, semCache: true, comDicas, excluirModelo: caso.modelo })
  const itens = (r?.itens ?? []).filter((i) => i?.modelo)
  if (!itens.length) return { estado: r?.estado ?? 'sem_modelos', campos: null }
  const v = escolherVariante(itens, caso.modelo, null, { potenciaWp: caso.tipo === 'modulo' ? caso.potencia_wp : null })
    ?? (itens.length === 1 ? itens[0] : null)
  if (!v) return { estado: 'variante_nao_casou', campos: null, variantes: itens.map((i) => i.modelo).slice(0, 8) }
  return { estado: 'ok', variante: v.modelo, provider: r.provider, dicas_usadas: !!r.dicas_usadas, lido: v.especificacoes, campos: compararLeitura(caso.tipo, caso.esperado, v.especificacoes) }
}

const linha = (c, m) => {
  if (!m.campos) return `  ✗ ${c.fabricante} ${c.modelo}: não medido (${m.estado}${m.variantes ? `: ${m.variantes.join(', ')}` : ''})`
  const ruins = m.campos.filter((f) => f.resultado !== RESULTADO.ACERTO)
  const ac = m.campos.length - ruins.length
  return `  ${ruins.length ? '•' : '✓'} ${c.fabricante} ${c.modelo}: ${ac}/${m.campos.length}`
    + (ruins.length ? ` — ${ruins.map((f) => `${f.key} ${f.resultado === RESULTADO.FALTOU ? 'faltou' : `${f.lido}≠${f.esperado}`}`).join('; ')}` : '')
}

async function placar({ ab }) {
  const filtro = TIPO ? { tipo: TIPO } : {}
  let casos = await LeitorCaso.find(filtro).sort({ tipo: 1, fabricante_chave: 1, modelo: 1 }).lean()
  if (ab) {
    _limparCacheDicas()
    const com = []
    for (const c of casos) if (await dicasParaLeitura({ tipo: c.tipo, fabricante: c.fabricante, ligado: true, excluirModelo: c.modelo })) com.push(c)
    console.log(`A/B: ${com.length} de ${casos.length} caso(s) têm correções de outros modelos do mesmo fabricante.`)
    casos = com
  }
  casos = casos.slice(0, MAX)
  const A = [], B = []
  for (const c of casos) {
    let buf
    try {
      // Caso vindo da pasta local (placar-pasta.mjs): o arquivo só existe nesta máquina.
      if (c.url.startsWith('arquivo:')) {
        if (!PASTA) throw new Error('ficha local — rode com --pasta=<pasta das fichas>')
        buf = readFileSync(join(PASTA, c.url.slice(8)))
      } else buf = await baixarPdf(c.url)
    } catch (e) {
      const m = { estado: `link: ${e?.message ?? e}`.slice(0, 120), campos: null }
      A.push({ caso: c, ...m }); if (ab) B.push({ caso: c, ...m })
      console.log(linha(c, m)); continue
    }
    const mudou = c.sha256 && sha(buf) !== c.sha256
    const a = await medir(c, buf, false)
    A.push({ caso: c, documento_mudou: !!mudou, ...a })
    console.log(linha(c, a) + (mudou ? '  [ficha mudou no site]' : ''))
    if (ab) {
      const b = await medir(c, buf, true)
      B.push({ caso: c, ...b })
      console.log('    com correções →' + linha(c, b).slice(1))
    }
  }
  const ra = resumirPlacar(A)
  console.log(`\nSEM correções: ${ra.acerto_pct ?? '—'}% (${ra.acertos}/${ra.campos_avaliados} campos; ${ra.lidos} lido(s), ${ra.nao_lidos} não medido(s))`)
  const piores = Object.entries(ra.por_campo).sort((x, y) => x[1].pct - y[1].pct).slice(0, 6)
  if (piores.length) console.log('Campos com menos acerto: ' + piores.map(([k, p]) => `${k} ${p.pct}%`).join(', '))
  let rb = null
  if (ab) {
    rb = resumirPlacar(B)
    console.log(`COM correções: ${rb.acerto_pct ?? '—'}% (${rb.acertos}/${rb.campos_avaliados})  → diferença ${ra.acerto_pct != null && rb.acerto_pct != null ? (rb.acerto_pct - ra.acerto_pct).toFixed(1) : '—'} pontos`)
  }

  if (PROPOR) {
    let n = 0
    for (const x of A) {
      const erros = (x.campos ?? []).filter((f) => f.resultado === RESULTADO.ERRO)
      if (!erros.length) continue
      const aberta = await SafiraProposta.exists({ equipamento_id: x.caso.equipamento_id, status: 'pendente', 'fonte.origem': ORIGEM_PLACAR })
      if (aberta) continue
      await SafiraProposta.create(propostaDeArbitragem(x.caso, erros, x.lido, { variante: x.variante }))
      n++
    }
    console.log(`\n${n} proposta(s) de arbitragem criada(s) na Safira.`)
  }
  if (!GRAVAR) { if (!PROPOR) console.log('\n(só mostrado — use --gravar para guardar o placar, --propor para arbitrar as divergências)'); return }
  const versao = process.env.RAILWAY_GIT_COMMIT_SHA?.slice(0, 8) ?? 'local'
  const enxuto = (lista) => lista.map((x) => ({ caso_id: x.caso._id, modelo: x.caso.modelo, estado: x.estado, variante: x.variante ?? null,
    documento_mudou: x.documento_mudou ?? false, campos: x.campos?.filter((f) => f.resultado !== RESULTADO.ACERTO) ?? null, total: x.campos?.length ?? 0 }))
  await LeitorPlacar.create({ versao, com_dicas: false, resumo: ra, casos: enxuto(A) })
  if (ab) await LeitorPlacar.create({ versao, com_dicas: true, resumo: rb, casos: enxuto(B) })
  // Erro conhecido NÃO nasce aqui (o cadastro também erra): só da decisão na proposta (--propor).
  for (const x of A) {
    if (!x.campos) continue
    await LeitorCaso.updateOne({ _id: x.caso._id }, { $set: { ultimo_placar: { em: new Date(), acertos: x.campos.filter((f) => f.resultado === RESULTADO.ACERTO).length, total: x.campos.length } } })
  }
  console.log('\nPlacar gravado (leitor_placar).')
}

await mongoose.connect(process.env.MONGODB_URI)
try {
  if (arg('semear')) await semear()
  else await placar({ ab: !!arg('ab') })
} finally {
  await mongoose.disconnect()
}
process.exit(0)
