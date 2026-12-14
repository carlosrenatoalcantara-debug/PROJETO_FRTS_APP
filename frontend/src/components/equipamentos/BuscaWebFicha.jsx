import { useState } from 'react'
import { Search } from 'lucide-react'

/**
 * BuscaWebFicha — 2026-12-13
 * Sem o PDF em mãos: digita fabricante + modelo e o sistema faz o que a pessoa
 * faria no Google (pesquisa, acha a ficha oficial, baixa e lê). O pedido entra
 * na mesma fila do upload; quem processa é o modal.
 */
export default function BuscaWebFicha({ onAdicionar, desabilitado = false, exemplo = 'TSM-NEG21C.20' }) {
  const [fabricante, setFabricante] = useState('')
  const [modelo, setModelo] = useState('')
  const valido = modelo.replace(/[^a-z0-9]/gi, '').length >= 3

  function adicionar(e) {
    e?.preventDefault?.()
    if (!valido || desabilitado) return
    onAdicionar({ fabricante: fabricante.trim(), modelo: modelo.trim() })
    setModelo('')
  }

  return (
    <form onSubmit={adicionar} className="border border-brand-line rounded-xl p-4 space-y-2" data-testid="busca-web-ficha">
      <p className="text-sm font-semibold text-brand-ink">Sem o PDF? Buscar a ficha na web</p>
      <div className="flex flex-wrap gap-2">
        <input
          type="text" placeholder="Fabricante" value={fabricante} disabled={desabilitado}
          onChange={(e) => setFabricante(e.target.value)}
          className="flex-1 min-w-[8rem] px-3 py-2 border border-brand-line rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-forest"
        />
        <input
          type="text" placeholder={`Modelo * (ex.: ${exemplo})`} value={modelo} disabled={desabilitado}
          onChange={(e) => setModelo(e.target.value)}
          className="flex-[2] min-w-[10rem] px-3 py-2 border border-brand-line rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-forest"
        />
        <button
          type="submit" disabled={!valido || desabilitado}
          className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium bg-brand-forest text-white hover:bg-brand-forestHover disabled:opacity-40"
        >
          <Search size={14} /> Buscar na web
        </button>
      </div>
      <p className="text-xs text-brand-muted">Pesquisa a ficha oficial, baixa e lê. Entra na fila abaixo; confira os dados antes de usar.</p>
    </form>
  )
}
