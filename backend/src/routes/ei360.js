import { Router } from 'express'
import { protegerBloco } from '../middleware/rbacMiddleware.js'
import { AtivoEquipamento } from '../models/AtivoEquipamento.js'
import { criarListarAtivos } from '../ei360/comum.js'
import { createDeyeConnector } from '../ei360/deye/deyeConnector.js'
import { createGrowattConnector } from '../ei360/growatt/growattConnector.js'
import { ErroConexaoEi360 } from '../services/ei360ConexaoService.js'
import { servicoDeye } from '../services/ei360DeyeService.js'
import { servicoGrowatt } from '../services/ei360GrowattService.js'
import { geracaoDoMes } from '../services/ei360GeracaoService.js'
import { equipamentosParaVincular, esquecerContas, vincular } from '../services/ei360VinculoService.js'
import { catalogWithConnectorStatus, ei360ConnectorRegistry } from '../ei360/connectorRegistry.js'

const router = Router()

// Homologados com conta real em 25/12/2026 (docs/ei360/EI360-02 e EI360-03).
for (const criar of [createDeyeConnector, createGrowattConnector]) {
  const conector = criar({ listarAtivos: criarListarAtivos(AtivoEquipamento) })
  if (!ei360ConnectorRegistry.has(conector.provider)) ei360ConnectorRegistry.register(conector)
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

// ── Conexão com cada fabricante ─────────────────────────────────────────────
// Ver o estado: quem vê a engenharia. Mexer na credencial: só quem administra.
const ADMINISTRA = protegerBloco('configuracoes', { acao: 'administrar' })

const tratar = (fn) => async (req, res) => {
  try { await fn(req, res) } catch (e) {
    if (e instanceof ErroConexaoEi360) return res.status(e.status).json({ erro: e.message, codigo: e.codigo, ...e.extra })
    console.error('[EI360] rota de conexão:', e?.name)   // sem a mensagem: pode citar o corpo
    return res.status(500).json({ erro: 'Falha interna no monitoramento.', codigo: 'EI360_ERRO' })
  }
}

for (const [caminho, servico] of [['/deye', servicoDeye], ['/growatt', servicoGrowatt]]) {
  router.get(caminho, tratar(async (req, res) => res.json(await servico.estado(req.auth.empresa_id))))

  router.put(caminho, ADMINISTRA, tratar(async (req, res) => {
    const r = await servico.salvar(req.auth.empresa_id, req.body)
    esquecerContas(req.auth.empresa_id)
    res.json({ sucesso: true, ...r })
  }))

  router.delete(caminho, ADMINISTRA, tratar(async (req, res) => {
    await servico.remover(req.auth.empresa_id)
    esquecerContas(req.auth.empresa_id)
    res.json({ sucesso: true })
  }))

  router.post(`${caminho}/coletar`, ADMINISTRA, tratar(async (req, res) => {
    const { fim } = await servico.iniciarColeta(req.auth.empresa_id)
    fim.catch(() => {})   // a falha já fica registrada na conexão
    res.status(202).json({ sucesso: true })
  }))
}

// Energia já coletada, por cliente e usina: para quem vê a engenharia.
router.get('/geracao', tratar(async (req, res) => {
  res.json(await geracaoDoMes(req.auth.empresa_id, { mes: req.query.mes }))
}))

// Mostra nomes de clientes e grava cadastro: os dois lados só para quem administra.
router.get('/equipamentos', ADMINISTRA, tratar(async (req, res) => {
  res.json(await equipamentosParaVincular(req.auth.empresa_id, { atualizar: req.query.atualizar === '1' }))
}))

router.post('/equipamentos/vincular', ADMINISTRA, tratar(async (req, res) => {
  res.json({ sucesso: true, ...(await vincular(req.auth.empresa_id, req.body?.itens, { usuario: req.auth.email })) })
}))

export default router
