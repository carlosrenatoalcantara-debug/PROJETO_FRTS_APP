/**
 * pontoConfirmado — "a instalação é AQUI", dito por uma pessoa no mapa (2026-12-20).
 *
 * As coordenadas do projeto podem vir da busca pelo endereço, que às vezes só
 * acha a rua ou o centro da cidade. Serve para o sol; não serve para mostrar
 * foto ao cliente. A foto aérea só sai com este ponto confirmado — e só
 * enquanto ele for o mesmo das coordenadas do projeto.
 *
 * PURO — sem Mongoose, sem I/O.
 */
export const ZOOM_FOTO = Object.freeze({ min: 16, max: 21, padrao: 19 })

const num = (v) => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
const mesmo = (a, b) => num(a) !== null && num(b) !== null && Math.abs(num(a) - num(b)) < 1e-6
const txt = (v) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
const valido = (lat, lon) => lat !== null && lon !== null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180

/** Ponto que vale para a foto, ou null. */
export function pontoDaFoto(localizacao) {
  const p = localizacao?.ponto_confirmado
  if (!p?.confirmado_em) return null
  const lat = num(p.latitude), lon = num(p.longitude)
  if (!valido(lat, lon)) return null
  if (!mesmo(lat, localizacao.latitude) || !mesmo(lon, localizacao.longitude)) return null
  const z = Math.round(num(p.zoom) ?? ZOOM_FOTO.padrao)
  return { latitude: lat, longitude: lon, zoom: Math.min(ZOOM_FOTO.max, Math.max(ZOOM_FOTO.min, z)) }
}

/** Endereço que existia e virou outro: a confirmação antiga não vale mais. */
const enderecoMudou = (antes, depois) => ['endereco_completo', 'cep', 'cidade', 'estado']
  .some((k) => txt(antes?.[k]) && depois?.[k] !== undefined && txt(antes[k]) !== txt(depois[k]))

/**
 * O que gravar em `ponto_confirmado`. Quem e quando saem do servidor, nunca do
 * que a tela mandou. Confirmação repetida mantém o carimbo original.
 */
export function carimbarPonto({ antes = null, depois = null, por = null, agora = new Date() } = {}) {
  const p = depois?.ponto_confirmado
  if (!p) return null
  const lat = num(p.latitude), lon = num(p.longitude)
  if (!valido(lat, lon) || !mesmo(lat, depois.latitude) || !mesmo(lon, depois.longitude)) return null
  const velho = antes?.ponto_confirmado
  const repetido = velho?.confirmado_em && mesmo(velho.latitude, lat) && mesmo(velho.longitude, lon)
    && num(velho.zoom) === num(p.zoom)
  // Reconfirmar o mesmo ponto depois de trocar o endereço é uma gravação à parte.
  if (repetido) return enderecoMudou(antes, depois) ? null : velho
  return { latitude: lat, longitude: lon, zoom: num(p.zoom) ?? ZOOM_FOTO.padrao, confirmado_em: agora, confirmado_por: por }
}
