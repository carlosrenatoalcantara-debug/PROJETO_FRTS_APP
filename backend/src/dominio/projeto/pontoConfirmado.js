/**
 * pontoConfirmado — "a instalação é AQUI", dito por uma pessoa no mapa (2026-12-20).
 *
 * As coordenadas do projeto podem vir da busca pelo endereço, que às vezes só
 * acha a rua ou o centro da cidade. Serve para o sol; não serve para mostrar
 * foto ao cliente. A foto aérea só sai com este ponto confirmado como EXATO.
 *
 * 2026-12-22 (decisão do usuário): o mapa foi para a página Projeto e marcar o
 * local passou a ser OBRIGATÓRIO para gerar/enviar a proposta, nos projetos
 * criados a partir de `LOCAL_OBRIGATORIO_DESDE` (os antigos só avisam).
 *   • precisao 'exato'      → atende a regra e põe a foto aérea no PDF;
 *   • precisao 'aproximado' → ponto na cidade, sem conta com o endereço: atende
 *     a regra (clima é por cidade, a COSERN dá a coordenada exata na
 *     homologação), mas o PDF sai sem foto — ela mostraria o lugar errado.
 * Corrigir o endereço não derruba a confirmação enquanto as coordenadas do
 * projeto ficarem a até `TOLERANCIA_M` do ponto confirmado.
 *
 * PURO — sem Mongoose, sem I/O.
 */
export const ZOOM_FOTO = Object.freeze({ min: 16, max: 21, padrao: 19 })
export const PRECISOES = Object.freeze(['exato', 'aproximado'])
export const TOLERANCIA_M = 300
/** Projetos criados a partir daqui precisam do local confirmado (opção A, 22/12). */
export const LOCAL_OBRIGATORIO_DESDE = new Date('2026-12-23T03:00:00.000Z')   // 23/12 00:00 em Natal

const num = (v) => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
const valido = (lat, lon) => lat !== null && lon !== null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180
const precisaoDe = (p) => (p?.precisao === 'aproximado' ? 'aproximado' : 'exato')   // gravado antes de 22/12 = exato

/** Distância em metros entre dois pontos (haversine). null se algum faltar. */
export function distanciaM(lat1, lon1, lat2, lon2) {
  const a1 = num(lat1), o1 = num(lon1), a2 = num(lat2), o2 = num(lon2)
  if (!valido(a1, o1) || !valido(a2, o2)) return null
  const r = (g) => (g * Math.PI) / 180
  const h = Math.sin(r(a2 - a1) / 2) ** 2 + Math.cos(r(a1)) * Math.cos(r(a2)) * Math.sin(r(o2 - o1) / 2) ** 2
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)))
}
const perto = (p, loc) => {
  const d = distanciaM(p?.latitude, p?.longitude, loc?.latitude, loc?.longitude)
  return d !== null && d <= TOLERANCIA_M
}

/** Confirmação que vale para a regra (exata ou aproximada), ou null. */
export function pontoValido(localizacao) {
  const p = localizacao?.ponto_confirmado
  if (!p?.confirmado_em || !perto(p, localizacao)) return null
  return { ...p, precisao: precisaoDe(p) }
}

/** Ponto que vale para a foto (só o exato), ou null. */
export function pontoDaFoto(localizacao) {
  const p = pontoValido(localizacao)
  if (!p || p.precisao !== 'exato') return null
  const z = Math.round(num(p.zoom) ?? ZOOM_FOTO.padrao)
  return { latitude: num(p.latitude), longitude: num(p.longitude), zoom: Math.min(ZOOM_FOTO.max, Math.max(ZOOM_FOTO.min, z)) }
}

/**
 * O que gravar em `ponto_confirmado`. Quem e quando saem do servidor, nunca do
 * que a tela mandou. Confirmação repetida mantém o carimbo original.
 */
export function carimbarPonto({ antes = null, depois = null, por = null, agora = new Date() } = {}) {
  const p = depois?.ponto_confirmado
  if (!p) return null
  const lat = num(p.latitude), lon = num(p.longitude)
  if (!valido(lat, lon) || !perto({ latitude: lat, longitude: lon }, depois)) return null
  const precisao = precisaoDe(p)
  const velho = antes?.ponto_confirmado
  const repetido = velho?.confirmado_em && num(velho.latitude) === lat && num(velho.longitude) === lon
    && num(velho.zoom) === num(p.zoom) && precisaoDe(velho) === precisao
  if (repetido) return velho
  return { latitude: lat, longitude: lon, zoom: num(p.zoom) ?? ZOOM_FOTO.padrao, precisao, confirmado_em: agora, confirmado_por: por }
}

/** O projeto está sob a regra? Só os criados a partir do corte. */
export function localExigido(projeto, desde = LOCAL_OBRIGATORIO_DESDE) {
  const criado = projeto?.createdAt ? new Date(projeto.createdAt) : null
  return Boolean(criado && !Number.isNaN(criado.getTime()) && criado >= desde)
}

/**
 * Pendência que impede gerar/enviar a proposta, ou null. O lugar é do grupo:
 * basta uma opção com o local confirmado (as irmãs recebem a mesma localização).
 */
export function pendenciaDoLocal({ base, projetos = [] } = {}, desde = LOCAL_OBRIGATORIO_DESDE) {
  if (!localExigido(base, desde)) return null
  if ([base, ...projetos].some((x) => pontoValido(x?.localizacao))) return null
  return {
    codigo: 'LOCAL_NAO_CONFIRMADO',
    erro: 'Marque o local da instalação no mapa (página Projeto › Cadastro) antes de gerar ou enviar a proposta.',
  }
}
