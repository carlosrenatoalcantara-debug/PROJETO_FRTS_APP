import test from 'node:test'
import assert from 'node:assert/strict'
import {
  normalizarLeituraTelemetry,
  EI360InputError,
} from '../../src/ei360/telemetryContract.js'
import {
  createConnectorRegistry,
  catalogWithConnectorStatus,
} from '../../src/ei360/connectorRegistry.js'
import {
  encryptEi360Secrets,
  decryptEi360Secrets,
  isEncryptedEi360Secret,
  publicEi360Connection,
  validarConfiguracaoCriptografiaEi360,
} from '../../src/services/ei360SecretService.js'
import { createEi360TelemetryIngestionService } from '../../src/services/ei360TelemetryIngestion.js'
import { TENANCY, aplicarEscopo, ErroTenantAusente } from '../../src/dominio/tenancy/index.js'

process.env.ENCRYPTION_KEY = 'b'.repeat(64)

const baseReading = {
  ativo_id: 'asset-owned-by-tenant',
  source_record_id: 'source-reading-001',
  metric: 'generation_energy',
  reading_kind: 'interval',
  value: 1.25,
  unit: 'kWh',
  measured_at: '2026-12-13T12:00:00.000Z',
  period_start: '2026-12-13T11:00:00.000Z',
  period_end: '2026-12-13T12:00:00.000Z',
  source_timezone: 'America/Sao_Paulo',
  empresa_id: 'attacker-controlled-tenant',
}

test('normaliza unidades, tempo e provenance usando tenant fornecido pelo backend', () => {
  const reading = normalizarLeituraTelemetry(baseReading, {
    empresa_id: 'tenant-a',
    connection_id: 'connection-a',
    provider: 'TUYA',
    connector_version: '0.1.0',
    collected_at: new Date('2026-12-13T12:01:00.000Z'),
  })
  assert.equal(reading.empresa_id, 'tenant-a')
  assert.equal(reading.connection_id, 'connection-a')
  assert.equal(reading.provider, 'TUYA')
  assert.equal(reading.unit, 'kWh')
  assert.equal(reading.source_timezone, 'America/Sao_Paulo')
  assert.equal(reading.value, 1.25)
  assert.equal(reading.period_end.toISOString(), '2026-12-13T12:00:00.000Z')
})

test('rejeita unidade, valor e intervalo incompatíveis sem propagar dados de entrada no erro', () => {
  assert.throws(
    () => normalizarLeituraTelemetry({ ...baseReading, unit: 'W' }, {
      empresa_id: 'tenant-a', connection_id: 'connection-a', provider: 'TUYA',
    }),
    (error) => error instanceof EI360InputError && error.code === 'EI360_READING_INVALID',
  )
  assert.throws(
    () => normalizarLeituraTelemetry({ ...baseReading, value: Number.NaN }, {
      empresa_id: 'tenant-a', connection_id: 'connection-a', provider: 'TUYA',
    }),
    (error) => error.code === 'EI360_VALUE_INVALID',
  )
  assert.throws(
    () => normalizarLeituraTelemetry({ ...baseReading, period_end: '2026-12-13T10:00:00Z' }, {
      empresa_id: 'tenant-a', connection_id: 'connection-a', provider: 'TUYA',
    }),
    (error) => error.code === 'EI360_PERIOD_INVALID',
  )
})

test('registry valida contratos, impede duplicidade e informa conectores ainda não configurados', () => {
  const registry = createConnectorRegistry()
  const connector = { provider: 'TUYA', version: 'test', fetchTelemetry: async () => [] }
  registry.register(connector)
  assert.equal(registry.get('TUYA'), connector)
  assert.throws(() => registry.register(connector), /Já existe/)
  assert.throws(() => registry.register({ provider: 'TUYA' }), /fetchTelemetry/)
  const catalog = catalogWithConnectorStatus(registry)
  assert.equal(catalog.find((provider) => provider.key === 'TUYA').connector_configured, true)
  assert.equal(catalog.find((provider) => provider.key === 'SOLARZ').connector_configured, false)
})

test('configuração de chave EI360 exige exatamente 32 bytes hexadecimais', () => {
  assert.equal(validarConfiguracaoCriptografiaEi360('a'.repeat(64)), true)
  assert.throws(() => validarConfiguracaoCriptografiaEi360('short'), /ENCRYPTION_KEY inválida/)
  assert.throws(() => validarConfiguracaoCriptografiaEi360('z'.repeat(64)), /ENCRYPTION_KEY inválida/)
})

test('credenciais de integração são cifradas, context-bound e omitidas da visão pública', () => {
  const secrets = { access_token: 'fake-token-for-test', refresh_token: 'fake-refresh-for-test' }
  const ciphertext = encryptEi360Secrets(secrets, 'connection-test-id')
  assert.equal(isEncryptedEi360Secret(ciphertext), true)
  assert.equal(ciphertext.includes('fake-token-for-test'), false)
  assert.deepEqual(decryptEi360Secrets(ciphertext, 'connection-test-id'), secrets)
  assert.throws(() => decryptEi360Secrets(ciphertext, 'another-connection'), /Não foi possível/)
  const publicView = publicEi360Connection({
    _id: 'connection-test-id', empresa_id: 'tenant-a', provider: 'TUYA',
    status: 'active', secret_ciphertext: ciphertext, access_token: 'fake-token-for-test',
  })
  assert.equal(Object.hasOwn(publicView, 'secret_ciphertext'), false)
  assert.equal(Object.hasOwn(publicView, 'access_token'), false)
  assert.equal(JSON.stringify(publicView).includes('fake-token-for-test'), false)
})

test('ingestão impõe tenant do backend, valida ativo no tenant e usa chave idempotente', async () => {
  const connection = {
    _id: 'connection-a', empresa_id: 'tenant-a', provider: 'TUYA',
    status: 'active', secret_ciphertext: null,
  }
  let assetFilter
  let writes = []
  const Connection = {
    findOne: () => ({ select: () => ({ lean: async () => connection }) }),
    updateOne: async () => ({ acknowledged: true }),
  }
  const Asset = {
    find: (filter) => {
      assetFilter = filter
      return { select: () => ({ lean: async () => [{ _id: 'asset-owned-by-tenant' }] }) }
    },
  }
  const Telemetry = {
    bulkWrite: async (operations) => {
      writes = operations
      return { upsertedCount: 1 }
    },
  }
  const registry = createConnectorRegistry([{
    provider: 'TUYA',
    version: 'test',
    fetchTelemetry: async () => [baseReading, { ...baseReading }],
  }])
  const service = createEi360TelemetryIngestionService({
    Connection, Asset, Telemetry, connectorRegistry: registry,
    clock: () => new Date('2026-12-13T12:02:00.000Z'),
  })
  const result = await service.ingestConnection({ empresa_id: 'tenant-a', connection_id: 'connection-a' })

  assert.equal(assetFilter.empresa_id, 'tenant-a')
  assert.equal(writes[0].updateOne.update.$setOnInsert.empresa_id, 'tenant-a')
  assert.equal(writes.length, 1)
  assert.equal(writes[0].updateOne.filter.connection_id, 'connection-a')
  assert.deepEqual(result, { received: 2, inserted: 1, updated: 0, duplicates: 1 })
})

test('ingestão rejeita ativo de outro tenant antes de gravar qualquer leitura', async () => {
  let writes = 0
  const connection = {
    _id: 'connection-a', empresa_id: 'tenant-a', provider: 'TUYA',
    status: 'active', secret_ciphertext: null,
  }
  const Connection = {
    findOne: () => ({ select: () => ({ lean: async () => connection }) }),
    updateOne: async () => ({ acknowledged: true }),
  }
  const Asset = { find: () => ({ select: () => ({ lean: async () => [] }) }) }
  const Telemetry = { bulkWrite: async () => { writes++; return { upsertedCount: 1 } } }
  const registry = createConnectorRegistry([{
    provider: 'TUYA', fetchTelemetry: async () => [baseReading],
  }])
  const service = createEi360TelemetryIngestionService({ Connection, Asset, Telemetry, connectorRegistry: registry })

  await assert.rejects(
    service.ingestConnection({ empresa_id: 'tenant-a', connection_id: 'connection-a' }),
    (error) => error.code === 'EI360_ASSET_OUT_OF_SCOPE' && error.status === 403,
  )
  assert.equal(writes, 0)
})

test('modelos EI360 entram no escopo tenant e o filtro vem da sessão', () => {
  assert.equal(TENANCY.ESCOPO_TENANT.includes('EI360Connection'), true)
  assert.equal(TENANCY.ESCOPO_TENANT.includes('EI360Telemetry'), true)
  const filtro = aplicarEscopo(
    { ativo_id: 'asset-1', empresa_id: 'tenant-b' },
    { auth: { empresa_id: 'tenant-a' } },
  )
  assert.equal(filtro.empresa_id, 'tenant-a')
  assert.throws(() => aplicarEscopo({}, { auth: {} }), ErroTenantAusente)
})
