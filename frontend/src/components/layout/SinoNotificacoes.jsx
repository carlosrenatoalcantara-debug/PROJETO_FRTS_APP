import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, Bell, Eye, Sparkles } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { listarNotificacoes, marcarLida, marcarTodasLidas } from '../../services/notificacoesApi'

export const INTERVALO_SINO_MS = 60_000

function quando(iso) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const min = Math.round((Date.now() - d.getTime()) / 60000)
  if (min < 1) return 'agora'
  if (min < 60) return `há ${min} min`
  const h = Math.round(min / 60)
  if (h < 24) return `há ${h} h`
  return d.toLocaleDateString('pt-BR')
}

/** Sino do topo: avisos da pessoa logada, atualizados a cada 60 s (aba visível). */
export default function SinoNotificacoes({ cor = '#48887b' }) {
  const [itens, setItens] = useState([])
  const [naoLidas, setNaoLidas] = useState(0)
  const [aberto, setAberto] = useState(false)
  const [indisponivel, setIndisponivel] = useState(false)
  const caixa = useRef(null)
  const navigate = useNavigate()

  const carregar = useCallback(async () => {
    if (typeof document !== 'undefined' && document.hidden) return
    try {
      const j = await listarNotificacoes(20)
      setItens(Array.isArray(j?.itens) ? j.itens : [])
      setNaoLidas(Number.isFinite(j?.nao_lidas) ? j.nao_lidas : 0)
      setIndisponivel(false)
    } catch {
      setIndisponivel(true)
    }
  }, [])

  useEffect(() => {
    carregar()
    const t = setInterval(carregar, INTERVALO_SINO_MS)
    const aoVoltar = () => { if (!document.hidden) carregar() }
    document.addEventListener('visibilitychange', aoVoltar)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', aoVoltar) }
  }, [carregar])

  useEffect(() => {
    if (!aberto) return
    const fora = (e) => { if (caixa.current && !caixa.current.contains(e.target)) setAberto(false) }
    const esc = (e) => { if (e.key === 'Escape') setAberto(false) }
    document.addEventListener('mousedown', fora)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', fora); document.removeEventListener('keydown', esc) }
  }, [aberto])

  async function abrirItem(n) {
    setAberto(false)
    if (!n.lida) {
      setItens((xs) => xs.map((x) => (x._id === n._id ? { ...x, lida: true } : x)))
      setNaoLidas((v) => Math.max(0, v - 1))
      marcarLida(n._id).catch(() => {})
    }
    if (typeof n.link === 'string' && n.link.startsWith('/')) navigate(n.link)
  }

  async function lerTodas() {
    setItens((xs) => xs.map((x) => ({ ...x, lida: true })))
    setNaoLidas(0)
    try { await marcarTodasLidas() } catch { carregar() }
  }

  const rotulo = naoLidas > 0 ? `Notificações: ${naoLidas} não lida(s)` : 'Notificações'

  return (
    <div className="relative" ref={caixa}>
      <button
        type="button"
        aria-label={rotulo}
        title={rotulo}
        aria-expanded={aberto}
        onClick={() => { setAberto((v) => !v); if (!aberto) carregar() }}
        className="relative p-2 rounded-lg hover:bg-slate-100 transition-colors"
        data-testid="sino"
      >
        <Bell size={18} className="text-slate-600" />
        {naoLidas > 0 && (
          <span
            className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full text-[10px] leading-4 font-semibold text-white text-center"
            style={{ backgroundColor: cor }}
            data-testid="sino-contador"
          >
            {naoLidas > 99 ? '99+' : naoLidas}
          </span>
        )}
      </button>

      {aberto && (
        <div className="absolute right-0 mt-1 w-80 max-h-[70vh] overflow-auto bg-white border border-slate-200 rounded-lg shadow-lg z-50" role="dialog" aria-label="Notificações">
          <div className="flex items-center justify-between px-3 py-2 border-b border-slate-100">
            <span className="text-sm font-semibold text-slate-800">Notificações</span>
            {naoLidas > 0 && (
              <button type="button" onClick={lerTodas} className="text-xs text-primary-700 hover:underline">Marcar todas como lidas</button>
            )}
          </div>
          {indisponivel && !itens.length ? (
            <p className="px-3 py-4 text-sm text-slate-500">Não foi possível carregar os avisos.</p>
          ) : !itens.length ? (
            <p className="px-3 py-4 text-sm text-slate-500">Nenhum aviso por enquanto.</p>
          ) : (
            <ul>
              {itens.map((n) => (
                <li key={n._id}>
                  <button
                    type="button"
                    onClick={() => abrirItem(n)}
                    className={`w-full text-left flex gap-2 px-3 py-2 hover:bg-slate-50 border-b border-slate-50 ${n.lida ? '' : 'bg-primary-50/60'}`}
                  >
                    {n.tipo === 'etiqueta_divergente' ? <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-600" /> : n.tipo === 'safira_pendencias' ? <Sparkles size={16} className="mt-0.5 shrink-0 text-primary-600" /> : <Eye size={16} className="mt-0.5 shrink-0 text-primary-600" />}
                    <span className="min-w-0">
                      <span className={`block text-sm ${n.lida ? 'text-slate-700' : 'font-semibold text-slate-900'}`}>{n.titulo}</span>
                      {n.mensagem && <span className="block text-xs text-slate-600 truncate">{n.mensagem}</span>}
                      <span className="block text-[11px] text-slate-400">{quando(n.createdAt)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
