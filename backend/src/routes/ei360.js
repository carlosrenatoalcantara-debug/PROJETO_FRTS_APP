import { Router } from 'express'
import { catalogWithConnectorStatus } from '../ei360/connectorRegistry.js'
import { createConnectorRegistry } from '../ei360/connectorRegistry.js'

const router = Router()

// Providers remain visible as candidates; no provider is reported operational until
// an authorized connector implementation is registered and homologated.
router.get('/status', (_req, res) => {
  const registry = createConnectorRegistry()
  res.json({
    module: 'EI360',
    foundation: 'available',
    telemetry_ingestion: 'not_configured',
    configured_connectors: registry.list(),
  })
})

router.get('/sources', (_req, res) => {
  const registry = createConnectorRegistry()
  res.json({ sources: catalogWithConnectorStatus(registry) })
})

export default router
