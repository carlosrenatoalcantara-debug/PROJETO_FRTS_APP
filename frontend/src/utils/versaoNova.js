/**
 * Versão nova publicada com a aba aberta (2026-12-06).
 *
 * Cada deploy na Vercel troca os arquivos das páginas (`Configuracoes-xxxx.js`)
 * e apaga os antigos. A aba que ficou aberta ainda aponta para os nomes velhos:
 * ao navegar, o import da página falha ("Failed to fetch dynamically imported
 * module") e a tela não carrega. A saída é recarregar — uma vez, para não entrar
 * em laço se o erro for outro.
 */
const CHAVE = 'fs_recarregou_versao_em'
const JANELA_MS = 30_000

export function ehErroDeVersaoAntiga(erro) {
  const msg = String(erro?.message ?? erro ?? '')
  return /dynamically imported module|Importing a module script failed|error loading dynamically imported|Unable to preload CSS|Expected a JavaScript/i.test(msg)
}

/** Recarrega a página se não recarregou há pouco. Devolve true se recarregou. */
export function recarregarParaVersaoNova(storage = window.sessionStorage, agora = Date.now(), recarregar = () => window.location.reload()) {
  let ultimo = 0
  try { ultimo = Number(storage.getItem(CHAVE)) || 0 } catch { /* storage bloqueado */ }
  if (agora - ultimo < JANELA_MS) return false
  try { storage.setItem(CHAVE, String(agora)) } catch { /* segue mesmo assim */ }
  recarregar()
  return true
}
