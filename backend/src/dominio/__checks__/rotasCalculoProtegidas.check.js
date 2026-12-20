/**
 * rotasCalculoProtegidas.check.js — auditoria de 2026-11-25, itens ALTO.
 *
 * Quatro cálculos eram anônimos e um único POST derrubava (falta de memória) ou
 * travava o servidor: /api/bess/dimensionar, /api/projeto/simular,
 * /api/unifilar/fv/gerar e /api/dimensionamento/strings. /api/upload/fatura
 * gravava arquivo de anônimo em disco; /api/calculadora (pública) gravava leads
 * sem limite.
 *
 * Trava: o server.js monta os quatro com CALCULO_TECNICO; anônimo recebe 401 em
 * todas as rotas deles; os 7 perfis continuam usando; as entradas que derrubavam
 * o processo voltam recusadas em menos de 1 s; as legítimas seguem calculando;
 * upload e authv2 não existem mais; a calculadora segue pública, mas com corpo
 * de até 10 KB, campos curtos e limite por IP. Sem banco e sem rede.
 *
 *   node --max-old-space-size=256 backend/src/dominio/__checks__/rotasCalculoProtegidas.check.js
 */
import http from 'node:http'
import path from 'node:path'
import crypto from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import express from 'express'

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
let falhas = 0
function ok(cond, nome) {
  if (!cond) falhas++
  console.log(`${cond ? '  ok   ' : '  FALHA'} ${nome}`)
}

const ALVOS = [
  { base: '/api/bess', variavel: 'rotasBESS', arquivo: 'bess' },
  { base: '/api/projeto', variavel: 'rotasProjeto', arquivo: 'projeto' },
  { base: '/api/unifilar', variavel: 'rotasUnifilar', arquivo: 'unifilar' },
  { base: '/api/dimensionamento', variavel: 'rotasDimensionamento', arquivo: 'dimensionamento' },
]

// ── server.js ───────────────────────────────────────────────────────────────
const linhas = readFileSync(path.join(SRC, 'server.js'), 'utf8').split(/\r?\n/)
const ativa = (l) => !/^\s*(\/\/|\*|\/\*)/.test(l)
const indice = (trecho) => linhas.findIndex((l) => ativa(l) && l.includes(trecho))
const decodifica = indice('app.use(decodificarUsuario)')
for (const { base, variavel } of ALVOS) {
  const montagens = linhas.map((l, i) => [l, i]).filter(([l]) => ativa(l) && l.includes('app.use(') && l.includes(`'${base}'`))
  ok(montagens.length === 1 && new RegExp(`app\\.use\\('${base}',\\s*CALCULO_TECNICO,\\s*${variavel}\\)`).test(montagens[0][0])
    && montagens[0][1] > decodifica && decodifica >= 0, `server.js: ${base} montada uma vez, com CALCULO_TECNICO`)
}
ok(indice("'/api/upload'") === -1 && !existsSync(path.join(SRC, 'routes/upload.js')) && !existsSync(path.join(SRC, 'middleware/upload.js')),
  'upload anônimo (/api/upload) não existe mais')
ok(!existsSync(path.join(SRC, 'routes/authv2.js')) && !existsSync(path.join(SRC, 'controllers/authController.js')),
  'arquivos do authv2 removidos')
const corpoCalc = indice("app.use('/api/calculadora', corpoCalculadora)")
ok(corpoCalc >= 0 && corpoCalc < indice("app.use(express.json({ limit: '50mb' }))"),
  'server.js: corpo da calculadora (10 KB) lido antes do parser de 50 MB')
ok(/app\.use\('\/api\/calculadora',\s*(?:ocultarErroInterno,\s*)?rotasCalculadora\)/.test(linhas.find((l) => ativa(l) && l.includes('rotasCalculadora)')) ?? ''),
  'server.js: /api/calculadora continua pública (sem login)')

// ── App com os módulos reais ────────────────────────────────────────────────
process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex')
process.env.JWT_REFRESH_SECRET = crypto.randomBytes(48).toString('hex')
const { decodificarUsuario } = await import('../../middleware/rbacMiddleware.js')
const { CALCULO_TECNICO } = await import('../../middleware/guardasDeArea.js')
const { default: JWTService } = await import('../../security/jwt.js')
const { Lead } = await import('../../models/Lead.js')
const calc = await import('../../routes/calculadora.js')
let leadsGravados = 0
Lead.prototype.save = async function () { leadsGravados++; return this }   // sem banco

const jwt = new JWTService()
const token = (role) => jwt.generateTokenPair({ id: 'check', email: 'check@local.test', role, empresa_id: 'empresa-check' }).accessToken
const PERFIS = ['administrador', 'diretor', 'engenheiro', 'tecnico', 'comercial', 'financeiro', 'visualizador']

const app = express()
app.use('/api/calculadora', calc.corpoCalculadora)
app.use(express.json({ limit: '50mb' }))
app.use(decodificarUsuario)
for (const a of ALVOS) {
  a.router = (await import(`../../routes/${a.arquivo}.js`)).default
  app.use(a.base, CALCULO_TECNICO, a.router)
}
app.use('/api/calculadora', calc.default)
app.use((err, _req, res, _next) => res.status(err.status || 500).json({ erro: err.type || err.message }))
const servidor = http.createServer(app)
await new Promise((pronto) => servidor.listen(0, '127.0.0.1', pronto))
const origem = `http://127.0.0.1:${servidor.address().port}`
const chamar = async (metodo, rota, { auth, body, ip } = {}) => {
  const headers = {}
  if (auth) headers.Authorization = `Bearer ${auth}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (ip) headers['X-Forwarded-For'] = ip
  const inicio = Date.now()
  const r = await fetch(origem + rota, { method: metodo, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(10000) })
  return { status: r.status, json: await r.json().catch(() => null), ms: Date.now() - inicio }
}
app.set('trust proxy', true)

// ── Anônimo: 401 em todas as rotas dos quatro routers ───────────────────────
for (const { base, router } of ALVOS) {
  const rotas = router.stack.filter((c) => c.route).flatMap((c) => Object.keys(c.route.methods).map((m) => [m.toUpperCase(), c.route.path]))
  const abertas = []
  for (const [metodo, rota] of rotas) {
    const r = await chamar(metodo, base + rota, metodo === 'GET' ? {} : { body: {} })
    if (r.status !== 401) abertas.push(`${metodo} ${rota}=${r.status}`)
  }
  ok(rotas.length > 0 && abertas.length === 0, `${base}: ${rotas.length} rotas, anônimo 401${abertas.length ? ` — abertas: ${abertas.join(', ')}` : ''}`)
}

// ── Os 7 perfis continuam calculando (POST não é tratado como edição) ───────
{
  const negados = []
  for (const perfil of PERFIS) {
    const r = await chamar('POST', '/api/bess/dimensionar', { auth: token(perfil), body: { carga_kw: 5, horas_backup: 4 } })
    if (r.status !== 200) negados.push(`${perfil}=${r.status}`)
  }
  ok(negados.length === 0, `7 perfis calculam BESS${negados.length ? ` — ${negados.join(', ')}` : ''}`)
}

// ── Entradas que derrubavam o servidor: recusadas, e rápido ─────────────────
const T = token('engenheiro')
const STRINGS_INLINE = (qtd, voc) => ({
  qtd_modulos_total: qtd,
  modulo: { especificacoes: { voc, vmpp: voc * 0.82, isc: 14, impp: 13, potencia_w: 550, coef_temp_voc: -0.28 } },
  inversor: { especificacoes: { voc_max_dc: 1000, mppt_min_v: 1e-9, mppt_max_v: 1000, n_mppts: 2, corrente_isc_max: 25, potencia_kw: 10 } },
})
const ATAQUES = [
  ['bess anos_simulacao 1e9', '/api/bess/dimensionar', { carga_kw: 1, horas_backup: 1, anos_simulacao: 1e9 }, (r) => r.status === 400],
  ['projeto 1e10 módulos', '/api/projeto/simular', { strings: { modulos: 1e10, modulo: { pmpp: 550, voc: 50, vmpp: 41 }, inversor: { potenciaKW: 5, vocMax: 1000, mpptMin: 80, mpptMax: 950, nMppts: 1, nStringsTotal: 1e10 } } }, (r) => r.status === 200 && r.json?.strings === null],
  ['projeto nMppts 1e10', '/api/projeto/simular', { strings: { modulos: 20, modulo: { pmpp: 550, voc: 50, vmpp: 41 }, inversor: { potenciaKW: 5, vocMax: 1000, mpptMin: 80, mpptMax: 950, nMppts: 1e10, nStringsTotal: 1 } } }, (r) => r.status === 200 && r.json?.strings === null],
  ['projeto Voc minúsculo', '/api/projeto/simular', { strings: { modulos: 20, modulo: { pmpp: 550, voc: 1e-9, vmpp: 1e-9 }, inversor: { potenciaKW: 5, vocMax: 1000, mpptMin: 1e-9, mpptMax: 950, nMppts: 2, nStringsTotal: 4 } } }, (r) => r.status === 200 && r.json?.strings === null],
  ['unifilar strings {length: 1e9}', '/api/unifilar/fv/gerar', { paineis: 1, inversor: {}, strings: { length: 1e9 } }, (r) => r.status === 400],
  ['unifilar 1e9 painéis', '/api/unifilar/fv/gerar', { paineis: 1e9, inversor: {}, strings: [{}] }, (r) => r.status === 400],
  ['strings Voc minúsculo', '/api/dimensionamento/strings', STRINGS_INLINE(20, 1e-9), (r) => r.json?.ok === false && r.json?.alertas?.[0]?.codigo === 'ENTRADA_FORA_DO_LIMITE'],
  ['strings 1e12 módulos', '/api/dimensionamento/strings', STRINGS_INLINE(1e12, 49.5), (r) => r.json?.ok === false && r.json?.alertas?.[0]?.codigo === 'ENTRADA_FORA_DO_LIMITE'],
]
for (const [nome, rota, body, recusou] of ATAQUES) {
  const r = await chamar('POST', rota, { auth: T, body })
  ok(recusou(r) && r.ms < 1000, `${nome}: recusado em ${r.ms} ms (status ${r.status})`)
}

// ── Entradas legítimas seguem iguais ────────────────────────────────────────
{
  const bess = await chamar('POST', '/api/bess/dimensionar', { auth: T, body: { carga_kw: 5, horas_backup: 4, anos_simulacao: 25 } })
  ok(bess.status === 200, 'BESS legítimo (25 anos): 200')
  const proj = await chamar('POST', '/api/projeto/simular', { auth: T, body: { strings: { modulos: 20, modulo: { pmpp: 550, voc: 49.5, vmpp: 41.6 }, inversor: { potenciaKW: 10, vocMax: 1000, mpptMin: 160, mpptMax: 950, nMppts: 2, nStringsTotal: 4 } } } })
  ok(proj.status === 200 && proj.json?.strings?.totalModulos >= 20, `simulação legítima (20 módulos): ${proj.json?.strings?.paineisPorString}/string`)
  const uni = await chamar('POST', '/api/unifilar/fv/gerar', { auth: T, body: { paineis: 20, inversor: { potenciaKW: 10, modelo: 'X' }, strings: [{}, {}] } })
  ok(uni.status === 200 && uni.json?.especificacoes?.painelsPorString === 10, 'unifilar legítimo (20 painéis, 2 strings): 200')
  const str = await chamar('POST', '/api/dimensionamento/strings', { auth: T, body: STRINGS_INLINE(20, 49.5) })
  ok(str.status === 200 && str.json?.configuracao?.n_modulos_serie === 10, `strings legítimas (20 módulos): ${str.json?.configuracao?.n_modulos_serie} em série`)
}

// ── Calculadora: pública, mas com freio ─────────────────────────────────────
{
  const lead = (email, extra = {}) => ({ nome: 'Fulano', email, telefone: '84999990000', cidade: 'Natal', consumoMedio: 400, sistemaKwp: 3.2, economiaAnual: 3000, ...extra })
  const r1 = await chamar('POST', '/api/calculadora', { body: lead('a@x.test'), ip: '10.0.0.1' })
  ok(r1.status === 201 && leadsGravados === 1, 'calculadora sem login: 201 e grava')
  const grande = await chamar('POST', '/api/calculadora', { body: lead('b@x.test', { lixo: 'x'.repeat(11 * 1024) }), ip: '10.0.0.2' })
  ok(grande.status === 413, `corpo acima de 10 KB: 413 (veio ${grande.status})`)
  const longo = await chamar('POST', '/api/calculadora', { body: lead('c@x.test', { nome: 'x'.repeat(121) }), ip: '10.0.0.3' })
  ok(longo.status === 400, 'nome acima de 120 caracteres: 400')
  const repetido = await chamar('POST', '/api/calculadora', { body: lead('d@x.test'), ip: '10.0.0.1' })
  ok(repetido.status === 429, 'mesmo IP em menos de 10 s: 429')
  const antes = leadsGravados
  let ultimo = null
  for (let i = 0; i < 4; i++) ultimo = await chamar('POST', '/api/calculadora', { body: lead('mesmo@x.test'), ip: `10.1.0.${i}` })
  ok(leadsGravados - antes === 3 && ultimo.status === 429, 'mesmo e-mail: 3 por hora, o 4º recebe 429')
}

servidor.close()
console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo ok')
process.exit(falhas ? 1 : 0)
