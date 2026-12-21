/**
 * fotoDoLocalService — imagem aérea do local para o PDF da proposta (2026-12-20).
 *
 * Google Static Maps, buscada na hora e nunca guardada. O logo e os créditos
 * vêm desenhados na própria imagem; não recortar. Qualquer falha devolve null:
 * a proposta sai sem foto, nunca deixa de sair.
 *
 * `GOOGLE_MAPS_STATIC_KEY`: chave de SERVIDOR, só com a Maps Static API liberada.
 * A do navegador é restrita por site e não funciona aqui.
 */
export const FOTO = Object.freeze({ largura: 640, altura: 210 })
const LIMITE_MS = 6000

export async function fotoDoLocal(ponto, { chave = process.env.GOOGLE_MAPS_STATIC_KEY, buscar = fetch } = {}) {
  if (!ponto || !chave) return null
  const url = new URL('https://maps.googleapis.com/maps/api/staticmap')
  url.search = new URLSearchParams({
    center: `${ponto.latitude},${ponto.longitude}`, zoom: String(ponto.zoom),
    size: `${FOTO.largura}x${FOTO.altura}`, scale: '2', maptype: 'satellite', format: 'jpg',
    markers: `size:small|${ponto.latitude},${ponto.longitude}`, key: chave,
  }).toString()
  try {
    const r = await buscar(url, { signal: AbortSignal.timeout(LIMITE_MS) })
    // Com aviso no cabeçalho a imagem pode vir vazia ou com texto de erro.
    const aviso = r.headers.get('x-staticmap-api-warning')
    if (!r.ok || aviso || !/^image\/jpe?g/i.test(r.headers.get('content-type') ?? '')) {
      console.warn(`[foto do local] não usada: HTTP ${r.status}${aviso ? ' com aviso' : ''}`)
      return null
    }
    return Buffer.from(await r.arrayBuffer())
  } catch (err) {
    // Só o tipo do erro: a mensagem pode trazer a URL, e a URL traz a chave.
    console.warn('[foto do local] não usada:', err.name)
    return null
  }
}
