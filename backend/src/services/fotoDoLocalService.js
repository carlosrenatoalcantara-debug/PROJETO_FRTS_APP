/**
 * fotoDoLocalService — imagem aérea do local para o PDF da proposta (2026-12-20).
 *
 * Google Static Maps, buscada na hora e nunca guardada. O logo e os créditos
 * vêm desenhados na própria imagem; não recortar. Qualquer falha fica sem imagem:
 * a proposta sai sem foto, nunca deixa de sair.
 *
 * As chaves vêm de chaveGoogleMapsService. Chave restrita por SITE é recusada
 * aqui: a chamada sai do servidor.
 */
export const FOTO = Object.freeze({ largura: 640, altura: 210 })
const LIMITE_MS = 6000

async function buscarFoto(ponto, chave, buscar) {
  const url = new URL('https://maps.googleapis.com/maps/api/staticmap')
  url.search = new URLSearchParams({
    center: `${ponto.latitude},${ponto.longitude}`, zoom: String(ponto.zoom),
    size: `${FOTO.largura}x${FOTO.altura}`, scale: '2', maptype: 'satellite', format: 'jpg',
    markers: `size:small|${ponto.latitude},${ponto.longitude}`, key: chave,
  }).toString()
  const r = await buscar(url, { signal: AbortSignal.timeout(LIMITE_MS) })
  // Com aviso no cabeçalho a imagem pode vir vazia ou com texto de erro.
  const aviso = r.headers.get('x-staticmap-api-warning')
  if (r.ok && !aviso && /^image\/jpe?g/i.test(r.headers.get('content-type') ?? '')) {
    return Buffer.from(await r.arrayBuffer())
  }
  console.warn(`[foto do local] não usada: HTTP ${r.status}${aviso ? ' com aviso' : ''}`)
  return null
}

/**
 * Tenta as chaves na ordem até uma ser aceita.
 * @returns {{ imagem: Buffer|null, situacao: 'ok'|'sem_ponto'|'sem_chave'|'recusada'|'sem_resposta' }}
 */
export async function fotoDoLocal(ponto, { chaves = [], buscar = fetch } = {}) {
  if (!ponto) return { imagem: null, situacao: 'sem_ponto' }
  if (!chaves.length) return { imagem: null, situacao: 'sem_chave' }
  try {
    for (const chave of chaves) {
      const imagem = await buscarFoto(ponto, chave, buscar)
      if (imagem) return { imagem, situacao: 'ok' }
    }
    return { imagem: null, situacao: 'recusada' }
  } catch (err) {
    // Só o tipo do erro: a mensagem pode trazer a URL, e a URL traz a chave.
    console.warn('[foto do local] não usada:', err.name)
    return { imagem: null, situacao: 'sem_resposta' }
  }
}
