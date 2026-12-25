import { normalizarLeituraTelemetry, EI360InputError } from '../ei360/telemetryContract.js'
import { publicEi360Connection, decryptEi360Secrets } from './ei360SecretService.js'

export class EI360IngestionError extends Error {
  constructor(code, status, message) {
    super(message)
    this.name = 'EI360IngestionError'
    this.code = code
    this.status = status
  }
}

/**
 * Dependency-injected ingest service. Providers supply only normalized candidates;
 * tenant, connection and asset ownership are resolved and enforced server-side.
 */
export function createEi360TelemetryIngestionService({
  Connection,
  Asset,
  Telemetry,
  connectorRegistry,
  decryptSecrets = decryptEi360Secrets,
  clock = () => new Date(),
}) {
  if (!Connection || !Asset || !Telemetry || !connectorRegistry) {
    throw new TypeError('Dependências da ingestão EI360 são obrigatórias.')
  }

  return {
    async ingestConnection({ empresa_id, connection_id, since = null, until = null }) {
      if (!empresa_id || !connection_id) {
        throw new EI360IngestionError('EI360_TENANT_REQUIRED', 400, 'Empresa e conexão são obrigatórias.')
      }

      const connection = await Connection.findOne({
        _id: connection_id,
        empresa_id,
        status: 'active',
      }).select('+secret_ciphertext').lean()
      if (!connection) throw new EI360IngestionError('EI360_CONNECTION_NOT_FOUND', 404, 'Conexão ativa não encontrada.')

      const connector = connectorRegistry.get(connection.provider)
      if (!connector) throw new EI360IngestionError('EI360_CONNECTOR_UNAVAILABLE', 503, 'Conector ainda não configurado.')

      let candidates
      try {
        const secrets = connection.secret_ciphertext
          ? decryptSecrets(connection.secret_ciphertext, connection._id)
          : {}
        candidates = await connector.fetchTelemetry({
          connection: publicEi360Connection(connection),
          secrets,
          since,
          until,
        })
      } catch (error) {
        await Connection.updateOne({ _id: connection._id, empresa_id }, {
          $set: { last_sync_status: 'error' },
        })
        throw new EI360IngestionError('EI360_CONNECTOR_FAILED', 502,
          // Só o conector que garante mensagem sem credencial (`seguro`) tem o texto repassado.
          error?.seguro === true ? error.message : 'Falha ao coletar dados da fonte autorizada.')
      }
      if (!Array.isArray(candidates)) {
        throw new EI360IngestionError('EI360_CONNECTOR_CONTRACT', 502, 'Conector retornou formato inválido.')
      }

      const collectedAt = clock()
      let normalized
      try {
        normalized = candidates.map((candidate) => normalizarLeituraTelemetry(candidate, {
          empresa_id,
          connection_id: connection._id,
          provider: connection.provider,
          connector_version: connector.version || '1',
          collected_at: collectedAt,
        }))
      } catch (error) {
        if (error instanceof EI360InputError) {
          throw new EI360IngestionError(error.code, 422, error.message)
        }
        throw new EI360IngestionError('EI360_NORMALIZATION_FAILED', 422, 'Não foi possível normalizar as leituras.')
      }

      const uniqueReadings = new Map()
      for (const reading of normalized) {
        const key = JSON.stringify([
          reading.connection_id, reading.source_record_id, reading.metric, reading.measured_at.toISOString(),
        ])
        const previous = uniqueReadings.get(key)
        if (previous && JSON.stringify(previous) !== JSON.stringify(reading)) {
          throw new EI360IngestionError('EI360_SOURCE_CONFLICT', 409, 'A fonte retornou leituras conflitantes para a mesma chave.')
        }
        uniqueReadings.set(key, reading)
      }
      const batch = [...uniqueReadings.values()]

      if (batch.length === 0) {
        await Connection.updateOne({ _id: connection._id, empresa_id }, {
          $set: { last_sync_at: collectedAt, last_sync_status: 'ok' },
        })
        return { received: 0, inserted: 0, updated: 0, duplicates: 0 }
      }

      const assetIds = [...new Set(batch.map((reading) => reading.ativo_id))]
      const assets = await Asset.find({ _id: { $in: assetIds }, empresa_id }).select('_id').lean()
      const ownedAssets = new Set(assets.map((asset) => String(asset._id)))
      if (assetIds.some((id) => !ownedAssets.has(String(id)))) {
        throw new EI360IngestionError('EI360_ASSET_OUT_OF_SCOPE', 403, 'Uma ou mais leituras não correspondem a ativos desta empresa.')
      }

      // timestamps: false — senão o Mongoose renova updatedAt e toda releitura conta como mudança.
      const operations = batch.map((reading) => {
        const filter = {
          empresa_id,
          connection_id: connection._id,
          source_record_id: reading.source_record_id,
          metric: reading.metric,
          measured_at: reading.measured_at,
        }
        if (reading.reading_kind !== 'interval') {
          return {
            updateOne: {
              filter, update: { $setOnInsert: { ...reading, createdAt: collectedAt } }, upsert: true, timestamps: false,
            },
          }
        }
        // Energia de um período só cresce: o equipamento que ficou sem internet completa
        // o dia depois. Uma resposta menor (falha da fonte) não apaga o que já foi lido.
        // `unit` no filtro: mudança de unidade colide no índice único em vez de comparar
        // grandezas diferentes.
        const { value, unit, ...fixos } = reading
        return {
          updateOne: {
            filter: { ...filter, unit },
            update: { $max: { value }, $setOnInsert: { ...fixos, unit, createdAt: collectedAt } },
            upsert: true,
            timestamps: false,
          },
        }
      })
      const result = await Telemetry.bulkWrite(operations, { ordered: true })
      await Connection.updateOne({ _id: connection._id, empresa_id }, {
        $set: { last_sync_at: collectedAt, last_sync_status: 'ok' },
      })

      const inserted = result.upsertedCount || 0
      return {
        received: normalized.length,
        inserted,
        updated: result.modifiedCount || 0,
        duplicates: normalized.length - inserted,
      }
    },
  }
}
