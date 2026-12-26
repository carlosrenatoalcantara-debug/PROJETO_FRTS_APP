import { useState } from 'react'

/**
 * Onde está o PDF original da ficha no OneDrive (2026-12-22). O navegador não
 * abre arquivo local por link: mostra o caminho e copia para colar no Explorer.
 */
export default function PdfNoOneDrive({ fichaPdf, rotulo = 'PDF da ficha no OneDrive' }) {
  const [copiado, setCopiado] = useState(false)
  if (!fichaPdf?.caminho) return null
  const caminho = `OneDrive\\${String(fichaPdf.caminho).split('/').join('\\')}`
  return (
    <p className="text-xs text-slate-500" data-testid="pdf-onedrive">
      {rotulo}: <span className="font-mono text-slate-700">{caminho}</span>{' '}
      <button type="button" className="underline" onClick={async () => {
        try { await navigator.clipboard.writeText(caminho); setCopiado(true) } catch { setCopiado(false) }
      }}>{copiado ? 'copiado' : 'copiar caminho'}</button>
      {fichaPdf.url && <> · <a className="underline" href={fichaPdf.url} target="_blank" rel="noreferrer">link de origem</a></>}
    </p>
  )
}
