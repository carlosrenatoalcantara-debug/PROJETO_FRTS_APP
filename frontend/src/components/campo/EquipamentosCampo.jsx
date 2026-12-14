import { useCallback, useEffect, useState } from 'react'
import LeitorCodigo from './LeitorCodigo'

/**
 * Equipamentos da obra no link do instalador — 2026-12-07.
 *
 * Inversores e micros desenhados como no unifilar (um por arranjo, até a rede).
 * Tocar num equipamento abre o registro: número de série, datalogger e senha
 * (quando houver). Os números vêm da câmera (código de barras) ou digitados.
 * A senha é gravada cifrada e nunca volta para esta tela.
 */
const api = (token, sufixo = '') => `/api/publico/campo/${encodeURIComponent(token)}/equipamentos${sufixo}`

async function pedir(url, opcoes) {
  const r = await fetch(url, { cache: 'no-store', ...opcoes })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.erro || `Erro ${r.status}`)
  return j
}

function Registro({ token, eq, onSalvo, onFechar }) {
  const [serie, setSerie] = useState(eq.numero_serie ?? '')
  const [logger, setLogger] = useState(eq.logger_id ?? '')
  const [senha, setSenha] = useState('')
  const [lendo, setLendo] = useState(null)   // 'serie' | 'logger'
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState(null)

  const lido = useCallback((texto) => {
    if (lendo === 'serie') setSerie(texto); else setLogger(texto)
    setLendo(null)
  }, [lendo])

  async function salvar() {
    setSalvando(true); setErro(null)
    try {
      const corpo = { numero_serie: serie, logger_id: logger, codigo: eq.codigo }
      if (senha) corpo.senha = senha
      const j = await pedir(api(token, `/${eq._id}`), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) })
      onSalvo(j.equipamento)
    } catch (e) { setErro(e.message) } finally { setSalvando(false) }
  }

  const campo = 'mt-0.5 w-full rounded border border-brand-muted px-2 py-2 font-mono text-sm'
  return (
    <div className="fixed inset-0 z-40 flex items-end bg-black/40 sm:items-center sm:justify-center" role="dialog" aria-label={`Registrar ${eq.codigo}`}>
      <div className="w-full rounded-t-lg bg-white p-4 sm:max-w-md sm:rounded-lg">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-sm font-semibold text-brand-ink">{eq.codigo} · {eq.tipo === 'microinversor' ? 'Microinversor' : 'Inversor'}</p>
            <p className="text-xs text-brand-muted">{[eq.fabricante, eq.modelo].filter(Boolean).join(' ')}</p>
          </div>
          <button type="button" className="text-sm text-brand-muted underline" onClick={onFechar}>fechar</button>
        </div>

        <label className="mt-3 block text-xs text-brand-muted">Número de série do {eq.tipo === 'microinversor' ? 'micro' : 'inversor'}
          <div className="flex gap-2">
            <input className={campo} value={serie} onChange={(e) => setSerie(e.target.value)} aria-label="Número de série" autoCapitalize="characters" />
            <button type="button" className="mt-0.5 shrink-0 rounded bg-brand-deep px-3 text-sm text-white" onClick={() => setLendo('serie')}>ler</button>
          </div>
        </label>
        <label className="mt-3 block text-xs text-brand-muted">Número do datalogger (Wi-Fi / DTU)
          <div className="flex gap-2">
            <input className={campo} value={logger} onChange={(e) => setLogger(e.target.value)} aria-label="Número do datalogger" autoCapitalize="characters" />
            <button type="button" className="mt-0.5 shrink-0 rounded bg-brand-deep px-3 text-sm text-white" onClick={() => setLendo('logger')}>ler</button>
          </div>
        </label>
        <label className="mt-3 block text-xs text-brand-muted">Senha do datalogger (se tiver)
          <input className={campo} value={senha} onChange={(e) => setSenha(e.target.value)} aria-label="Senha do datalogger" autoComplete="off"
            placeholder={eq.senha_definida ? 'já registrada — digite só para trocar' : ''} />
        </label>
        <p className="mt-1 text-[11px] text-brand-muted">A senha é guardada cifrada; só a engenharia consegue ver.</p>

        {erro && <p className="mt-2 text-sm text-red-700" role="alert">{erro}</p>}
        <button type="button" disabled={salvando || (!serie && !logger && !senha)} onClick={salvar}
          className="mt-4 w-full rounded bg-emerald-600 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
          {salvando ? 'Salvando…' : 'Salvar'}
        </button>
      </div>
      {lendo && <LeitorCodigo titulo={lendo === 'serie' ? 'Código do número de série' : 'Código do datalogger'} onLer={lido} onFechar={() => setLendo(null)} />}
    </div>
  )
}

export default function EquipamentosCampo({ token }) {
  const [eqs, setEqs] = useState(null)
  const [erro, setErro] = useState(null)
  const [aberto, setAberto] = useState(null)

  useEffect(() => {
    let vivo = true
    pedir(api(token)).then((j) => vivo && setEqs(j.equipamentos ?? [])).catch((e) => vivo && setErro(e.message))
    return () => { vivo = false }
  }, [token])

  if (erro) return <p className="text-sm text-red-700" role="alert">{erro}</p>
  if (!eqs) return <p className="text-sm text-brand-muted">Carregando…</p>
  if (!eqs.length) return <p className="text-sm text-brand-muted">Nenhum inversor ou microinversor neste projeto.</p>

  const arranjos = [...new Set(eqs.map((e) => e.arranjo_id ?? ''))]
  const feitos = eqs.filter((e) => e.numero_serie).length
  function salvo(novo) {
    setEqs((l) => l.map((e) => (e._id === novo._id ? { ...e, ...novo, codigo: e.codigo } : e)))
    setAberto(null)
  }

  return (
    <div>
      <p className="text-sm text-brand-ink">Toque no equipamento para registrar o número de série, o datalogger e a senha. <strong>{feitos} de {eqs.length}</strong> com número de série.</p>
      {arranjos.map((a, i) => (
        <div key={a} className="mt-3 rounded border border-brand-line p-3">
          {arranjos.length > 1 && <p className="mb-2 text-xs font-semibold uppercase text-brand-muted">Arranjo {i + 1}</p>}
          <div className="flex flex-wrap justify-center gap-3">
            {eqs.filter((e) => (e.arranjo_id ?? '') === a).map((e) => {
              const ok = !!e.numero_serie
              return (
                <button key={e._id} type="button" onClick={() => setAberto(e)} aria-label={`Registrar ${e.codigo}`}
                  className={`w-40 rounded-lg border-2 p-2 text-left ${ok ? 'border-emerald-500 bg-emerald-50' : 'border-slate-400 bg-brand-cream'}`}>
                  <div className="text-sm font-bold text-brand-ink">{e.codigo} {ok ? '✓' : ''}</div>
                  <div className="truncate text-[11px] text-brand-muted">{[e.fabricante, e.modelo].filter(Boolean).join(' ')}</div>
                  <div className="mt-1 truncate font-mono text-[11px] text-brand-ink">{e.numero_serie ?? 'sem nº de série'}</div>
                  {e.logger_id && <div className="truncate font-mono text-[11px] text-brand-muted">DL {e.logger_id}{e.senha_definida ? ' · senha ✓' : ''}</div>}
                </button>
              )
            })}
          </div>
          <div className="mx-auto mt-2 h-4 w-0.5 bg-slate-400" />
          <div className="mx-auto w-24 rounded border-2 border-slate-500 py-1 text-center text-xs font-bold text-brand-muted">REDE</div>
        </div>
      ))}
      {aberto && <Registro token={token} eq={aberto} onSalvo={salvo} onFechar={() => setAberto(null)} />}
    </div>
  )
}
