/**
 * alertcenter.js — Sprint 8.8
 * Endpoints unificados de AlertCenter.
 *  GET  /api/alertcenter            → lista alertas + KPIs + filtros (texto/sev/origem/período)
 *  GET  /api/alertcenter/kpis       → apenas KPIs (lightweight)
 *  POST /api/alertcenter/resolver   → marca alert_id como resolvido (+ observação opcional)
 *  POST /api/alertcenter/arquivar   → arquiva alert_id
 *  POST /api/alertcenter/reabrir    → reabre alert_id
 *  POST /api/alertcenter/observacao → adiciona observação sem mudar status
 *
 * Reusa modelos existentes (Tecnico, Equipamento, DocumentoTecnico, ProjetoFV,
 * FaturaEnergia, UnidadeBeneficiaria) e auditoria via AuditLog.
 */
import { Router } from 'express'
import mongoose from 'mongoose'
import { Tecnico } from '../models/Tecnico.js'
import { Equipamento } from '../models/Equipamento.js'
import { DocumentoTecnico } from '../models/DocumentoTecnico.js'
import { ProjetoFV } from '../models/ProjetoFV.js'
import { FaturaEnergia } from '../models/FaturaEnergia.js'
import { UnidadeBeneficiaria } from '../models/UnidadeBeneficiaria.js'
import { AuditLog } from '../models/AuditLog.js'
import { AlertaStatus } from '../models/AlertaStatus.js'
import { AtivoEquipamento } from '../models/AtivoEquipamento.js'
import { agregarAlertas, calcularKPIs, filtrarAlertas, SEVERIDADES, ORIGENS } from '../utils/alertcenter/alertDetectors.js'
import { diagnosticarFicha } from '../utils/catalogo/fichaTecnicaMap.js'
import { gerarChecklist } from '../utils/homologacao/homologacaoAssistida.js'
import { ipDoCliente } from '../security/ipDoCliente.js'
import { aplicarEscopo, exigirTenant } from '../dominio/tenancy/index.js'

const router = Router()

function _dbOk(res) {
  if (mongoose.connection.readyState !== 1) {
    res.status(503).json({ erro: 'MongoDB indisponível.', codigo: 'DB_OFFLINE' })
    return false
  }
  return true
}

// Cache TTL curto p/ evitar recalcular a cada page hit (60s)
const CACHE_TTL_MS = 60_000
// M-4: cache POR ORGANIZAÇÃO. Um cache global vazaria alertas entre tenants.
const _cache = new Map()   // empresa_id → { em, alertas }

/**
 * Só os campos que os detectores, o checklist e a ficha leem. Sem isto a
 * página carregava projetos, faturas e fichas inteiros para olhar meia dúzia
 * de campos. Detector novo que leia outro campo precisa acrescentá-lo aqui —
 * `alertasEnxutos.check.js` compara o resultado com o dos documentos completos.
 */
export const CAMPOS_ALERTA = Object.freeze({
  tecnicos: 'nome ativo validade_carteira_profissional',
  equipamentos: 'tipo fabricante modelo especificacoes garantia_produto certificacao createdAt updatedAt '
    + 'aprovacao_tecnica.status aprovacao_tecnica.motivo datasheet_original.hash '
    + 'documentos_tecnicos.tipo documentos_tecnicos.nome '
    + 'datasheet_url ficha_pdf.caminho ficha_fabricante.formato '
    + 'certificados.tipo certificados.norma certificados.numero certificados.validade',
  documentos: 'tipo nome validade hash hash_sha256 storage_path updatedAt',
  projetos: 'nome status status_display excluido tecnico_principal_id tecnico_id legacy legacy_motivos '
    + 'necessita_revisao congelamento proposta_aceite.aceita createdAt updatedAt '
    + 'equipamentos.paineis._id equipamentos.paineis.equipamento_id '
    + 'equipamentos.inversor._id equipamentos.inversor.equipamento_id '
    + 'governanca.freeze_status governanca.comercial.workflow_status governanca.congelado_em '
    + 'governanca.snapshot_responsavel_tecnico governanca.snapshot_empresa.concessionaria '
    + 'homologacao.status homologacao.status_homologacao homologacao.concessionaria '
    + 'homologacao.checklist_documentos homologacao.folha.pedido_comercial',
  faturas: 'origem.tipo origem.arquivo_nome unidade_consumidora.numero_uc flags historico_consumo '
    + 'grupo_a.demanda_contratada alertas createdAt',
  beneficiarias: 'projetoId ativa tipoRateio valor',
})

async function obterTodosAlertas(req, { forcarRefresh = false } = {}) {
  const _tenant = String(exigirTenant(req, 'alertcenter'))
  const agora = Date.now()
  const _c = _cache.get(_tenant)
  if (!forcarRefresh && _c?.alertas && (agora - _c.em) < CACHE_TTL_MS) {
    return _c.alertas
  }
  const alertas = await calcularAlertas(req)
  _cache.set(_tenant, { em: agora, alertas })
  return alertas
}

/** Lê as fontes e roda os detectores. `campos` só muda no teste de equivalência. */
export async function calcularAlertas(req, campos = CAMPOS_ALERTA) {
  // Buscas paralelas em todas as fontes
  const [tecnicos, equipamentos, documentos, projetos, faturas, ativosGarantia] = await Promise.all([
    Tecnico.find(aplicarEscopo({}, req, { contexto: 'alert' }), campos.tecnicos).lean(),
    Equipamento.find({}, campos.equipamentos).lean(),
    DocumentoTecnico.find(aplicarEscopo({}, req, { contexto: 'alert' }), campos.documentos).lean().catch(() => []),
    ProjetoFV.find(aplicarEscopo({ excluido: { $ne: true } }, req, { contexto: 'alert' }), campos.projetos).lean(),
    FaturaEnergia.find(aplicarEscopo({}, req, { contexto: 'alert' }), campos.faturas).lean().catch(() => []),
    // P5-GARANTIA-SIMPLES-01 — apenas ativos com garantia_fim preenchida
    AtivoEquipamento.find(aplicarEscopo({ garantia_fim: { $ne: null }, status: { $nin: ['substituido', 'desativado'] } }, req, { contexto: 'alert' }), 'fabricante modelo qr_code garantia_fim status').lean().catch(() => []),
  ])

  // Beneficiárias agrupadas por projeto (uma query, hash em memória)
  const benefs = await UnidadeBeneficiaria.find(aplicarEscopo({}, req, { contexto: 'alert' }), campos.beneficiarias).lean().catch(() => [])
  const beneficiariasPorProjeto = new Map()
  for (const b of benefs) {
    const k = String(b.projetoId)
    if (!beneficiariasPorProjeto.has(k)) beneficiariasPorProjeto.set(k, [])
    beneficiariasPorProjeto.get(k).push(b)
  }

  const equipamentoPorId = new Map(equipamentos.map((e) => [String(e._id), e]))

  // S9.0 — Checklist de homologação por projeto (limita a projetos não-arquivados para perf)
  const checklistsPorProjeto = new Map()
  for (const p of projetos) {
    if (p.excluido || p.status_display === 'ARQUIVADO') continue
    // Equipamentos referenciados pelo projeto
    const ids = []
    for (const e of (p?.equipamentos?.paineis || [])) if (e?._id || e?.equipamento_id) ids.push(e._id || e.equipamento_id)
    if (p?.equipamentos?.inversor?._id) ids.push(p.equipamentos.inversor._id)
    if (p?.equipamentos?.inversor?.equipamento_id) ids.push(p.equipamentos.inversor.equipamento_id)
    const eqs = [...new Set(ids.map(String))].map((id) => equipamentoPorId.get(id)).filter(Boolean)
    const benefs = beneficiariasPorProjeto.get(String(p._id)) || []
    try {
      const cl = gerarChecklist({ projeto: p, equipamentos: eqs, beneficiarias: benefs, concessionaria: p?.homologacao?.concessionaria })
      checklistsPorProjeto.set(String(p._id), cl)
    } catch { /* tolera projetos com shape antigo */ }
  }

  return agregarAlertas({
    tecnicos, equipamentos, documentos, projetos, beneficiariasPorProjeto, faturas,
    checklistsPorProjeto, diagnosticarFicha, ativos: ativosGarantia,
  })
}

// Só existem registros dos alertas que alguém resolveu/arquivou: ler esses é mais
// barato do que mandar ao banco a lista de todos os alertas.
async function obterStatusMap(req) {
  const docs = await AlertaStatus.find(aplicarEscopo({}, req, { contexto: 'alert.status' }),
    'alert_id status resolvido_em observacao').lean()
  const m = new Map()
  for (const d of docs) m.set(d.alert_id, d)
  return m
}

async function auditar(req, acao, detalhe = null) {
  try {
    if (mongoose.connection.readyState !== 1) return
    await AuditLog.create({
      timestamp: new Date(), usuario: req.auth?.id || req.auth?.email || 'anonymous',
      perfil: req.auth?.perfil || null, empresa: req.auth?.empresa_id || null,
      modulo: 'alertcenter', acao, metodo: 'EVENT',
      path: detalhe ? String(detalhe).slice(0, 240) : '', status: 200,
      ip: ipDoCliente(req),
    })
  } catch { /* silencioso */ }
}

// ─── GET / — lista paginada + KPIs com filtros ───────────────────────────────
router.get('/', async (req, res) => {
  try {
    if (!_dbOk(res)) return
    const alertas = await obterTodosAlertas(req, { forcarRefresh: req.query.refresh === '1' })
    const statusMap = await obterStatusMap(req)
    const filtrados = filtrarAlertas(alertas, {
      severidade: req.query.severidade,
      origem: req.query.origem,
      periodo_dias: req.query.periodo_dias ? Number(req.query.periodo_dias) : null,
      status: req.query.status || 'aberto',
      texto: req.query.q,
    }, statusMap)
    // Mais grave primeiro: com a lista por partes, o crítico não pode ficar no fim.
    const peso = (a) => SEVERIDADES.indexOf(a.severidade)
    filtrados.sort((a, b) => peso(b) - peso(a))
    // `limite` opcional: a tela mostra por partes; `total` é sempre o total real.
    const limite = Number.parseInt(req.query.limite, 10)
    const pagina = limite > 0 ? filtrados.slice(0, limite) : filtrados
    // Anexa estado em cada item
    const itens = pagina.map(a => ({
      ...a,
      status: statusMap.get(a.id)?.status || 'aberto',
      resolvido_em: statusMap.get(a.id)?.resolvido_em || null,
      observacao: statusMap.get(a.id)?.observacao || null,
    }))
    const kpis = calcularKPIs(alertas, statusMap)
    res.json({ sucesso: true, total: filtrados.length, total_geral: alertas.length, kpis, itens })
  } catch (err) {
    console.error('[alertcenter] GET:', err)
    res.status(err.status || 500).json({ erro: err.message, codigo: err.codigo })
  }
})

// ─── GET /kpis — só métricas (uso em badges/menu) ────────────────────────────
router.get('/kpis', async (req, res) => {
  try {
    if (!_dbOk(res)) return
    const alertas = await obterTodosAlertas(req)
    const statusMap = await obterStatusMap(req)
    res.json({ sucesso: true, kpis: calcularKPIs(alertas, statusMap) })
  } catch (err) { res.status(err.status || 500).json({ erro: err.message, codigo: err.codigo }) }
})

// ─── GET /origens — labels para o frontend ───────────────────────────────────
router.get('/meta', (_req, res) => {
  res.json({ sucesso: true, severidades: SEVERIDADES, origens: ORIGENS })
})

// ─── Mutações de status ──────────────────────────────────────────────────────
async function mudarStatus(req, res, novoStatus, acaoAudit) {
  try {
    if (!_dbOk(res)) return
    const { alert_id, origem = null, observacao = null } = req.body || {}
    if (!alert_id) return res.status(400).json({ erro: 'alert_id obrigatório' })
    const usuario = req.auth?.id || req.auth?.email || 'anonymous'
    const histEntry = { acao: novoStatus === 'aberto' ? 'reaberto' : novoStatus, por: usuario, observacao }
    const doc = await AlertaStatus.findOneAndUpdate(
      aplicarEscopo({ alert_id }, req, { contexto: 'alert.status' }),
      {
        $set: {
          status: novoStatus,
          origem,
          observacao,
          resolvido_por: novoStatus === 'resolvido' ? usuario : null,
          resolvido_em:  novoStatus === 'resolvido' ? new Date() : null,
        },
        $push: { historico: histEntry },
        // M-4: upsert precisa carimbar o tenant, senão cria doc órfão (empresa_id null).
        $setOnInsert: { alert_id, empresa_id: exigirTenant(req, 'alert.status') },
      },
      { upsert: true, new: true }
    )
    auditar(req, acaoAudit, `${alert_id} ${observacao ? '| ' + observacao.slice(0, 80) : ''}`)
    res.json({ sucesso: true, item: doc })
  } catch (err) {
    console.error('[alertcenter]', err)
    res.status(err.status || 500).json({ erro: err.message, codigo: err.codigo })
  }
}

router.post('/resolver',  (req, res) => mudarStatus(req, res, 'resolvido', 'ALERTA_RESOLVIDO'))
router.post('/arquivar',  (req, res) => mudarStatus(req, res, 'arquivado', 'ALERTA_ARQUIVADO'))
router.post('/reabrir',   (req, res) => mudarStatus(req, res, 'aberto',    'ALERTA_REABERTO'))

router.post('/observacao', async (req, res) => {
  try {
    if (!_dbOk(res)) return
    const { alert_id, observacao } = req.body || {}
    if (!alert_id || !observacao) return res.status(400).json({ erro: 'alert_id e observacao obrigatórios' })
    const usuario = req.auth?.id || req.auth?.email || 'anonymous'
    const doc = await AlertaStatus.findOneAndUpdate(
      aplicarEscopo({ alert_id }, req, { contexto: 'alert.status' }),
      { $push: { historico: { acao: 'observacao', por: usuario, observacao } }, $setOnInsert: { alert_id, status: 'aberto', empresa_id: exigirTenant(req, 'alert.status') } },
      { upsert: true, new: true }
    )
    auditar(req, 'ALERTA_OBSERVACAO', `${alert_id} | ${observacao.slice(0, 80)}`)
    res.json({ sucesso: true, item: doc })
  } catch (err) { res.status(err.status || 500).json({ erro: err.message, codigo: err.codigo }) }
})

export default router
