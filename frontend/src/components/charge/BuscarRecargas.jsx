import { useEffect, useRef, useState } from 'react'
import { Zap } from 'lucide-react'
import Button from '../ui/Button'
import { periodoDaBusca } from './periodo'

export const PAINEL = 'https://zeeflow.cpomanager.com'
const codigo = (origem) => `javascript:(function(){var s=document.createElement('script');s.src='${origem}/charge/coletor.js?v='+Date.now();document.body.appendChild(s)})()`

/** Abre o painel; lá, o favorito baixa CSV e PDF e devolve a esta aba por mensagem. */
export default function BuscarRecargas({ mes, onArquivos }) {
  const [aberto, setAberto] = useState(false)
  const [copia, setCopia] = useState('')
  const favorito = useRef(null)
  const atual = useRef()
  atual.current = { mes, onArquivos }
  const painel = useRef(null)

  // href "javascript:" pelo DOM: o React bloqueia no JSX.
  useEffect(() => { favorito.current?.setAttribute('href', codigo(window.location.origin)) }, [])
  useEffect(() => {
    async function ouvir(e) {
      // Só o painel, e só a janela que esta tela abriu.
      if (e.origin !== PAINEL || !painel.current || e.source !== painel.current) return
      const responder = (d) => e.source.postMessage(d, PAINEL)
      if (e.data?.tipo === 'charge:pedir-periodo') return responder({ tipo: 'charge:periodo', ...periodoDaBusca(atual.current.mes) })
      if (e.data?.tipo !== 'charge:arquivos' || !Array.isArray(e.data.arquivos)) return
      const r = await atual.current.onArquivos(e.data.arquivos.slice(0, 2).map((a) => new File([a.dados], String(a.nome).slice(0, 120))))
      responder({ tipo: 'charge:resultado', ...r })
    }
    window.addEventListener('message', ouvir)
    return () => window.removeEventListener('message', ouvir)
  }, [])

  function abrir() {
    // Sem noopener: o painel precisa saber para qual aba devolver.
    painel.current = window.open(`${PAINEL}/painel`, 'forte-charge-painel')
    setAberto(true)
  }
  async function copiar() {
    try { await navigator.clipboard.writeText(codigo(window.location.origin)); setCopia('Copiado.') } catch { setCopia('O navegador não deixou copiar.') }
  }
  return (
    <div className="space-y-2">
      <Button variante="secundario" icone={Zap} onClick={abrir}>Buscar no Clube Charger</Button>
      {aberto && <p role="status" className="text-sm text-slate-700">Painel aberto. Entre, se ele pedir, e clique no favorito Forte Charge. Deixe esta aba aberta.</p>}
      <details className="text-sm text-slate-700">
        <summary className="cursor-pointer font-medium text-primary-700">Instalar o favorito (só na primeira vez)</summary>
        <div className="mt-2 space-y-2">
          <p>Mostre a barra de favoritos com Ctrl+Shift+B e arraste este botão para ela:</p>
          <a ref={favorito} href="#favorito" draggable onClick={(e) => e.preventDefault()} className="inline-flex cursor-grab items-center gap-1.5 rounded-full border border-primary-600 bg-white px-3 py-1 font-semibold text-primary-700"><Zap size={14} aria-hidden />Forte Charge</a>
          <p>Não conseguiu arrastar? <button type="button" onClick={copiar} className="font-medium text-primary-700 underline">Copie o código</button> e adicione um favorito com ele no lugar do endereço. {copia}</p>
        </div>
      </details>
    </div>
  )
}
