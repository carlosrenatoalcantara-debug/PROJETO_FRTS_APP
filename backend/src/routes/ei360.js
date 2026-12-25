import { Router } from 'express'
import { protegerBloco } from '../middleware/rbacMiddleware.js'
import { AtivoEquipamento } from '../models/AtivoEquipamento.js'
import { createDeyeConnector, criarListarAtivos } from '../ei360/deye/deyeConnector.js'
import { ErroConexaoDeye, estadoDeye, iniciarColetaDeye, removerConexaoDeye, salvarConexaoDeye } from '../services/ei360DeyeService.js'
import { catalogWithConnectorStatus, ei360ConnectorRegistry } from '../ei360/connectorRegistry.js'

const router = Router()

// Homologado com conta real em 25/12/2026 (docs/ei360/EI360-02-CONECTOR-DEYE.md).
if (!ei360ConnectorRegistry.has('DEYE_DIRECT')) {
  ei360ConnectorRegistry.register(createDeyeConnector({ listarAtivos: criarListarAtivos(AtivoEquipamento) }))
}

// Providers remain visible as candidates; no provider is reported operational until
// an authorized connector implementation is registered and homologated.
router.get('/status', (_req, res) => {
  const registry = ei360ConnectorRegistry
  res.json({
    module: 'EI360',
    foundation: 'available',
    telemetry_ingestion: registry.list().length ? 'available' : 'not_configured',
    configured_connectors: registry.list(),
  })
})

router.get('/sources', (_req, res) => {
  const registry = ei360ConnectorRegistry
  res.json({ sources: catalogWithConnectorStatus(registry) })
})

// ── Conexão Deye ────────────────────────────────────────────────────────────
// Ver o estado: quem vê a engenharia. Mexer na credencial: só quem administra.
const ADMINISTRA = protegerBloco('configuracoes', { acao: 'administrar' })

const tratar = (fn) => async (req, res) => {
  try { await fn(req, res) } catch (e) {
    if (e instanceof ErroConexaoDeye) return res.status(e.status).json({ erro: e.message, codigo: e.codigo, ...e.extra })
    console.error('[EI360] rota Deye:', e?.name)   // sem a mensagem: pode citar o corpo
    return res.status(500).json({ erro: 'Falha interna no monitoramento.', codigo: 'EI360_ERRO' })
  }
}

router.get('/deye', tratar(async (req, res) => res.json(await estadoDeye(req.auth.empresa_id))))

router.put('/deye', ADMINISTRA, tratar(async (req, res) => {
  res.json({ sucesso: true, ...(await salvarConexaoDeye(req.auth.empresa_id, req.body)) })
}))

router.delete('/deye', ADMINISTRA, tratar(async (req, res) => {
  await removerConexaoDeye(req.auth.empresa_id)
  res.json({ sucesso: true })
}))

router.post('/deye/coletar', ADMINISTRA, tratar(async (req, res) => {
  const { fim } = await iniciarColetaDeye(req.auth.empresa_id)
  fim.catch(() => {})   // a falha já fica registrada na conexão
  res.status(202).json({ sucesso: true })
}))

export default router
