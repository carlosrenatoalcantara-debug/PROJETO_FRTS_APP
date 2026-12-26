/**
 * rotasRestantesProtegidas.check.js — auditoria de 2026-11-25, itens MÉDIO e BAIXO
 * (2026-12-13). Complementa rotasCalculoProtegidas.check.js.
 *
 * Trava: cálculos leves e kits exigem login; /api/integrations por nível
 * (decifrar chave = administrar); /api/reconectar só administrador e só POST;
 * /api/admin exige o cabeçalho em TODAS as rotas e recusa `?key=`;
 * /api/publico com limite por IP; tokens de proposta aleatórios (crypto);
 * login freado por falha, por conta e por IP; refresh recusa conta inativa;
 * "Esqueci a senha" existe, não revela conta e tem limite. Sem banco e sem rede.
 *
 *   node backend/src/dominio/__checks__/rotasRestantesProtegidas.check.js
 */
import http from 'node:http'
import path from 'node:path'
import crypto from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import express from 'express'

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
let falhas = 0
function ok(cond, nome) {
  if (!cond) falhas++
  console.log(`${cond ? '  ok   ' : '  FALHA'} ${nome}`)
}
const ler = (f) => readFileSync(path.join(SRC, f), 'utf8')

const CALCULOS = [
  ['/api/engenharia', 'rotasEngenharia', 'engenharia'], ['/api/string', 'rotasString', 'string'],
  ['/api/carga', 'rotasCarga', 'carga'], ['/api/orcamento', 'rotasOrcamento', 'orcamento'],
  ['/api/recomendacao', 'rotasRecomendacao', 'recomendacao'], ['/api/decisao', 'rotasDecisao', 'decisao'],
  ['/api/irradiancia', 'rotasIrradiancia', 'irradiancia'], ['/api/referencia', 'rotasReferencia', 'referencia'],
  ['/api/v1/kits', 'rotasKitsV1', 'kitsV1'],
]

// ── server.js ───────────────────────────────────────────────────────────────
const server = ler('server.js').split(/\r?\n/).filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
const montagem = (base) => server.filter((l) => l.includes('app.use(') && l.includes(`'${base}'`))
for (const [base, variavel] of CALCULOS) {
  const m = montagem(base)
  ok(m.length === 1 && new RegExp(`'${base.replace(/\//g, '\\/')}',\\s*CALCULO_TECNICO,\\s*${variavel}\\)`).test(m[0]), `server.js: ${base} com CALCULO_TECNICO`)
}
ok(/'\/api\/integrations',\s*INTEGRACOES,\s*rotasIntegrations/.test(montagem('/api/integrations')[0] ?? ''), 'server.js: /api/integrations com INTEGRACOES')
ok(/'\/api\/reconectar',\s*ADMINISTRADOR,/.test(montagem('/api/reconectar')[0] ?? ''), 'server.js: /api/reconectar só administrador')
ok(/'\/api\/publico',\s*limitarPorIp\(/.test(montagem('/api/publico')[0] ?? ''), 'server.js: /api/publico com limite por IP')
ok(/'\/api\/catalogo',.*QUALQUER_AREA/.test(montagem('/api/catalogo')[0] ?? ''), 'server.js: /api/catalogo/diagnostico exige login (flags seguem públicas)')
ok(!/reconectar[\s\S]{0,600}erro: erro\.message/.test(ler('server.js')), '/api/reconectar não devolve a mensagem do banco (host)')
ok(!/req\.query\.key/.test(ler('controllers/limpezaDesconhecidosController.js')), 'chave admin não é aceita na URL')
for (const f of ['services/EnvioPropostaService.js', 'controllers/projetosFVController.js']) {
  const t = ler(f)
  ok(t.includes('tokenPublicoAleatorio()') && !/const token = `\$\{/.test(t), `${f}: token de proposta via crypto`)
}

// ── App real, sem banco ─────────────────────────────────────────────────────
process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex')
process.env.JWT_REFRESH_SECRET = crypto.randomBytes(48).toString('hex')
process.env.ADMIN_API_KEY = crypto.randomBytes(24).toString('hex')
for (const k of Object.keys(process.env)) if (/GEMINI|GOOGLE_API|ANTHROPIC|CLAUDE_API|OPENAI|ZEPTO|ZOHO|SMTP/i.test(k)) delete process.env[k]

const { default: mongoose } = await import('mongoose')
const { decodificarUsuario } = await import('../../middleware/rbacMiddleware.js')
const G = await import('../../middleware/guardasDeArea.js')
const { permissoesEfetivas, podeBloco } = await import('../../services/rbacBlocos.js')
const { default: JWTService } = await import('../../security/jwt.js')
const { limitarPorIp } = await import('../../security/limitePorChave.js')
const { tokenPublicoAleatorio } = await import('../../utils/tokenPublico.js')
const { default: User } = await import('../../models/User.js')
const auth = await import('../../routes/auth-security.js')
const { default: rotasAdmin } = await import('../../routes/admin.js')
const { default: rotasIntegrations } = await import('../../routes/integrations.js')

// Banco "conectado" e usuários em memória, só para as rotas de login.
const contas = new Map()
const conta = (email, extra = {}) => {
  const u = {
    _id: new mongoose.Types.ObjectId(), email, nome: 'Teste', perfil: 'comercial', ativo: true,
    empresa_id: new mongoose.Types.ObjectId(), compararSenha: async (s) => s === 'Senha-Certa-123!',
    save: async () => u, ...extra,
  }
  contas.set(email, u); return u
}
User.findOne = async (filtro) => contas.get(filtro?.email) ?? null
User.findById = (id) => ({ select: () => ({ lean: async () => [...contas.values()].find((u) => String(u._id) === String(id)) ?? null }) })

const jwt = new JWTService()
const token = (role) => jwt.generateTokenPair({ id: new mongoose.Types.ObjectId().toString(), email: 'c@local.test', role, empresa_id: 'empresa-check' }).accessToken

const app = express()
app.set('trust proxy', true)
app.use(express.json())
app.use(decodificarUsuario)
for (const c of CALCULOS) {
  c.router = (await import(`../../routes/${c[2]}.js`)).default
  app.use(c[0], G.CALCULO_TECNICO, c.router)
}
app.use('/api/integrations', G.INTEGRACOES, rotasIntegrations)
app.use('/api/reconectar', G.ADMINISTRADOR, (req, res) => (req.method !== 'POST' ? res.status(405).end() : res.json({ status: 'simulado' })))
app.use('/api/admin', rotasAdmin)
app.use('/api/auth', auth.default)
app.use('/teste-limite', limitarPorIp({ max: 3, janelaMs: 60_000 }), (_req, res) => res.json({ ok: true }))
// Depois de importar todos os routers: modelo compilado com o banco "conectado" quebra.
Object.defineProperty(mongoose.connection, 'readyState', { get: () => 1, configurable: true })
const servidor = http.createServer(app)
await new Promise((pronto) => servidor.listen(0, '127.0.0.1', pronto))
const origem = `http://127.0.0.1:${servidor.address().port}`
const chamar = async (metodo, rota, { auth: tk, body, ip, headers = {} } = {}) => {
  const h = { ...headers }
  if (tk) h.Authorization = `Bearer ${tk}`
  if (body !== undefined) h['Content-Type'] = 'application/json'
  if (ip) h['X-Forwarded-For'] = ip
  const r = await fetch(origem + rota, { method: metodo, headers: h, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15000) })
  return { status: r.status, json: await r.json().catch(() => null) }
}
const rotasDe = (router) => router.stack.filter((c) => c.route)
  .flatMap((c) => Object.keys(c.route.methods).map((m) => [m.toUpperCase(), c.route.path.replace(/:(\w+)/g, '000000000000000000000000')]))

// Cálculos: anônimo 401 em todas as rotas.
for (const c of CALCULOS) {
  const abertas = []
  for (const [m, r] of rotasDe(c.router)) {
    const res = await chamar(m, c[0] + r, m === 'GET' ? {} : { body: {} })
    if (res.status !== 401) abertas.push(`${m} ${r}=${res.status}`)
  }
  ok(abertas.length === 0, `${c[0]}: anônimo 401${abertas.length ? ` — abertas: ${abertas.join(', ')}` : ''}`)
}

// Integrações: decifrar e gravar = administrar; listar = ver Configurações.
const PERFIS = ['administrador', 'diretor', 'engenheiro', 'tecnico', 'comercial', 'financeiro', 'visualizador']
{
  const erros = []
  for (const p of PERFIS) {
    const ef = permissoesEfetivas(p)
    const ver = podeBloco(ef, 'configuracoes', 'visualizar')
    const adm = podeBloco(ef, 'configuracoes', 'administrar')
    const lista = await chamar('GET', '/api/integrations/status', { auth: token(p) })
    const dec = await chamar('GET', '/api/integrations/keys/k1/decrypt', { auth: token(p) })
    const add = await chamar('POST', '/api/integrations/add-key', { auth: token(p), body: {} })
    if ((lista.status === 403) === ver) erros.push(`${p} status=${lista.status}`)
    if ((dec.status === 403) === adm) erros.push(`${p} decrypt=${dec.status}`)
    if ((add.status === 403) === adm) erros.push(`${p} add=${add.status}`)
  }
  ok(erros.length === 0, `integrations: listar = ver Configurações; decifrar e gravar = administrar${erros.length ? ` — ${erros.join(', ')}` : ''}`)
  ok((await chamar('GET', '/api/integrations/status')).status === 401, 'integrations: anônimo 401')
}

// Reconectar.
{
  const anon = await chamar('POST', '/api/reconectar')
  const negados = (await Promise.all(PERFIS.filter((p) => !podeBloco(permissoesEfetivas(p), 'configuracoes', 'administrar'))
    .map((p) => chamar('POST', '/api/reconectar', { auth: token(p) })))).every((r) => r.status === 403)
  const get = await chamar('GET', '/api/reconectar', { auth: token('administrador') })
  const post = await chamar('POST', '/api/reconectar', { auth: token('administrador') })
  ok(anon.status === 401 && negados && get.status === 405 && post.status === 200, 'reconectar: anônimo 401, não-admin 403, GET 405, admin POST passa')
}

// Admin: chave no cabeçalho em todas as rotas.
{
  const rotas = rotasDe(rotasAdmin)
  const semChave = await Promise.all(rotas.map(([m, r]) => chamar(m, '/api/admin' + r, { body: m === 'GET' ? undefined : {} })))
  const naUrl = await Promise.all(rotas.map(([m, r]) => chamar(m, `/api/admin${r}?key=${process.env.ADMIN_API_KEY}`, { body: m === 'GET' ? undefined : {} })))
  const errada = await chamar('GET', '/api/admin/status-limpeza', { headers: { 'x-admin-key': 'x'.repeat(48) } })
  ok(rotas.length === 9 && semChave.every((r) => r.status === 403), `admin: ${rotas.length} rotas, sem chave 403`)
  ok(naUrl.every((r) => r.status === 403), 'admin: chave em ?key= recusada (403)')
  ok(errada.status === 403, 'admin: chave errada 403')
}

// Limite por IP (o mesmo middleware de /api/publico).
{
  const r = []
  for (let i = 0; i < 4; i++) r.push((await chamar('GET', '/teste-limite', { ip: '10.9.9.9' })).status)
  const outro = await chamar('GET', '/teste-limite', { ip: '10.9.9.8' })
  ok(r.join() === '200,200,200,429' && outro.status === 200, `limitarPorIp: 4ª do mesmo IP 429, outro IP passa (${r.join()})`)
}

// IP real atrás da Vercel: só x-vercel-proxied-for (o -forwarded-for aceita valor do cliente).
{
  const r = []
  for (let i = 0; i < 4; i++) r.push((await chamar('GET', '/teste-limite', { ip: `18.230.25.${i}`, headers: { 'x-vercel-proxied-for': '186.236.214.75', 'x-vercel-forwarded-for': `1.2.3.${i}`, 'x-real-ip': `18.230.25.${i}` } })).status)
  const vizinho = await chamar('GET', '/teste-limite', { ip: '18.230.25.0', headers: { 'x-vercel-proxied-for': '186.236.214.76' } })
  const { ipDoCliente } = await import('../../security/ipDoCliente.js')
  ok(r.join() === '200,200,200,429' && vizinho.status === 200, `limite conta o visitante (x-vercel-proxied-for), não a borda nem o cabeçalho falsificável da Vercel (${r.join()}; vizinho ${vizinho.status})`)
  ok(ipDoCliente({ headers: { 'x-vercel-proxied-for': 'lixo', 'x-vercel-forwarded-for': '7.7.7.7', 'x-real-ip': '8.8.8.8' }, ip: '9.9.9.9' }) === '9.9.9.9', 'x-vercel-proxied-for inválido: cai no req.ip (os outros são ignorados)')
}

// Token de proposta.
{
  const t = Array.from({ length: 200 }, tokenPublicoAleatorio)
  ok(t.every((x) => /^[A-Za-z0-9_-]{32}$/.test(x)) && new Set(t).size === 200, 'token público: 32 caracteres base64url, sem repetição')
}

// Login: falha conta por conta (não por login certo) e trava no 6º erro.
{
  conta('ana@x.test'); conta('bia@x.test')
  const certo = []
  for (let i = 0; i < 7; i++) certo.push((await chamar('POST', '/api/auth/login', { body: { email: 'bia@x.test', password: 'Senha-Certa-123!' }, ip: '10.0.0.1' })).status)
  ok(certo.every((s) => s === 200), `7 logins certos seguidos do mesmo IP: todos 200 (antes travava no 6º)`)
  const errado = []
  for (let i = 0; i < 6; i++) errado.push((await chamar('POST', '/api/auth/login', { body: { email: 'ana@x.test', password: 'errada' }, ip: `10.0.1.${i}` })).status)
  ok(errado.slice(0, 5).every((s) => s === 401) && errado[5] === 429, `5 senhas erradas na mesma conta (IPs diferentes): a 6ª é 429 (${errado.join()})`)
  const certaDepois = await chamar('POST', '/api/auth/login', { body: { email: 'ana@x.test', password: 'Senha-Certa-123!' }, ip: '10.0.2.1' })
  ok(certaDepois.status === 429, 'conta travada recusa até a senha certa (sem adivinhação paralela)')
  conta('cris@x.test')
  const ok3 = []
  for (let i = 0; i < 3; i++) ok3.push((await chamar('POST', '/api/auth/login', { body: { email: 'cris@x.test', password: 'errada' }, ip: '10.0.3.1' })).status)
  const entra = await chamar('POST', '/api/auth/login', { body: { email: 'cris@x.test', password: 'Senha-Certa-123!' }, ip: '10.0.3.1' })
  ok(entra.status === 200, 'login certo depois de 3 erros: entra, e zera a contagem da conta')

  // Refresh: conta desativada não renova. (Sem banco: nenhuma sessão encerrada; o Sair é coberto por segurancaEtapa3.check.js.)
  const { SessaoRevogada } = await import('../../models/SessaoRevogada.js')
  SessaoRevogada.exists = async () => null
  const refresh = entra.json?.refreshToken
  const r1 = await chamar('POST', '/api/auth/refresh', { body: { refreshToken: refresh } })
  contas.get('cris@x.test').ativo = false
  const r2 = await chamar('POST', '/api/auth/refresh', { body: { refreshToken: refresh } })
  ok(r1.status === 200 && r2.status === 401 && r2.json?.code === 'USER_INACTIVE', `refresh: ativa renova (${r1.status}), desativada 401 (${r2.status})`)
}

// "Esqueci a senha".
{
  const dani = conta('dani@x.test')
  const existe = await chamar('POST', '/api/auth/reset-password', { body: { email: 'dani@x.test' }, ip: '10.0.4.1' })
  const naoExiste = await chamar('POST', '/api/auth/reset-password', { body: { email: 'ninguem@x.test' }, ip: '10.0.4.2' })
  ok(existe.status === 200 && naoExiste.status === 200 && existe.json?.mensagem === naoExiste.json?.mensagem,
    'reset-password: mesma resposta exista ou não a conta')
  ok(typeof dani.reset_token_hash === 'string' && dani.reset_token_expira > new Date() && dani.reset_token_usado === false,
    'reset-password: conta real recebe token de uso único (30 min)')
  const mais = []
  for (let i = 0; i < 3; i++) mais.push((await chamar('POST', '/api/auth/reset-password', { body: { email: 'dani@x.test' }, ip: `10.0.5.${i}` })).status)
  ok(mais.join() === '200,200,429', `reset-password: 3 por hora por conta (${mais.join()})`)
  const ip = []
  for (let i = 0; i < 6; i++) ip.push((await chamar('POST', '/api/auth/reset-password', { body: { email: `p${i}@x.test` }, ip: '10.0.6.1' })).status)
  ok(ip[4] === 200 && ip[5] === 429, `reset-password: 5 por hora por IP (${ip.join()})`)
  const redef = []
  for (let i = 0; i < 21; i++) redef.push((await chamar('POST', '/api/auth/redefinir-senha', { body: { token: 'x', novaSenha: 'curta' }, ip: '10.0.7.1' })).status)
  ok(redef[19] === 400 && redef[20] === 429, 'redefinir-senha: 20 tentativas por hora por IP')
}

servidor.close()
console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo ok')
process.exit(falhas ? 1 : 0)
