export const EI360_PROVIDER_KEYS = Object.freeze([
  'HUAWEI_DIRECT',
  'GROWATT_DIRECT',
  'DEYE_DIRECT',
  'GOODWE_DIRECT',
  'SUNGROW_DIRECT',
  'SOLIS_DIRECT',
  'SOLAREDGE_DIRECT',
  'FRONIUS_DIRECT',
  'HOYMILES_DIRECT',
  'SOLARMAN',
  'SOLARZ',
  'TUYA',
  'LOCAL_GATEWAY',
  'MANUAL_IMPORT',
])

export const EI360_PROVIDER_CATALOG = Object.freeze([
  { key: 'HUAWEI_DIRECT', label: 'Huawei FusionSolar', role: 'inverter', priority: 1 },
  { key: 'GROWATT_DIRECT', label: 'Growatt', role: 'inverter', priority: 1 },
  { key: 'DEYE_DIRECT', label: 'Deye', role: 'inverter', priority: 1 },
  { key: 'GOODWE_DIRECT', label: 'GoodWe', role: 'inverter', priority: 1 },
  { key: 'SUNGROW_DIRECT', label: 'Sungrow iSolarCloud', role: 'inverter', priority: 1 },
  { key: 'SOLIS_DIRECT', label: 'SolisCloud', role: 'inverter', priority: 1 },
  { key: 'SOLAREDGE_DIRECT', label: 'SolarEdge', role: 'inverter', priority: 1 },
  { key: 'FRONIUS_DIRECT', label: 'Fronius', role: 'inverter', priority: 1 },
  { key: 'HOYMILES_DIRECT', label: 'Hoymiles', role: 'inverter', priority: 1 },
  { key: 'SOLARMAN', label: 'Solarman', role: 'logger_platform', priority: 1 },
  { key: 'SOLARZ', label: 'SolarZ', role: 'aggregator_fallback', priority: 2 },
  { key: 'TUYA', label: 'Tuya / Smart Life', role: 'smart_meter', priority: 3 },
  { key: 'LOCAL_GATEWAY', label: 'Gateway local', role: 'meter_or_inverter', priority: 3 },
  { key: 'MANUAL_IMPORT', label: 'Importação autorizada', role: 'supplemental', priority: 3 },
].map(Object.freeze))

export function createConnectorRegistry(connectors = []) {
  const registry = new Map()

  for (const connector of connectors) register(connector)

  function register(connector) {
    if (!connector || !EI360_PROVIDER_KEYS.includes(connector.provider)) {
      throw new TypeError('Conector EI360 com fornecedor desconhecido.')
    }
    if (typeof connector.fetchTelemetry !== 'function') {
      throw new TypeError('Conector EI360 precisa implementar fetchTelemetry.')
    }
    if (registry.has(connector.provider)) {
      throw new Error('Já existe um conector EI360 registrado para esse fornecedor.')
    }
    registry.set(connector.provider, connector)
    return connector
  }

  return Object.freeze({
    register,
    get: (provider) => registry.get(provider) || null,
    has: (provider) => registry.has(provider),
    list: () => [...registry.keys()],
  })
}

export function catalogWithConnectorStatus(registry) {
  return EI360_PROVIDER_CATALOG.map((provider) => ({
    ...provider,
    connector_configured: Boolean(registry?.has(provider.key)),
  }))
}

export const ei360ConnectorRegistry = createConnectorRegistry()
