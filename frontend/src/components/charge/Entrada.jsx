import { useRef, useState } from 'react'
import { Upload } from 'lucide-react'
import { chargeApi } from '../../services/chargeApi'
import BuscarRecargas from './BuscarRecargas'
import { diaBr, mesBr, numero, reais } from './formato'

const COR = { gravado: 'text-emerald-700', ja_estava: 'text-slate-600', conferir: 'text-amber-800', erro: 'text-red-700' }
const ROTULO = { gravado: 'Gravado', ja_estava: 'Já estava gravado', conferir: 'Precisa conferir', erro: 'Não carregado' }
function resumo(i) {
  if (i.texto) return i.texto
  if (i.tipo === 'conta') return `Conta de luz, ${reais(i.total)}, ${numero(i.kwh, 0)} kWh.`
  return `${i.recargas} recargas, ${numero(i.kwh, 3)} kWh.${i.sem_termino ? ` ${i.sem_termino} sem término ou contato no CSV.` : ''}`
}

/** Arquivos de UM condomínio; o servidor reconhece cada arquivo e grava o que não deixa dúvida. */
export default function Entrada({ local, mes, onFeito }) {
  const [ocupado, setOcupado] = useState(false)
  const [sobre, setSobre] = useState(false)
  const [itens, setItens] = useState(null)
  const [erro, setErro] = useState('')
  const entrada = useRef()

  /** Devolve o resumo que o painel do Clube Charger mostra a quem clicou no favorito. */
  async function enviar(lista) {
    const arquivos = [...lista]
    if (!arquivos.length || ocupado) return { erro: 'O Forte Charge está ocupado. Tente de novo.' }
    setOcupado(true); setErro(''); setItens(null)
    try { const r = await chargeApi.entrada(local._id, arquivos); setItens(r); await onFeito(r); return { texto: r.map((i) => `${[i.local?.nome ?? i.arquivo, i.carregador].filter(Boolean).join(', ')}: ${ROTULO[i.situacao].toLowerCase()}`).join('\n') } } catch (e) { setErro(e.message); return { erro: e.message } } finally { setOcupado(false); if (entrada.current) entrada.current.value = '' }
  }

  return (
    <div className="space-y-3">
      <label onDragOver={(e) => { e.preventDefault(); setSobre(true) }} onDragLeave={() => setSobre(false)} onDrop={(e) => { e.preventDefault(); setSobre(false); enviar(e.dataTransfer.files) }}
        className={`flex cursor-pointer flex-col items-center gap-1 rounded-lg border border-dashed p-6 text-center focus-within:border-primary-500 hover:border-primary-400 ${sobre ? 'border-primary-500 bg-primary-50' : 'border-slate-300'}`}>
        <Upload size={20} className="text-slate-500" aria-hidden />
        <span className="text-sm font-medium text-slate-800">{ocupado ? 'Lendo os arquivos…' : `Solte aqui os arquivos de ${local.nome}`}</span>
        <span className="text-xs text-slate-500">Conta de luz, CSV e PDF do Clube Charger. O que for de outro condomínio não entra aqui.</span>
        <input ref={entrada} type="file" multiple accept=".pdf,.csv" aria-label="Arquivos do condomínio" className="sr-only" disabled={ocupado} onChange={(e) => enviar(e.target.files)} />
      </label>
      <BuscarRecargas mes={mes} onArquivos={enviar} />
      {erro && <p role="alert" className="text-sm text-red-600">{erro}</p>}
      {itens && (
        <ul role="status" className="divide-y divide-slate-200 text-sm">
          {itens.map((i, n) => (
            <li key={n} className="py-2">
              <p className="font-medium text-slate-900">{[i.local?.nome, i.carregador, i.mes && mesBr(i.mes), i.periodo && `${diaBr(i.periodo.de)} a ${diaBr(i.periodo.ate)}`].filter(Boolean).join(', ') || i.arquivo} <span className={COR[i.situacao]}>{ROTULO[i.situacao]}</span></p>
              <p className="text-slate-600">{resumo(i)}</p>
              {i.local && <p className="truncate text-xs text-slate-500">{i.arquivo}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
