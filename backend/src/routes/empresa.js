import { Router } from 'express'
import mongoose from 'mongoose'
import { EmpresaConfig } from '../models/EmpresaConfig.js'
import { AuditLog } from '../models/AuditLog.js'
import { validarFvPadroes } from '../dominio/empresa/fvPadroes.js'
import { validarTextosProposta, SECOES, MARCADORES, TEXTOS_PADRAO, VALORES_PADRAO } from '../dominio/proposta/textosProposta.js'
import { MATRIZ_RBAC, PERFIS, MODULOS, mesclarMatriz } from '../services/rbac.js'
import { ipDoCliente } from '../security/ipDoCliente.js'
import { ARQUIVO_OMITIDO, podeVerArquivosReservados, podeVerDadosBancarios, uploadsLeves } from '../dominio/empresa/arquivosReservados.js'
import { validarConfigNotificacoes } from '../dominio/notificacoes/visualizacaoProposta.js'

/**
 * Rotas de configuração institucional (S7.1 / S8.3.2) — singleton.
 * GET  /api/empresa            → retorna a configuração (cria vazia se não existir)
 * PUT  /api/empresa            → faz merge dos grupos enviados (+ dados_bancarios)
 * PUT  /api/empresa/permissoes → salva RBAC customizado + auditoria delta
 */
const router = Router()

function _dbOk(res) {
  if (mongoose.connection.readyState !== 1) {
    res.status(503).json({ erro: 'MongoDB indisponível.', codigo: 'DB_OFFLINE' })
    return false
  }
  return true
}

// Grupos institucionais: um campo preenchido só é apagado com `permitir_limpar`.
const PROTEGIDOS = ['empresa_config', 'responsavel_tecnico', 'branding', 'uploads']
const GRUPOS = ['empresa_config', 'responsavel_tecnico', 'branding', 'uploads', 'armazenamento', 'politica_comercial_ev', 'fv_padroes', 'textos_proposta_fv', 'portais_concessionarias', 'notificacoes']

async function obterSingleton() {
  let doc = await EmpresaConfig.findOne({ chave: 'default' })
  if (!doc) doc = await EmpresaConfig.create({ chave: 'default' })
  return doc
}

// S8.3.2 — auditoria (reaproveita AuditLog; não cria sistema paralelo)
async function auditarEmpresa(req, acao, detalhe) {
  try {
    if (mongoose.connection.readyState !== 1) return
    await AuditLog.create({
      timestamp: new Date(), usuario: req.auth?.id || req.auth?.email || 'anonymous',
      perfil: req.auth?.perfil || null, empresa: req.auth?.empresa_id || null,
      modulo: 'configuracoes', acao, metodo: 'EVENT',
      path: String(detalhe).slice(0, 300), status: 200,
      ip: ipDoCliente(req),
    })
  } catch { /* silencioso */ }
}

/**
 * 2026-12-26 — arquivos pesados fora da leitura comum. `GET /?leve=1` (o que
 * toda tela usa) troca cada arquivo de `uploads` maior que 1 KB por este
 * marcador; quem precisa do arquivo (Configurações, snapshot do RT) pede
 * `GET /uploads`. A assinatura (~216 KB) ia para toda tela de todo usuário.
 * O PUT nunca grava o marcador por cima do arquivo real.
 *
 * 2027-01-02 — assinatura e carimbo só para quem vê Configurações: `/uploads`
 * responde 403 aos demais e as outras leituras trazem o marcador.
 */
export { ARQUIVO_OMITIDO }

router.get('/uploads', async (req, res) => {
  try {
    if (!podeVerArquivosReservados(req.permissoes)) {
      return res.status(403).json({ erro: 'Assinatura e arquivos da empresa: só para quem vê Configurações.', codigo: 'RBAC_NEGADO', blocos: ['configuracoes'], acao: 'visualizar' })
    }
    if (!_dbOk(res)) return
    const doc = await EmpresaConfig.findOne({ chave: 'default' }).select('uploads').lean()
    res.json({ sucesso: true, uploads: doc?.uploads ?? {} })
  } catch (err) {
    console.error('[empresa] GET uploads:', err)
    res.status(500).json({ erro: err.message })
  }
})

router.get('/', async (req, res) => {
  try {
    if (!_dbOk(res)) return
    const doc = await obterSingleton()
    const reservar = !podeVerArquivosReservados(req.permissoes)
    if (reservar || ['1', 'true'].includes(String(req.query?.leve || ''))) {
      const leve = doc.toObject()
      leve.uploads = uploadsLeves(leve.uploads, { reservar })
      // Contas bancárias: o campo some da resposta para quem não pode ver.
      if (!podeVerDadosBancarios(req.permissoes)) delete leve.dados_bancarios
      // CPF do representante: só quem vê Configurações. O contrato lê direto do banco.
      if (reservar && leve.empresa_config) {
        leve.empresa_config = { ...leve.empresa_config }
        delete leve.empresa_config.representante_cpf
      }
      return res.json({ sucesso: true, config: leve })
    }
    res.json({ sucesso: true, config: doc })
  } catch (err) {
    console.error('[empresa] GET:', err)
    res.status(500).json({ erro: err.message })
  }
})

// Textos-padrão da proposta FV: fonte única do editor de Configurações (sem cópia no frontend).
router.get('/textos-proposta-fv/padrao', (_req, res) => {
  res.json({ sucesso: true, secoes: SECOES, marcadores: MARCADORES, textos: TEXTOS_PADRAO, valores: VALORES_PADRAO })
})

router.put('/', async (req, res) => {
  try {
    if (!_dbOk(res)) return
    // P0-AI-DIAG-FINAL — VersionError fix:
    // O padrão anterior (findOne → mutar → save()) usava optimistic concurrency
    // (__v). Saves concorrentes no singleton (o EmpresaContext dispara um PUT por
    // grupo salvo) colidiam → "VersionError: No matching document found ... version N"
    // → branding/uploads/etc. eram perdidos. Agora: update ATÔMICO com $set por
    // caminho (merge raso preservado, sem checagem de versão).
    const vFv = validarFvPadroes(req.body.fv_padroes)
    if (!vFv.ok) return res.status(400).json({ erro: vFv.erro, mensagem: vFv.erro, codigo: 'FV_PADROES_INVALIDO' })
    // Conta do portal: só e-mail válido por concessionária (vazio = sem conta). Sem senha.
    const portais = req.body.portais_concessionarias
    if (portais && typeof portais === 'object') {
      for (const [k, v] of Object.entries(portais)) {
        const em = String(v?.email ?? '').trim()
        if (em && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) {
          return res.status(400).json({ erro: `E-mail inválido para ${k}.`, mensagem: `E-mail inválido para ${k}.`, codigo: 'PORTAL_EMAIL_INVALIDO' })
        }
        if (v && typeof v === 'object' && Object.keys(v).some((c) => c !== 'email')) {
          return res.status(400).json({ erro: 'Só o e-mail é guardado; senha não.', mensagem: 'Só o e-mail é guardado; senha não.', codigo: 'PORTAL_SO_EMAIL' })
        }
      }
    }
    const vNt = validarConfigNotificacoes(req.body.notificacoes)
    if (!vNt.ok) return res.status(400).json({ erro: vNt.erro, mensagem: vNt.erro, codigo: 'NOTIFICACOES_INVALIDO' })
    const vTx = validarTextosProposta(req.body.textos_proposta_fv)
    if (!vTx.ok) return res.status(400).json({ erro: vTx.erro, mensagem: vTx.erro, codigo: 'TEXTOS_PROPOSTA_INVALIDO' })
    // 2026-12-01 — INCIDENTE: um navegador sem os dados do banco regravou a
    // empresa com campos vazios. Agora, sem `permitir_limpar: true` (ação
    // explícita do formulário), um campo PREENCHIDO não é apagado por vazio,
    // nem a lista de contas por lista vazia.
    const atual = await obterSingleton()
    const permitirLimpar = req.body.permitir_limpar === true
    const vazio = (v) => v === '' || v === null || v === undefined
    const ignorados = []
    const $set = {}
    for (const g of GRUPOS) {
      if (req.body[g] && typeof req.body[g] === 'object') {
        for (const [k, v] of Object.entries(req.body[g])) {
          const antes = atual?.[g]?.[k]
          if (v === ARQUIVO_OMITIDO) continue   // marcador da leitura leve: nunca sobrescreve o arquivo
          if (PROTEGIDOS.includes(g) && !permitirLimpar && vazio(v) && !vazio(antes)) { ignorados.push(`${g}.${k}`); continue }
          $set[`${g}.${k}`] = v
        }
      }
    }
    if (Array.isArray(req.body.dados_bancarios) && req.body.dados_bancarios.length === 0
      && !permitirLimpar && (atual?.dados_bancarios?.length ?? 0) > 0) {
      ignorados.push('dados_bancarios')
      delete req.body.dados_bancarios
    }
    // S8.3.2 — dados_bancarios: substitui o array inteiro quando enviado (lista de contas)
    if (Array.isArray(req.body.dados_bancarios)) {
      $set['dados_bancarios'] = req.body.dados_bancarios
      auditarEmpresa(req, 'BANCO_ALTERADO', `contas: ${req.body.dados_bancarios.length}`)
    }
    if (req.body.empresa_config && typeof req.body.empresa_config === 'object') {
      auditarEmpresa(req, 'ORGANIZACAO_EDITADA', `org: ${req.body.empresa_config.nomeFantasia || req.body.empresa_config.razaoSocial || ''}`)
    }
    if (req.body.textos_proposta_fv && typeof req.body.textos_proposta_fv === 'object') {
      auditarEmpresa(req, 'TEXTOS_PROPOSTA_EDITADOS', `seções personalizadas: ${Object.keys(req.body.textos_proposta_fv.secoes ?? {}).length}`)
    }
    // Guarda a versão anterior dos dados institucionais quando eles mudam.
    const institucional = (d) => ({
      empresa_config: d?.empresa_config ?? {},
      responsavel_tecnico: d?.responsavel_tecnico ?? {},
      dados_bancarios: d?.dados_bancarios ?? [],
    })
    const anterior = institucional(atual?.toObject ? atual.toObject() : atual)
    const mexeInstitucional = Object.keys($set).some((k) => /^(empresa_config|responsavel_tecnico|dados_bancarios)/.test(k))
    const update = { $set, $setOnInsert: { chave: 'default' } }
    if (mexeInstitucional) {
      update.$push = { historico_institucional: {
        $each: [{ em: new Date(), por: req.auth?.id || req.auth?.email || null, ...anterior }], $slice: -30,
      } }
    }
    const doc = await EmpresaConfig.findOneAndUpdate(
      { chave: 'default' }, update,
      { upsert: true, new: true, setDefaultsOnInsert: true },
    )
    if (ignorados.length) console.warn('[empresa] PUT: campos preenchidos não apagados por vazio:', ignorados.join(', '))
    res.json({ sucesso: true, config: doc, ignorados })
  } catch (err) {
    console.error('[empresa] PUT:', err)
    res.status(500).json({ erro: err.message })
  }
})

/**
 * S8.3.2 — RBAC flexível. Salva permissoes_customizadas (matriz parcial) e audita
 * cada célula alterada (PERMISSAO_ALTERADA com perfil/modulo/antes/depois).
 * Body: { permissoes_customizadas: { perfil: { modulo: nivel } } }
 */
router.put('/permissoes', async (req, res) => {
  try {
    if (!_dbOk(res)) return
    const nova = req.body?.permissoes_customizadas
    if (!nova || typeof nova !== 'object') return res.status(400).json({ erro: 'permissoes_customizadas inválido' })

    const doc = await obterSingleton()
    const matrizAntes = mesclarMatriz(doc.permissoes_customizadas)   // efetiva atual
    const matrizDepois = mesclarMatriz(nova)                          // efetiva proposta

    // Auditoria delta: só registra células que mudaram de nível efetivo
    let alteracoes = 0
    for (const p of PERFIS) {
      for (const m of MODULOS) {
        const a = matrizAntes[p]?.[m]
        const d = matrizDepois[p]?.[m]
        if (a !== d) {
          alteracoes++
          auditarEmpresa(req, 'PERMISSAO_ALTERADA', `${p}.${m}: ${a} → ${d}`)
        }
      }
    }

    // P0-AI-DIAG-FINAL: update ATÔMICO (sem optimistic concurrency) — corrige VersionError
    const atualizado = await EmpresaConfig.findOneAndUpdate(
      { chave: 'default' },
      { $set: { permissoes_customizadas: nova }, $setOnInsert: { chave: 'default' } },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    )
    res.json({ sucesso: true, alteracoes, permissoes_customizadas: atualizado.permissoes_customizadas })
  } catch (err) {
    console.error('[empresa] PUT /permissoes:', err)
    res.status(500).json({ erro: err.message })
  }
})

// Matriz padrão (referência para o editor de permissões)
router.get('/permissoes/padrao', (_req, res) => {
  res.json({ sucesso: true, perfis: PERFIS, modulos: MODULOS, matriz: MATRIZ_RBAC })
})

export default router
