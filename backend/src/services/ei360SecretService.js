import EncryptionService from '../security/encryption.js'

const TAG = 'EI360ENCv1:'
let encryption = null

export function validarConfiguracaoCriptografiaEi360(masterKey = process.env.ENCRYPTION_KEY) {
  if (typeof masterKey !== 'string' || !/^[a-f0-9]{64}$/i.test(masterKey)) {
    throw new Error('ENCRYPTION_KEY inválida para EI360; configure uma chave hexadecimal de 32 bytes.')
  }
  return true
}

function cryptoService() {
  if (!encryption) {
    validarConfiguracaoCriptografiaEi360()
    encryption = new EncryptionService()
  }
  return encryption
}

export function isEncryptedEi360Secret(value) {
  return typeof value === 'string' && value.startsWith(TAG)
}

/** Encrypts a JSON object using the existing server-side AES-256-GCM service. */
export function encryptEi360Secrets(secrets, connectionId) {
  if (!connectionId) throw new TypeError('ID da conexão é obrigatório para proteger credenciais.')
  if (!secrets || typeof secrets !== 'object' || Array.isArray(secrets)) {
    throw new TypeError('Credenciais da integração devem ser um objeto.')
  }
  const encrypted = cryptoService().encrypt(JSON.stringify(secrets), String(connectionId))
  const envelope = {
    version: 1,
    data: encrypted.encryptedData,
    salt: encrypted.salt,
    iv: encrypted.iv,
    authTag: encrypted.authTag,
  }
  return TAG + Buffer.from(JSON.stringify(envelope), 'utf8').toString('base64')
}

/** Decrypts only in backend code that needs to call the provider. Never return to API. */
export function decryptEi360Secrets(ciphertext, connectionId) {
  if (!isEncryptedEi360Secret(ciphertext) || !connectionId) {
    throw new Error('Credencial EI360 inválida ou ausente.')
  }
  try {
    const envelope = JSON.parse(Buffer.from(ciphertext.slice(TAG.length), 'base64').toString('utf8'))
    if (envelope.version !== 1) throw new Error('version')
    const json = cryptoService().decrypt({
      encryptedData: envelope.data,
      salt: envelope.salt,
      iv: envelope.iv,
      authTag: envelope.authTag,
    }, String(connectionId))
    const value = JSON.parse(json)
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('shape')
    return value
  } catch {
    throw new Error('Não foi possível abrir as credenciais da integração.')
  }
}

/** Explicit allowlist used by API handlers; encrypted credentials never leave the backend. */
export function publicEi360Connection(connection) {
  if (!connection) return null
  const value = typeof connection.toObject === 'function' ? connection.toObject() : connection
  return {
    _id: value._id,
    empresa_id: value.empresa_id,
    cliente_id: value.cliente_id ?? null,
    ativo_id: value.ativo_id ?? null,
    provider: value.provider,
    status: value.status,
    scopes: value.scopes || [],
    consent_granted_at: value.consent_granted_at ?? null,
    consent_revoked_at: value.consent_revoked_at ?? null,
    last_sync_at: value.last_sync_at ?? null,
    last_sync_status: value.last_sync_status ?? 'never',
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  }
}
