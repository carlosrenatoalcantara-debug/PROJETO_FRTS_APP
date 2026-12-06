import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Sparkles } from 'lucide-react'

/**
 * Chama a Safira para os equipamentos de um projeto (unifilar, homologação).
 * Ela pesquisa a ficha do fabricante e deixa a proposta na fila — o catálogo
 * só muda quando alguém aprova em Equipamentos › Safira.
 *
 * Com `projetoId` a Safira descobre sozinha os equipamentos do projeto, e o
 * botão aparece sempre (não depende de aviso na tela).
 * @param {{ ids?: string[], projetoId?: string, className?: string }} props
 */
export default function BotaoSafira({ ids = [], projetoId = null, className = '' }) {
  const [estado, setEstado] = useState('ocioso') // ocioso | chamando | feito | erro
  const [resposta, setResposta] = useState(null)
  const validos = [...new Set(ids.filter(Boolean).map(String))]
  if (!validos.length && !projetoId) return null

  async function chamar() {
    setEstado('chamando')
    try {
      const res = await fetch('/api/safira/rodar', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(projetoId ? { projeto_id: projetoId, ids: validos } : { ids: validos }),
      })
      const corpo = await res.json().catch(() => null)
      if (!res.ok || corpo?.ok === false) throw new Error(corpo?.erro || `Erro ${res.status}`)
      setResposta(corpo); setEstado('feito')
    } catch (e) {
      setResposta({ erro: e.message }); setEstado('erro')
    }
  }

  return (
    <div className={`flex flex-col gap-1 ${className}`}>
      <button type="button" onClick={chamar} disabled={estado === 'chamando'}
        className="inline-flex w-fit items-center gap-1.5 rounded border border-violet-300 bg-violet-50 px-2.5 py-1 text-xs font-semibold text-violet-800 hover:bg-violet-100 disabled:opacity-50">
        <Sparkles size={13} /> {estado === 'chamando' ? 'Chamando a Safira…' : 'Safira: conferir equipamentos'}
      </button>
      {estado === 'erro' && <p className="text-xs text-red-700">{resposta?.erro}</p>}
      {estado === 'feito' && (
        <div className="text-xs text-slate-700" role="status">
          {resposta.alvos?.length > 0
            ? <>A Safira está pesquisando {resposta.alvos.map((a) => a.rotulo).join(', ')} (1 a 3 min cada). </>
            : <>{resposta.aviso ?? 'Nada para pesquisar agora: os equipamentos deste projeto estão com a ficha em dia.'} </>}
          {resposta.ignorados?.length > 0 && (
            <span>{resposta.ignorados.map((i) => `${i.rotulo ?? 'equipamento'}: ${i.motivo}`).join('; ')}. </span>
          )}
          <Link to="/equipamentos/safira" target="_blank" className="font-semibold text-violet-800 underline">Aprovar em Equipamentos › Safira</Link>
        </div>
      )}
    </div>
  )
}
