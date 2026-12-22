/**
 * chaveGoogleMapsService — chaves do Google Maps que o SERVIDOR pode usar (2026-12-20).
 *
 * Ordem: variável do servidor (Railway) e, depois, a cadastrada em
 * Configurações › Integrações por alguém da MESMA empresa (guardada cifrada).
 * Nunca registra nem devolve chave para fora do backend.
 */
// GOOGLEMAP_API_KEY: o nome que já existe no Railway (sem isso a foto saía 'sem_chave').
const VARIAVEIS = ['GOOGLE_MAPS_STATIC_KEY', 'GOOGLE_MAPS_API_KEY', 'GOOGLEMAP_API_KEY', 'VITE_GOOGLE_MAPS_API_KEY']

async function chaveDasConfiguracoes(empresa_id) {
  if (!empresa_id) return null
  try {
    const [{ default: User }, { ApiKey }, { default: EncryptionService }] = await Promise.all([
      import('../models/User.js'), import('../models/ApiKey.js'), import('../security/encryption.js')])
    const usuarios = await User.find({ empresa_id }).select('_id').lean()
    const chave = await ApiKey.findOne({
      integrationName: 'GoogleMaps', isActive: true, userId: { $in: usuarios.map((u) => String(u._id)) },
    }).sort({ createdAt: -1 }).lean()
    return chave ? new EncryptionService().decrypt(chave.encrypted, chave.userId) : null
  } catch (err) {
    console.warn('[google maps] chave das Configurações não lida:', err.name)
    return null
  }
}

/** Candidatas, sem repetição, na ordem em que devem ser tentadas. */
export async function chavesGoogleMaps({ empresa_id = null, env = process.env, dasConfiguracoes = chaveDasConfiguracoes } = {}) {
  const lista = VARIAVEIS.map((n) => env[n]?.trim())
  lista.push((await dasConfiguracoes(empresa_id))?.trim())
  return [...new Set(lista.filter(Boolean))]
}
