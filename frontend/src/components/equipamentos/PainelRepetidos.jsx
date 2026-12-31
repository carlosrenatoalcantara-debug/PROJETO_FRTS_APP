import { useEffect, useRef, useState } from 'react'
import { Copy, Loader2 } from 'lucide-react'
import Card, { CardBody } from '../ui/Card'
import Button from '../ui/Button'

const RELACAO = { duplicado: 'Mesmo modelo cadastrado mais de uma vez', provavel_digitacao: 'Provável erro de digitação no modelo' }
const SUGESTAO = {
  manter: { texto: 'manter', cor: 'bg-emerald-50 text-emerald-700' },
  remover: { texto: 'sugerido remover', cor: 'bg-red-50 text-red-700' },
  trocar_nos_projetos: { texto: 'em uso — troque nos projetos antes', cor: 'bg-amber-50 text-amber-800' },
}

/**
 * AE — repetidos no catálogo. Só SUGERE: a remoção é sua, pelo excluir normal
 * (que recusa equipamento em uso). Quem fica deve receber a ficha do
 * fabricante (Editar → Buscar na ficha).
 */
export default function PainelRepetidos({ tipo = 'inversor', titulo = null, aoRemover, aoEditar, aoUnificar, versaoLista = 0 }) {
  const [estado, setEstado] = useState('ocioso') // ocioso | lendo | pronto
  const [grupos, setGrupos] = useState([])
  const [erro, setErro] = useState(null)
  const jaVerificou = useRef(false)
  // Lista mudou (ex.: removeu um repetido): refaz a verificação já exibida.
  useEffect(() => { if (jaVerificou.current) verificar() }, [versaoLista]) // eslint-disable-line react-hooks/exhaustive-deps

  async function verificar() {
    setEstado('lendo'); setErro(null)
    try {
      const res = await fetch(`/api/equipamentos/repetidos?tipo=${encodeURIComponent(tipo)}`)
      const corpo = await res.json().catch(() => null)
      if (!res.ok || !corpo?.ok) throw new Error(corpo?.erro || `Erro ${res.status}.`)
      setGrupos(corpo.grupos ?? [])
      jaVerificou.current = true
      setEstado('pronto')
    } catch (e) {
      setErro(e.message); setEstado('ocioso')
    }
  }

  return (
    <Card>
      <CardBody>
        <section aria-label="Repetidos no catálogo" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-800">Repetidos no catálogo (AE){titulo ? ` — ${titulo}` : ''}</h2>
              <p className="text-xs text-slate-500">Mesmo modelo com grafia diferente, fabricante ausente ou erro de digitação. Sufixo de versão (-S, LV, SC, P…) não entra aqui: é outro produto. Nada é apagado sozinho.</p>
            </div>
            <Button variante="secundario" onClick={verificar} disabled={estado === 'lendo'}>
              {estado === 'lendo' ? <><Loader2 size={14} className="mr-1.5 inline animate-spin" />Verificando…</> : <><Copy size={14} className="mr-1.5 inline" />Verificar repetidos</>}
            </Button>
          </div>
          {erro && <p role="alert" className="text-sm text-red-600">{erro}</p>}
          {estado === 'pronto' && grupos.length === 0 && <p className="text-sm text-emerald-700">Nenhum repetido encontrado.</p>}
          {grupos.map((g) => (
            <div key={g.manter} className="rounded border border-slate-200 p-3" data-relacao={g.relacao}>
              <p className="text-xs font-medium text-slate-600">{RELACAO[g.relacao] ?? g.relacao}</p>
              <ul className="mt-2 space-y-1.5">
                {g.itens.map((i) => {
                  const s = SUGESTAO[i.sugestao]
                  return (
                    <li key={i._id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span className="text-slate-800">
                        <strong>{i.modelo}</strong> · {i.fabricante_ausente ? <em className="text-red-700">fabricante ausente ({i.fabricante})</em> : i.fabricante}
                        <span className="text-xs text-slate-500"> · {i.completude} campos{i.tem_ficha ? ' · ficha guardada' : ''}{i.em_uso ? ` · em ${i.em_uso} projeto(s)` : ''}</span>
                      </span>
                      <span className="flex items-center gap-2">
                        <span className={`rounded px-1.5 py-0.5 text-xs ${s?.cor ?? ''}`}>{s?.texto ?? i.sugestao}</span>
                        {i.sugestao === 'manter' && (
                          <button type="button" className="text-xs underline text-slate-700" onClick={() => aoEditar?.(i._id)}>editar / ficha</button>
                        )}
                        {i.sugestao !== 'manter' && aoUnificar && (
                          <button type="button" className="text-xs underline text-violet-800" onClick={() => aoUnificar(g.manter, i)}>unificar no que fica</button>
                        )}
                        {i.sugestao === 'remover' && !aoUnificar && (
                          <button type="button" className="text-xs underline text-red-700" onClick={() => aoRemover?.(i)}>remover</button>
                        )}
                      </span>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </section>
      </CardBody>
    </Card>
  )
}
