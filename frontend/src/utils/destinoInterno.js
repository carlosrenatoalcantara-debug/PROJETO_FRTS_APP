/**
 * Caminho interno seguro para voltar depois do login, ou null.
 *
 * O navegador trata `\` como `/` e ignora tabulação e quebra de linha: `/\site`
 * e `/<tab>/site` levam para fora tanto quanto `//site`. Por isso recusa esses
 * caracteres e ainda confere se o endereço resolvido continua neste site.
 */
const PROIBIDOS = /[\\\u0000-\u001f\u007f]/

export function destinoInterno(volta) {
  if (typeof volta !== 'string' || !volta.startsWith('/') || volta.startsWith('//')) return null
  if (PROIBIDOS.test(volta)) return null
  let url
  try { url = new URL(volta, window.location.origin) } catch { return null }
  if (url.origin !== window.location.origin || url.pathname.startsWith('//')) return null
  if (/^\/login(\/|$)/i.test(url.pathname)) return null
  return url.pathname + url.search + url.hash
}
