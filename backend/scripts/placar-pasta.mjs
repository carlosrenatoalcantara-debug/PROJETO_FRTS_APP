/**
 * placar-pasta.mjs — 2026-12-13 (etapa 4, treino com a pasta de fichas)
 *
 * Relê os PDFs de uma pasta local (subpastas por tipo), casa cada modelo lido
 * com o catálogo e mede o leitor campo a campo. Não altera o catálogo.
 *
 *   node scripts/placar-pasta.mjs --pasta="C:/.../datasheets" [--max=10] [--inicio=0] [--sub=Modulo]
 *   ... --propor     divergência leitor × cadastro vira proposta da Safira (você arbitra)
 *
 * Subpasta → tipo: "modulo*" → módulo; "inversor*" / "micro*" → inversor. Outras (carregador,
 * bateria) ficam de fora do placar por enquanto. PDF na pasta errada é detectado pelo conteúdo.
 * Progresso em --saida (JSONL; padrão ~/FRTS_backups/placar-pasta.jsonl): arquivo já medido é pulado.
 * O caminho local não vai para o repositório: o caso guarda só "arquivo:<subpasta>/<nome>".
 */
import 'dotenv/config'
import { readdirSync, readFileSync, appendFileSync, existsSync, mkdirSync } from 'node:fs'
import { join, relative, dirname } from 'node:path'
import { homedir } from 'node:os'
import { createHash } from 'node:crypto'
import mongoose from 'mongoose'
import { LeitorCaso } from '../src/models/Leitor.js'
import { SafiraProposta } from '../src/models/Safira.js'
import { compararLeitura, resumirPlacar, RESULTADO, chaveFabricante, esperadoDoCadastro } from '../src/dominio/leitura/placar.js'
import { acharExistente } from '../src/dominio/equipamento/loteCatalogo.js'
import { extrairVariantesDoPdf } from '../src/controllers/datasheetMultiController.js'
import { propostaDeArbitragem, ORIGEM_PLACAR } from '../src/services/leitorAprendizado.js'
import { ESTADOS_TEMPORARIOS } from '../src/dominio/leitura/estadoLeitura.js'

const arg = (n) => process.argv.find((a) => a === `--${n}` || a.startsWith(`--${n}=`))
const val = (n) => arg(n)?.slice(n.length + 3)
const PASTA = val('pasta')
if (!PASTA || !existsSync(PASTA)) { console.error('Informe --pasta=<pasta das fichas>'); process.exit(1) }
const MAX = Number(val('max')) || Infinity
const INICIO = Number(val('inicio')) || 0
const SUB = val('sub') ? val('sub').toLowerCase() : null
const PROPOR = !!arg('propor')
const SAIDA = val('saida') || join(homedir(), 'FRTS_backups', 'placar-pasta.jsonl')

const tipoDaSubpasta = (s) => (/^m[óo]dulo/i.test(s) ? 'modulo' : /^(inversor|micro)/i.test(s) ? 'inversor' : null)

function listar() {
  const out = []
  for (const sub of readdirSync(PASTA, { withFileTypes: true }).filter((d) => d.isDirectory())) {
    const tipo = tipoDaSubpasta(sub.name)
    if (!tipo || (SUB && sub.name.toLowerCase() !== SUB)) continue
    const andar = (dir) => {
      for (const d of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, d.name)
        if (d.isDirectory()) andar(p)
        else if (/\.pdf$/i.test(d.name)) out.push({ caminho: p, rel: relative(PASTA, p).replace(/\\/g, '/'), tipo })
      }
    }
    andar(join(PASTA, sub.name))
  }
  return out.sort((a, b) => a.rel.localeCompare(b.rel))
}

const feitos = new Set()
if (existsSync(SAIDA)) for (const l of readFileSync(SAIDA, 'utf8').split('\n')) { try { feitos.add(JSON.parse(l).rel) } catch { /* linha vazia */ } }
mkdirSync(dirname(SAIDA), { recursive: true })

await mongoose.connect(process.env.MONGODB_URI)
const catalogo = await mongoose.connection.db.collection('equipamentos')
  .find({ tipo: { $in: ['modulo', 'inversor'] } }).project({ tipo: 1, fabricante: 1, modelo: 1, especificacoes: 1 }).toArray()

const arquivos = listar().slice(INICIO).filter((a) => !feitos.has(a.rel)).slice(0, MAX)
console.log(`${arquivos.length} PDF(s) a medir (${feitos.size} já medidos em ${SAIDA}).`)
const medidos = []
let propostas = 0
let cotaSeguida = 0
for (const a of arquivos) {
  const buf = readFileSync(a.caminho)
  let r
  try { ({ r } = await extrairVariantesDoPdf(buf, { tipoEsperado: a.tipo })) } catch (e) { r = { itens: [], estado: `erro: ${e?.message}` } }
  const itens = (r?.itens ?? []).filter((i) => i?.modelo)
  const reg = { rel: a.rel, tipo: a.tipo, estado: r?.estado ?? 'erro', provider: r?.provider ?? null, lidos: itens.length, casados: [], nao_casados: [], pasta_errada: null }
  // Cota/IA fora do ar: não marca como medido (volta na próxima rodada); 3 seguidas = para.
  if (ESTADOS_TEMPORARIOS.has(reg.estado)) {
    console.log(`  … ${a.rel} — ${reg.estado} (fica para a próxima)`)
    if (++cotaSeguida >= 3) { console.log('Gemini sem cota: parando. Rode de novo mais tarde — continua de onde parou.'); break }
    continue
  }
  cotaSeguida = 0
  const tipoLido = itens.find((i) => i.tipo)?.tipo
  if (tipoLido && ['modulo', 'inversor'].includes(tipoLido) && tipoLido !== a.tipo) reg.pasta_errada = tipoLido
  for (const it of itens) {
    const tipo = reg.pasta_errada ?? a.tipo
    const eq = acharExistente({ tipo, fabricante: it.fabricante, modelo: it.modelo, especificacoes: it.especificacoes }, catalogo.filter((c) => c.tipo === tipo))
    if (!eq) { reg.nao_casados.push(`${it.fabricante ?? '?'} ${it.modelo}`); continue }
    const esperado = esperadoDoCadastro(tipo, eq.especificacoes)
    const campos = compararLeitura(tipo, esperado, it.especificacoes)
    reg.casados.push({ equipamento_id: String(eq._id), modelo: eq.modelo, campos: campos.filter((f) => f.resultado !== RESULTADO.ACERTO), total: campos.length,
      acertos: campos.filter((f) => f.resultado === RESULTADO.ACERTO).length })
    medidos.push({ campos })
    const erros = campos.filter((f) => f.resultado === RESULTADO.ERRO)
    if (PROPOR && erros.length) {
      let caso = await LeitorCaso.findOne({ equipamento_id: eq._id }).lean()
      if (!caso) {
        caso = (await LeitorCaso.create({ equipamento_id: eq._id, tipo, fabricante: eq.fabricante, fabricante_chave: chaveFabricante(eq.fabricante), modelo: eq.modelo,
          potencia_wp: Number(eq.especificacoes?.potencia_wp) || null, url: `arquivo:${a.rel}`, sha256: createHash('sha256').update(buf).digest('hex'),
          esperado, origem: 'pasta_local' })).toObject()
      }
      const aberta = await SafiraProposta.exists({ equipamento_id: eq._id, status: 'pendente', 'fonte.origem': ORIGEM_PLACAR })
      if (!aberta) { await SafiraProposta.create(propostaDeArbitragem(caso, erros, it.especificacoes, { variante: it.modelo })); propostas++ }
    }
  }
  appendFileSync(SAIDA, JSON.stringify(reg) + '\n')
  const ac = reg.casados.reduce((s, c) => s + c.acertos, 0), tot = reg.casados.reduce((s, c) => s + c.total, 0)
  console.log(`  ${reg.casados.length ? (ac === tot ? '✓' : '•') : '·'} ${a.rel} — ${reg.estado}; ${reg.lidos} lido(s), ${reg.casados.length} no catálogo${tot ? ` (${ac}/${tot})` : ''}`
    + (reg.pasta_errada ? ` [é ${reg.pasta_errada}]` : '') + (reg.nao_casados.length ? ` | fora do catálogo: ${reg.nao_casados.slice(0, 4).join(', ')}${reg.nao_casados.length > 4 ? '…' : ''}` : ''))
}
const res = resumirPlacar(medidos)
console.log(`\nNeste lote: ${res.acerto_pct ?? '—'}% (${res.acertos}/${res.campos_avaliados} campos em ${res.lidos} equipamento(s) casado(s)).`)
if (PROPOR) console.log(`${propostas} proposta(s) de arbitragem criada(s) na Safira.`)
await mongoose.disconnect()
process.exit(0)
