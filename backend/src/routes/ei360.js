import { Router } from 'express'
import { catalogWithConnectorStatus, ei360ConnectorRegistry } from '../ei360/connectorRegistry.js'

const router = Router()

// Providers remain visible as candidates; no provider is reported operational until
// an authorized connector implementation is registered and homologated.
router.get('/status', (_req, res) => {
  const registry = ei360ConnectorRegistry
  res.json({
    module: 'EI360',
    foundation: 'available',
    telemetry_ingestion: 'not_configured',
    configured_connectors: registry.list(),
  })
})

router.get('/sources', (_req, res) => {
  const registry = ei360ConnectorRegistry
  res.json({ sources: catalogWithConnectorStatus(registry) })
})

export default router
