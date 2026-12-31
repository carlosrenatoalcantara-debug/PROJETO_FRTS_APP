import { useState } from 'react'
import { Copy } from 'lucide-react'

export default function Copiar({ rotulo, valor }) {
  const [feito, setFeito] = useState('')
  async function copiar() { try { await navigator.clipboard.writeText(valor); setFeito('Copiado') } catch { setFeito('Selecione e copie') } }
  return (
    <div className="min-w-0">
      <p className="text-xs text-slate-500">{rotulo}</p>
      <button type="button" onClick={copiar} aria-label={`Copiar ${rotulo}`} className="flex max-w-full items-center gap-2 text-left text-sm font-medium text-slate-900 hover:text-primary-700">
        <span className="min-w-0 break-words tabular-nums">{valor}</span><Copy size={14} className="shrink-0" aria-hidden />
      </button>
      <p role="status" className="text-xs text-emerald-700">{feito}</p>
    </div>
  )
}
