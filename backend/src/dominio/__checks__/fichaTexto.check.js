/**
 * fichaTexto.check.js — ficha do fabricante guardada em texto (ficha_fabricante/v1).
 *
 *   node backend/src/dominio/__checks__/fichaTexto.check.js
 */
import {
  montarFichaTexto, validarFichaTexto, sucederFicha, fichaParaMarkdown, dataDoDocumento, divergenciasEntre, FORMATO_FICHA,
} from '../equipamento/fichaTexto.js'
import { buscarFicha } from '../../services/fichaFabricanteService.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

const H24 = 'a'.repeat(64); const H21 = 'b'.repeat(64)
const nova = montarFichaTexto({
  fabricante: 'Deye', modelo: 'SUN2000G3-US-220',
  especificacoes: { potencia_kw: 2, corrente_isc_max: 19.5, max_por_cabo_tronco: 3, tensao_partida: null, vazio: '' },
  fonte: { origem: 'busca_web', url: 'https://x.com/2024/04/10/g3.pdf', sha256: H24, data_documento: '2024-04-10' },
  variantes: ['SUN1300G3-US-220', 'SUN2000G3-US-220'],
  versoes: [{ fonte: { sha256: H21, data_documento: '2021-09-16' }, especificacoes: { potencia_kw: 2, corrente_isc_max: 19.5, max_por_cabo_tronco: 2 } }],
})
ok(nova.formato === FORMATO_FICHA && !('tensao_partida' in nova.especificacoes) && !('vazio' in nova.especificacoes),
  'ausente na ficha não vira dado (fica fora, não presumido)')
ok(nova.versoes_consideradas[0].divergencias.length === 1 && nova.versoes_consideradas[0].divergencias[0].campo === 'max_por_cabo_tronco',
  'versão anterior registrada só com o que diverge')

const v = validarFichaTexto(JSON.parse(JSON.stringify(nova)))
ok(v.ok && v.ficha.versoes_consideradas[0].divergencias[0].anterior === 2, 'ficha volta da tela e é revalidada sem perder as diferenças')
ok(!validarFichaTexto({ formato: 'x', especificacoes: { a: 1 } }).ok, 'formato desconhecido é recusado')
ok(!validarFichaTexto({ formato: FORMATO_FICHA, especificacoes: { potencia_kw: 'x'.repeat(70000) } }).ok, 'ficha acima de 64 KB é recusada')

const antiga = montarFichaTexto({ fabricante: 'Deye', modelo: 'SUN2000G3-US-220', especificacoes: { corrente_isc_max: 16 }, fonte: { sha256: 'c'.repeat(64) } })
const sucedida = sucederFicha(antiga, nova)
ok(sucedida.versoes_consideradas.length === 2 && sucedida.versoes_consideradas[0].divergencias[0].anterior === 16,
  'nova ficha guarda a antiga como versão, com a diferença (Isc 16 → 19,5)')
ok(sucederFicha(nova, nova) === nova, 'mesmo documento: não duplica versão')

const md = fichaParaMarkdown(sucedida)
ok(md.includes('SUN2000G3-US-220') && md.includes('19.5') && md.includes('Diferenças') && md.includes('PDF não é guardado'), 'Markdown derivado da ficha')

ok(dataDoDocumento({ url: 'https://pt.deyeinverter.com/deyeinverter/2024/04/10/rand/4198/a.pdf' }) === '2024-04-10', 'data pela URL')
ok(dataDoDocumento({ bytes: Buffer.from('%PDF-1.7 /CreationDate (D:20210916120000)') }) === '2021-09-16', 'data pelo metadado do PDF')
ok(dataDoDocumento({}) === null, 'sem data: null (não inventa)')
ok(divergenciasEntre({ a: 96.5 }, { a: '96.52' }).length === 0, 'diferença de arredondamento não é divergência')

// ── serviço ─────────────────────────────────────────────────────────────────
let chamouIA = false
const r = await buscarFicha({ equipamento: { modelo: 'SUN2000G3-US-220', ficha_fabricante: nova }, extrair: async () => { chamouIA = true } })
ok(r.origem === 'ficha_guardada' && r.especificacoes.corrente_isc_max === 19.5 && !chamouIA, 'ficha guardada é a fonte primária: sem IA, sem rede')

const PDF = (d) => Buffer.from(`%PDF-1.7 /CreationDate (D:${d}000000) ${d}`)
const extrair = async (b) => ({
  itens: [{ modelo: 'SUN2000G3-US-220', especificacoes: { corrente_isc_max: b.toString().includes('2024') ? 19.5 : 16 } }],
})
const web = await buscarFicha({
  equipamento: { modelo: 'SUN2000G3-US-220', ficha_fabricante: nova }, refazer: true, extrair,
  localizar: async () => ({ candidatos: [{ url: 'https://x.com/antiga.pdf' }, { url: 'https://x.com/nova.pdf' }], buscadores: ['gemini'] }),
  baixarDoc: async (u) => ({ pdf: PDF(u.includes('nova') ? '20240410' : '20210916'), url: u }),
})
ok(web.especificacoes.corrente_isc_max === 19.5 && web.ficha.fonte.data_documento === '2024-04-10', 'refazer: duas versões na web → adota a MAIS NOVA')
ok(web.ficha.versoes_consideradas[0]?.divergencias[0]?.anterior === 16, 'a versão mais antiga fica registrada com a diferença')
ok(/^[a-f0-9]{64}$/.test(web.ficha.fonte.sha256), 'impressão digital do PDF registrada')

console.log(falhas ? `\n${falhas} falha(s)` : '\nTodas as verificações passaram.')
process.exit(falhas ? 1 : 0)
