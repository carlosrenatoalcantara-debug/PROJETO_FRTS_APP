// 🔧 POLYFILL BOOTSTRAP — MUST be FIRST, executes before imports
// Minimal polyfills for pdfjs-dist DOM API requirements
if (!globalThis.DOMMatrix) {
  globalThis.DOMMatrix = class DOMMatrix {
    constructor() { this.a = this.b = this.c = this.f = 0; this.d = this.e = 1 }
    multiply() { return this }
    inverse() { return this }
    transformPoint() { return { x: 0, y: 0 } }
  }
}
if (!globalThis.ImageData) {
  globalThis.ImageData = class ImageData {
    constructor(data, width, height) { this.data = data; this.width = width; this.height = height }
  }
}
if (!globalThis.Path2D) {
  globalThis.Path2D = class Path2D {
    constructor() {}
    addPath() {}
    closePath() {}
    moveTo() {}
    lineTo() {}
    bezierCurveTo() {}
    quadraticCurveTo() {}
    arc() {}
    arcTo() {}
    ellipse() {}
    rect() {}
  }
}
if (!globalThis.HTMLCanvasElement) {
  globalThis.HTMLCanvasElement = class HTMLCanvasElement {
    getContext() { return {} }
    toDataURL() { return '' }
  }
}
if (!globalThis.HTMLImageElement) {
  globalThis.HTMLImageElement = class HTMLImageElement {
    constructor() { this.src = ''; this.width = this.height = 0 }
  }
}
if (!globalThis.CanvasRenderingContext2D) {
  globalThis.CanvasRenderingContext2D = class CanvasRenderingContext2D {
    fillRect() {}
    clearRect() {}
    fillText() {}
    drawImage() {}
    createImageData() { return new globalThis.ImageData([], 0, 0) }
    getImageData() { return new globalThis.ImageData([], 0, 0) }
    stroke() {}
    fill() {}
    beginPath() {}
    closePath() {}
    clip() {}
  }
}
// ✅ Polyfills ready

import 'dotenv/config'
import express from 'express'
import cors from 'cors'
// Restart trigger
import path from 'path'
import { fileURLToPath } from 'url'
import mongoose from './config/database.js'
import { conectarBD } from './config/database.js'
// FV-INFRA-058: fonte única da origem pública e da allowlist de CORS.
import { opcoesCors, origemPermitida, resumoOrigens } from './config/origens.js'

// 🔐 Security modules
import { setupSecurityHeaders, secureErrorHandler } from './security/security-headers.js'
import { authenticateToken, auditLogger } from './security/auth-middleware.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
import { inicializarCRM } from './seeds/crmInitialData.js'
import { agendarTarefasManutencao } from './utils/arquivamentoPolicy.js'
import rotasClientes   from './routes/clientes.js'
import rotasProjetosFV from './routes/projetosFV.js'
import rotasInstalacoes from './routes/instalacoes.js'   // S4A — write path do Aggregate Root Instalacao
import rotasPublico from './routes/publico.js'
import { ocultarErroInterno } from './middleware/ocultarErroInterno.js'
import rotasSite from './routes/site.js'   // formulários do site institucional (CORS próprio)
import rotasEmpresa from './routes/empresa.js'
import rotasNotificacoes from './routes/notificacoes.js'
import rotasGestao from './routes/gestao.js'
import rotasAtivos from './routes/ativos.js'   // P1-ASSET-CORE-01
import rotasEi360 from './routes/ei360.js'   // EI360-01 foundation
import rotasCharge from './routes/charge.js'   // Forte Charge — carregadores
import rotasChargePortal from './routes/chargePortal.js'   // Forte Charge — carregadores
import rotasPainel from './routes/painel.js'
import rotasAlertCenter from './routes/alertcenter.js'   // S8.8
import rotasCatalogoDiagnostico from './routes/catalogoDiagnostico.js'  // CAT-P0-UNIFY
import {
  decodificarUsuario, exigirOrganizacao,
  protegerBloco, protegerProjetosFV, protegerProjetosEV, permissoesDaRequisicao,
} from './middleware/rbacMiddleware.js'

import {
  CADASTRO, PAINEL_FV, CATALOGO, CONFIGURACOES, IA, EMPRESA, GESTAO, PAINEL, TEMPLATES,
  CALCULO_TECNICO, INTEGRACOES, ADMINISTRADOR, QUALQUER_AREA,
} from './middleware/guardasDeArea.js'
import rotasTemplates from './routes/templates.js'   // 2026-12-05 — templates de documento

import rotasProjetosEV from './routes/projetosEV.js'
import rotasDashboard  from './routes/dashboard.js'
// ⚠️ Parser routes loaded lazily AFTER polyfills to prevent DOMMatrix ReferenceError
// import rotasEquipamentos from './routes/equipamentos.js'
import rotasEngenharia   from './routes/engenharia.js'
import rotasString       from './routes/string.js'
import rotasCarga        from './routes/carga.js'
import rotasBESS         from './routes/bess.js'
import rotasFinanceiro   from './routes/financeiro.js'
import rotasOrcamento    from './routes/orcamento.js'
import rotasCRM          from './routes/crm.js'
import rotasProjeto      from './routes/projeto.js'
import rotasRecomendacao from './routes/recomendacao.js'
import rotasDecisao      from './routes/decisao.js'
// import rotasDatasheet    from './routes/datasheet.js'
import rotasAdmin        from './routes/admin.js'
import rotasUnifilar     from './routes/unifilar.js'
import rotasIrradiancia  from './routes/irradiancia.js'
import rotasReferencia   from './routes/referencia.js'   // P1-COSERN-REFERENCE-TOPOLOGIES-01
import rotasHomologacao  from './routes/homologacao.js'
import rotasProposta     from './routes/proposta.js'
// import rotasFatura       from './routes/fatura.js'
import rotasBeneficiarias from './routes/beneficiarias.js'
import rotasAuth         from './routes/auth.js'
import { corpoPorSessao } from './middleware/corpoPorSessao.js'
import rotasCalculadora, { corpoCalculadora } from './routes/calculadora.js'
// import rotasCarregadoresEV from './routes/carregadoresEV.js'
// import rotasParecerAcesso from './routes/pareceracesso.js'
import rotasAuthSegura   from './routes/auth-security.js'  // 🔐 Novo sistema de autenticação seguro
import rotasIntegrations from './routes/integrations.js'   // 🔐 Gerenciamento seguro de chaves de API
import rotasDimensionamento from './routes/dimensionamento.js'  // 🌞 Motor de dimensionamento FV (S1)
import rotasAdminCatalogo from './routes/adminCatalogo.js'      // 🧪 Qualidade do catálogo técnico (S2.6.1)
import rotasKitsV1       from './routes/kitsV1.js'              // 🔍 Motor de Recomendação de Kits FV (S2.14)
import rotasMateriais    from './routes/materiais.js'           // 📦 Catálogo Mestre de Materiais (P0-CATALOGO Fase 1)
import rotasCategoriasMaterial from './routes/categoriasMaterial.js'  // 📦 Templates de Categoria (P0-CATALOGO Fase 2A)
// import rotasBillIntake   from './routes/billIntakeRoutes.js'   // 📋 Bill intake + parser (S3.1) — BLOCKED by pdfjs-dist
import errorHandler      from './middleware/errorHandler.js'
import { limitarPorIp } from './security/limitePorChave.js'

const app  = express()
const PORT = process.env.PORT || 5001

// 🔐 S4.3.1: trust proxy — atrás de Vercel/Railway, req.ip passa a refletir o
// IP real do cliente (primeiro item do X-Forwarded-For) em vez do proxy.
// Necessário para a trilha de auditoria de assinaturas comerciais.
app.set('trust proxy', true)

/**
 * FV-INFRA-058 — CORS por allowlist EXATA, vinda de `config/origens`.
 *
 * O que havia aqui aceitava qualquer origem cujo TEXTO contivesse `localhost`.
 * Com `credentials: true`, `https://localhost.dominio-malicioso.com` passava e
 * podia ler respostas autenticadas. A comparação agora é de origem canônica
 * contra um conjunto; a origem de produção deixou de ser literal no código e
 * passa a vir de `APP_URL`/`CORS_ORIGENS`.
 */
const corsOptions = opcoesCors({
  aoRecusar: (origem) => console.warn(`⚠️ CORS: origem recusada: ${origem}`),
})

// Site institucional: CORS próprio, sem credenciais — antes do CORS do app.
app.use('/api/site', ocultarErroInterno, rotasSite)

app.use(cors(corsOptions))

// 🔐 Security headers (Helmet.js, HSTS, CSP, etc)
setupSecurityHeaders(app)

// /api/calculadora é pública: corpo de até 10 KB, lido antes do parser de 50 MB.
app.use('/api/calculadora', corpoCalculadora)

// 🔑 S7.2.1: decodifica usuário (JWT) de forma não-bloqueante → req.auth
// Antes do corpo: só o cabeçalho é lido, e o limite de tamanho depende da sessão.
app.use(decodificarUsuario)

// Corpo até 50 MB (PDFs) com sessão; 1 MB sem sessão.
app.use(corpoPorSessao())

// 📋 Audit logging for all requests (já enriquecido com req.auth quando presente)
app.use(auditLogger)

/**
 * Header CORS explícito, como reforço ao middleware `cors` acima.
 *
 * FV-INFRA-058: este bloco tinha a MESMA falha de substring do `corsOptions`
 * (`origin?.includes('localhost')`) e, por escrever `Access-Control-Allow-Origin`
 * diretamente, anulava qualquer fechamento feito no middleware. Agora usa a
 * mesma allowlist exata — os dois caminhos não podem discordar.
 */
app.use((req, res, next) => {
  const origin = req.headers.origin
  if (origin && origemPermitida(origin)) {
    res.header('Access-Control-Allow-Origin', origin)
    res.header('Access-Control-Allow-Credentials', 'true')
    res.header('Access-Control-Allow-Methods', 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS')
    res.header('Access-Control-Allow-Headers', 'Content-Type,Authorization')
  }
  next()
})

// Log de requisições para debug
app.use((req, res, next) => {
  console.log(`📍 ${req.method} ${req.path}`)
  next()
})

app.use('/api/health', (_req, res) => {
  // Mongoose readyState: 0=disconnected, 1=connected, 2=connecting, 3=disconnecting
  // ⚠️ Mapeamento corrigido — versão anterior tinha 1↔2 invertidos (label dizia "conectando" para state CONECTADO)
  const mongoState = ['desconectado', 'conectado', 'conectando', 'desconectando']
  const estado = mongoose.connection.readyState
  res.json({
    status: 'ok',
    servico: 'Forte Solar API',
    mongodb: mongoState[estado] || 'desconhecido',
    mongodbState: estado,
  })
})

app.use('/api/reconectar', ADMINISTRADOR, async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ erro: 'Use POST.' })
  try {
    if (mongoose.connection.readyState === 1) {
      return res.json({ status: 'já conectado' })
    }
    await mongoose.disconnect()
    await mongoose.connect(process.env.MONGODB_URI, {
      serverSelectionTimeoutMS: 15000,
      connectTimeoutMS: 15000,
    })
    res.json({ status: 'conectado com sucesso' })
  } catch (erro) {
    console.error('[reconectar] falhou:', erro.message)
    res.status(500).json({ status: 'falhou' })   // a mensagem trazia o host do banco
  }
})
// 🔐 Usar nova rota de autenticação segura
app.use('/api/auth',         rotasAuthSegura)
// /api/authv2 foi desmontada em 2026-11-25: o cadastro era anônimo, aceitava `perfil`
// do corpo e devolvia token de administrador; o login não limitava tentativas nem
// recusava usuário inativo. Contas novas entram por convite, em /api/gestao.
// 🔐 Gerenciamento seguro de integrações (APIs, chaves)
app.use('/api/integrations', INTEGRACOES, rotasIntegrations)
// 🌞 Motor de dimensionamento FV (Sprint 1 — sem efeito em dados existentes)
app.use('/api/dimensionamento', CALCULO_TECNICO, rotasDimensionamento)
// 🧪 Catálogo técnico — qualidade (S2.6.1 — endpoint admin de leitura)
app.use('/api/admin/catalogo', CATALOGO, rotasAdminCatalogo)
app.use('/api/materiais',      CATALOGO, exigirOrganizacao, rotasMateriais)
app.use('/api/categorias-material', CATALOGO, exigirOrganizacao, rotasCategoriasMaterial)
// 🔍 Motor de Recomendação de Kits FV (S2.14 — read-only analítico)
app.use('/api/v1/kits',        CALCULO_TECNICO, rotasKitsV1)
// app.use('/api/auth-legacy', rotasAuth)  // Rota antiga desabilitada
app.use('/api/calculadora',  ocultarErroInterno, rotasCalculadora)
// app.use('/api/carregadores-ev', rotasCarregadoresEV)  // ⚠️ DISABLED: pdfjs-dist blocker
app.use('/api/dashboard',    PAINEL_FV, exigirOrganizacao, rotasDashboard)
app.use('/api/clientes',     CADASTRO, exigirOrganizacao, rotasClientes)
app.use('/api/projetos-fv',  protegerProjetosFV, exigirOrganizacao, rotasProjetosFV)
app.use('/api/instalacoes',  protegerBloco('fv.engenharia'), exigirOrganizacao, rotasInstalacoes)   // S4A — Instalacao (isolado)
app.use('/api/publico',      limitarPorIp({ max: 300, janelaMs: 10 * 60 * 1000 }), ocultarErroInterno, rotasPublico)   // S5 — leitura pública (sem RBAC, é público)
app.use('/api/empresa',      EMPRESA, rotasEmpresa)   // S7.1
app.use('/api/notificacoes', exigirOrganizacao, rotasNotificacoes)   // sino — só os próprios avisos
app.use('/api/templates',    TEMPLATES, exigirOrganizacao, rotasTemplates)
// As permissões da própria pessoa — a interface usa para mostrar/ocultar.
app.get('/api/minhas-permissoes', async (req, res) => {
  if (!req.auth) return res.status(401).json({ erro: 'Autenticação obrigatória.', codigo: 'NAO_AUTENTICADO' })
  try {
    res.json({ sucesso: true, perfil: req.auth.perfil, efetivas: await permissoesDaRequisicao(req) })
  } catch (e) { res.status(500).json({ erro: e.message }) }
})
app.use('/api/gestao',       GESTAO, exigirOrganizacao, rotasGestao)    // S7.2
app.use('/api/ativos',       protegerBloco('fv.engenharia'), exigirOrganizacao, rotasAtivos)    // P1-ASSET-CORE-01 — Gêmeo Digital
app.use('/api/ei360',        protegerBloco('fv.engenharia'), exigirOrganizacao, rotasEi360)  // EI360-01 — módulo nativo, tenant-scoped
app.use('/api/charge',       protegerBloco('charge'), exigirOrganizacao, rotasCharge)   // Forte Charge — prestação de contas dos carregadores
app.use('/api/charge-portal', ocultarErroInterno, rotasChargePortal)   // Forte Charge — síndico, com sessão própria (fora do login da equipe)
app.use('/api/painel',       PAINEL, exigirOrganizacao, rotasPainel)    // S7.3 — painel executivo, health, auditoria
app.use('/api/alertcenter',  PAINEL_FV, exigirOrganizacao, rotasAlertCenter)  // S8.8 — AlertCenter unificado
app.use('/api/catalogo',     (req, res, next) => (req.path === '/flags' ? next() : QUALQUER_AREA(req, res, next)), rotasCatalogoDiagnostico)  // flags: liga/desliga de tela, lidas antes do login  // CAT-P0-UNIFY — diagnóstico (read-only)
app.use('/api/projetos-ev',  protegerProjetosEV, exigirOrganizacao, rotasProjetosEV)
app.use('/api/engenharia',   CALCULO_TECNICO, rotasEngenharia)
app.use('/api/string',       CALCULO_TECNICO, rotasString)
app.use('/api/carga',        CALCULO_TECNICO, rotasCarga)
app.use('/api/bess',         CALCULO_TECNICO, rotasBESS)
// Simulador financeiro de venda: cálculo puro, para quem vende ou cuida do caixa.
app.use('/api/financeiro',   protegerBloco(['fv.comercial', 'ev.comercial', 'financeiro'], { modo: 'qualquer', acao: 'visualizar' }), rotasFinanceiro)
app.use('/api/orcamento',    CALCULO_TECNICO, rotasOrcamento)
app.use('/api/crm',          CADASTRO, exigirOrganizacao, rotasCRM)
app.use('/api/projeto',      CALCULO_TECNICO, rotasProjeto)
app.use('/api/recomendacao', CALCULO_TECNICO, rotasRecomendacao)
app.use('/api/decisao',      CALCULO_TECNICO, rotasDecisao)
app.use('/api/admin',        rotasAdmin)
app.use('/api/unifilar',     CALCULO_TECNICO, rotasUnifilar)
app.use('/api/irradiancia',  CALCULO_TECNICO, rotasIrradiancia)
app.use('/api/referencia',   CALCULO_TECNICO, rotasReferencia)   // biblioteca de topologias de referência
app.use('/api/projetos-fv/:projetoId/homologacao', protegerBloco('fv.homologacao'), exigirOrganizacao, rotasHomologacao)
app.use('/api/projetos-fv/:projetoId/proposta', protegerBloco('fv.comercial'), exigirOrganizacao, rotasProposta)
app.use('/api/projetos-fv/:id/beneficiarias', protegerBloco('fv.cadastro'), exigirOrganizacao, rotasBeneficiarias)
// app.use('/api/fatura', rotasFatura)  // ⚠️ LAZY LOADED after polyfills
// app.use('/api/parecer-acesso', rotasParecerAcesso)  // ⚠️ DISABLED: pdfjs-dist blocker
// app.use('/api/bills', rotasBillIntake)  // ⚠️ DISABLED: pdfjs-dist blocker

// ✅ Servir frontend compilado
const distPath = path.join(__dirname, '../public/dist')
app.use(express.static(distPath))

// Rota catch-all para SPA - serve index.html para rotas não encontradas
// ⚠️ FIX cirúrgico: rotas /api/* registradas via lazy load (equipamentos, datasheet, fatura)
//    são adicionadas DEPOIS deste catch-all. Sem next(), ficavam pendurando.
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api')) {
    return next()
  }
  return res.sendFile(path.join(distPath, 'index.html'))
})

// 🔐 Secure error handler (não expõe stack traces em produção)
app.use(secureErrorHandler)

// Fallback do error handler padrão
app.use(errorHandler)

// Iniciar servidor e conectar ao banco de dados
async function iniciarServidor() {
  const bdConectada = await conectarBD()

  if (!bdConectada) {
    console.warn('⚠️  Continuando sem MongoDB (dados em memória)')
  } else {
    // Inicializar dados padrão do CRM
    try {
      await inicializarCRM()
    } catch (erro) {
      console.error('❌ Erro ao inicializar CRM:', erro.message)
    }

    // Agendar tarefas de manutenção (arquivamento, limpeza, etc)
    try {
      agendarTarefasManutencao()
    } catch (erro) {
      console.error('❌ Erro ao agendar tarefas de manutenção:', erro.message)
    }

    // CAT-KB-01: Base de Conhecimento (semeia se vazio + carrega em cache).
    // Não-fatal: se falhar, o parser usa o conhecimento hardcoded (fallback).
    try {
      const { inicializarConhecimento } = await import('./ai/conhecimentoCatalogo.js')
      const estado = await inicializarConhecimento()
      console.log(`📚 Base de Conhecimento: origem=${estado.origem} aliases=${estado.total_aliases} fabricantes=${estado.fabricantes}`)
    } catch (erro) {
      console.error('⚠️  Base de Conhecimento indisponível (usando parser hardcoded):', erro.message)
    }
  }

  // 🔄 Lazy load parser routes AFTER polyfills + DB + all async initialization
  // This prevents DOMMatrix ReferenceError when pdfjs-dist loads
  try {
    const { default: rotasEquipamentos } = await import('./routes/equipamentos.js')
    const { default: rotasDatasheet } = await import('./routes/datasheet.js')
    const { default: rotasFatura } = await import('./routes/fatura.js')
    // S8.5 — Inteligência de fatura (camada normalizada com revisão humana)
    const { default: rotasFaturasInteligente } = await import('./routes/faturasInteligente.js')
    // EV-ALIGN-01: carregadores EV via lazy load (mesma estratégia da fatura — pdf-parse após polyfills)
    const { default: rotasCarregadoresEV } = await import('./routes/carregadoresEV.js')
    // AI-ARCH-01: diagnóstico centralizado da camada de IA
    const { default: rotasAI } = await import('./routes/ai.js')

    /**
     * P0-CATALOGO-AUTH-01 — o catálogo era anônimo, inclusive para ESCREVER.
     *
     * Medido em ambiente isolado, sem nenhum token:
     *   GET    /api/equipamentos      → 200
     *   POST   /api/equipamentos      → 201   (criou um equipamento)
     *   PUT    /api/equipamentos/:id  → 200
     *   DELETE /api/equipamentos/:id  → 200
     *
     * O catálogo é a fonte das especificações que entram no cálculo elétrico e
     * nos documentos enviados à distribuidora. Escrita anônima ali não é um
     * furo de listagem: é a possibilidade de alterar o que o memorial afirma.
     *
     * `protegerModulo('catalogo')` é o MESMO middleware que já protege
     * `/api/admin/catalogo` e `/api/materiais`, e a matriz RBAC já descreve a
     * semântica certa por método (`services/rbac.js`):
     *   GET      → visualizar   — todos os perfis
     *   POST/PUT → editar       — administrador, diretor, engenheiro
     *   DELETE   → administrar  — administrador
     *
     * Sem `exigirOrganizacao` de propósito: o catálogo é COMPARTILHADO (os
     * equipamentos têm `empresa_id` nulo e o controller não filtra por
     * empresa). Exigir tenant aqui não isolaria nada e recusaria tokens
     * válidos. Isolar o catálogo, se virar requisito, é decisão de domínio com
     * backfill — não um middleware a mais.
     */
    app.use('/api/equipamentos', CATALOGO, rotasEquipamentos)
    // Mesma régua do catálogo: estas rotas gastam cota de IA e seguram PDF de até
    // 25 MB em memória. Anônimo não chega ao multer nem ao provedor.
    app.use('/api/datasheet',    CATALOGO, rotasDatasheet)
    // Conta de energia: lida por quem edita projeto ou cliente (inclui comercial e técnico).
    app.use('/api/fatura',       CADASTRO, rotasFatura)
    app.use('/api/faturas',      CADASTRO, exigirOrganizacao, rotasFaturasInteligente)
    app.use('/api/carregadores-ev', CATALOGO, rotasCarregadoresEV)
    app.use('/api/ai',           IA, rotasAI)
    // Safira: pesquisa fichas e propõe; grava no catálogo só com aprovação (mesma régua do catálogo).
    const { default: rotasSafira } = await import('./routes/safira.js')
    app.use('/api/safira',       CATALOGO, rotasSafira)
    if (bdConectada) {
      const { agendarSafira } = await import('./services/safiraAgenda.js')
      agendarSafira()
      const { agendarEi360 } = await import('./services/ei360Agenda.js')
      agendarEi360()
      const { agendarCharge } = await import('./services/chargeEnvio.js')
      agendarCharge()
    }

    console.log('✅ Parser routes loaded successfully before server start')
  } catch (err) {
    console.error('⚠️  Failed to load parser routes:', err.message)
    console.log('ℹ️  Continuing without parser routes (non-critical)')
  }

  // O Express só entrega o erro a tratadores registrados DEPOIS da rota, e as de
  // cima entram depois do `app.use(errorHandler)` do topo: sem este, qualquer erro
  // delas saía como página HTML, e a tela não tinha mensagem para mostrar.
  app.use(errorHandler)

  app.listen(PORT, () => {
    console.log(`✅ Forte Solar API rodando em http://localhost:${PORT}`)
  })
}

iniciarServidor()
