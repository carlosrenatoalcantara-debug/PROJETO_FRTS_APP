/**
 * lgpdSeguranca.check.js — 2026-12-20
 *
 * 1. Foto/PDF escaneado de conta: OCR LOCAL (Tesseract, português, sem rede)
 *    no mesmo parser do PDF; Gemini fora do caminho de dado pessoal.
 * 2. Parser: UC (NNN.NNN.NNN-NN) nunca vira CPF quando o CPF veio ilegível.
 * 3. Rotas públicas não devolvem mensagem interna de erro 5xx.
 * 4. IP de acesso some após 6 meses (Marco Civil).
 * 5. E-mail de cliente único por empresa; logs sem dados do cliente.
 *
 *   node backend/src/dominio/__checks__/lgpdSeguranca.check.js
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import PDFDocument from 'pdfkit'
import * as mupdf from 'mupdf'
import { extrairDadosDoTexto, normalizarTextoOCR } from '../fatura/textoFatura.js'
import { FATURA_COSERN_NOVA } from '../fatura/__fixtures__/faturasSinteticas.js'
import { extrairTextoImagem, encerrarOCRImagem, caminhoIdiomaPor } from '../../ai/ocrImagem.js'
import { temEssencialDaFatura } from '../../controllers/faturaController.js'
import { ocultarErroInterno, MENSAGEM_ERRO_PUBLICO } from '../../middleware/ocultarErroInterno.js'
import { anonimizarAcessos, PRAZO_IP_DIAS } from '../../services/retencaoDados.js'
import { Cliente, INDICE_EMAIL_POR_EMPRESA } from '../../models/Cliente.js'

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.resolve(AQUI, '../..')
const ler = (rel) => readFileSync(path.resolve(SRC, rel), 'utf8')
const semComentarios = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const secao = (t) => console.log(`\n── ${t}`)

// ─── 1. Normalização do OCR e guarda CPF ≠ UC ───────────────────────────────
secao('1 · Texto do OCR → parser do PDF')
ok(normalizarTextoOCR('A\n\n001.234.567-89 À \'\n') === 'A\n001.234.567-89', 'tira linha vazia e lixo após número')
ok(normalizarTextoOCR('MARZ26 420 30\nAGO?26 380 30') === 'MAR26 420 30\nAGO26 380 30', 'conserta mês do histórico ("MARZ26")')
ok(normalizarTextoOCR('OUT26 410 30') === 'OUT26 410 30', 'linha boa intacta')
const semCpf = FATURA_COSERN_NOVA.replace('CPF: 123.4**.***-**', 'CPF: 123.4.')
const d = extrairDadosDoTexto(semCpf)
ok(d.numeroCliente === '001.234.567-89' && d.cpfCnpj !== '001.234.567-89', `CPF ilegível: UC não vira CPF (cpf=${d.cpfCnpj})`)
ok(temEssencialDaFatura({ consumoKwh: 397, distribuidora: 'COSERN' }), 'essencial: consumo + distribuidora')
ok(!temEssencialDaFatura({ consumoKwh: 0, distribuidora: 'COSERN' }) && !temEssencialDaFatura(null), 'sem consumo → reserva')

// ─── 2. OCR local de verdade (sem rede) ─────────────────────────────────────
secao('2 · OCR local (Tesseract, português)')
ok(/4\.0\.0_best_int$/.test(caminhoIdiomaPor()), 'modelo português vem do node_modules')
const pdf = await new Promise((resolve) => {
  const doc = new PDFDocument({ size: 'A4', margin: 30 }); const partes = []
  doc.on('data', (c) => partes.push(c)); doc.on('end', () => resolve(Buffer.concat(partes)))
  doc.fontSize(8).text(FATURA_COSERN_NOVA); doc.end()
})
const png = Buffer.from(mupdf.Document.openDocument(pdf, 'application/pdf').loadPage(0)
  .toPixmap(mupdf.Matrix.scale(200 / 72, 200 / 72), mupdf.ColorSpace.DeviceRGB, false, true).asPNG())
const ocr = await extrairTextoImagem(png)
ok(!ocr.erro && ocr.texto.length > 200, `OCR leu a imagem (confiança ${ocr.confianca})${ocr.erro ? ' — ' + ocr.erro : ''}`)
const x = extrairDadosDoTexto(normalizarTextoOCR(ocr.texto))
ok(x.nome === 'FULANO DE TAL TESTE', `nome (${x.nome})`)
ok(x.numeroCliente === '001.234.567-89', `UC (${x.numeroCliente})`)
ok(x.distribuidora === 'COSERN' && x.classificacao === 'B1', `COSERN B1 (${x.distribuidora} ${x.classificacao})`)
ok(x.consumoKwh === 397, `média 12 meses = 397 kWh (${x.consumoKwh})`)
ok(x.cep === '59000-000' && x.estado === 'RN', `CEP/UF (${x.cep} ${x.estado})`)
ok(temEssencialDaFatura(x), 'foto legível dispensa IA')
ok((await extrairTextoImagem(Buffer.alloc(0))).texto === '', 'imagem vazia: não lança')
await encerrarOCRImagem()

// ─── 3. Sem Gemini em dado de cliente ───────────────────────────────────────
secao('3 · Gemini fora da conta de energia')
const fatura = semComentarios(ler('controllers/faturaController.js'))
ok(!/gemini|GoogleGenerativeAI|generative-ai/i.test(fatura), 'faturaController não importa nem chama Gemini')
ok(/extrairTextoImagem/.test(fatura) && /extrairTextoPdfEscaneado/.test(fatura), 'foto e PDF escaneado: OCR local')
ok(!/X-Gemini-Key/i.test(readFileSync(path.resolve(SRC, '../../frontend/src/pages/Clientes.jsx'), 'utf8')), 'tela de clientes não envia chave Gemini')
ok(/NODE_ENV === 'production'/.test(fatura), 'debug da fatura (texto inteiro) fechado em produção')

// ─── 4. Erro interno não vaza em rota pública ───────────────────────────────
secao('4 · Rotas públicas')
const resp = (status) => {
  const r = { statusCode: status, corpo: undefined }
  r.json = (b) => { r.corpo = b; return r }
  return r
}
const erroInterno = console.error; console.error = () => {}
const r500 = resp(500); ocultarErroInterno({ method: 'GET', path: '/x' }, r500, () => {}); r500.json({ erro: 'E11000 duplicate key collection: clientes' })
console.error = erroInterno
ok(r500.corpo.erro === MENSAGEM_ERRO_PUBLICO, '500: mensagem genérica')
const r410 = resp(410); ocultarErroInterno({ method: 'GET', path: '/x' }, r410, () => {}); r410.json({ erro: 'Este link expirou.' })
ok(r410.corpo.erro === 'Este link expirou.', '4xx passa intacto')
const server = ler('server.js')
ok(/'\/api\/publico',[^\n]*ocultarErroInterno/.test(server) && /'\/api\/site', ocultarErroInterno/.test(server)
  && /'\/api\/calculadora',\s+ocultarErroInterno/.test(server), 'aplicado em /api/publico, /api/site e /api/calculadora')

// ─── 5. Retenção de IP ──────────────────────────────────────────────────────
secao('5 · IP apagado após 6 meses')
const agora = new Date('2026-12-20T12:00:00Z')
const velho = new Date(agora.getTime() - (PRAZO_IP_DIAS + 1) * 864e5)
const novo = new Date(agora.getTime() - 10 * 864e5)
const ac = anonimizarAcessos([{ timestamp: velho, ip: '1.2.3.4' }, { timestamp: novo, ip: '5.6.7.8' }], agora)
ok(ac[0].ip === null && ac[0].timestamp === velho, 'acesso antigo: IP apagado, data mantida')
ok(ac[1].ip === '5.6.7.8', 'acesso recente: IP mantido')
ok(PRAZO_IP_DIAS === 180, 'prazo = 6 meses (Marco Civil, art. 15)')
ok(anonimizarAcessos(null).length === 0, 'sem acessos: lista vazia')
ok(/anonimizarIpsAntigos/.test(ler('utils/arquivamentoPolicy.js')), 'rotina diária agendada')

// ─── 6. E-mail por empresa e logs ───────────────────────────────────────────
secao('6 · Cadastro e logs')
ok(!Cliente.schema.path('email').options.unique, 'e-mail sem unique global')
ok(Cliente.schema.indexes().some(([campos, op]) => op?.name === INDICE_EMAIL_POR_EMPRESA && op.unique && campos.empresa_id === 1 && campos.email_hash === 1),
  'índice único (empresa_id, email_hash) — Fase 2: e-mail cifrado')
ok(/migrarIndicesCliente/.test(ler('config/database.js')), 'migração do índice ao conectar')
ok(!/Body:`, req\.body/.test(ler('routes/projetosFV.js')), 'log do corpo do projeto removido')
ok(!/Token: \$\{tokenReset\}/.test(ler('routes/auth.js')), 'token de redefinição fora do log')
const clientes = semComentarios(ler('controllers/clientesController.js'))
ok(!/console\.\w+\([^)]*\(\$\{nome\}\)/.test(clientes) && !/req\.body\.email\)/.test(clientes), 'cadastro de cliente não loga nome/e-mail')

console.log(falhas === 0 ? '\nOK — medidas LGPD.' : `\n${falhas} falha(s).`)
process.exit(falhas === 0 ? 0 : 1)
