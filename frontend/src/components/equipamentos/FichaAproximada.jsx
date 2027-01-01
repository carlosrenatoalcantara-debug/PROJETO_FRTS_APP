import { useState } from 'react'

/**
 * Marca "ficha aproximada" do cadastro (2027-01-01): os números vieram da ficha
 * de um modelo parecido. Grava na hora; não depende do Salvar do formulário.
 */
export default function FichaAproximada({ equipamento }) {
  const [marca, setMarca] = useState(equipamento?.ficha_aproximada ?? null)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState(null)
  if (!equipamento?._id) return null

  async function mudar(aproximada) {
    setSalvando(true); setErro(null)
    try {
      const res = await fetch(`/api/equipamentos/${equipamento._id}/ficha-aproximada`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ aproximada }),
      })
      const corpo = await res.json().catch(() => null)
      if (!res.ok || !corpo?.ok) throw new Error(corpo?.erro || `Erro ${res.status}`)
      setMarca(corpo.ficha_aproximada ?? null)
    } catch (e) { setErro(e.message) } finally { setSalvando(false) }
  }

  return (
    <div className={`rounded border px-3 py-2 text-sm ${marca ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-slate-200 text-slate-700'}`} data-testid="ficha-aproximada">
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-1" checked={!!marca} disabled={salvando} onChange={(e) => mudar(e.target.checked)} />
        <span>
          <span className="font-medium">Ficha aproximada</span>: os dados são de um modelo parecido, não deste.
          {marca && <span className="block text-xs">Serve para estudo. O projeto mostra um aviso e a homologação fica bloqueada até entrar a ficha exata.{marca.modelo_da_ficha ? ` Ficha usada: ${marca.modelo_da_ficha}.` : ''}</span>}
        </span>
      </label>
      {erro && <p role="alert" className="mt-1 text-xs text-red-700">{erro}</p>}
    </div>
  )
}
