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

/** Código que traz o modelo escrito ("MODEL:SUN-5K;SN:123" ou JSON) → { modelo, serie }. */
export function lerCodigo(texto) {
  const t = String(texto ?? '').trim()
  const pares = {}
  try { if (t.startsWith('{')) for (const [k, v] of Object.entries(JSON.parse(t))) pares[k] = v } catch { /* não é JSON */ }
  if (!Object.keys(pares).length) {
    for (const p of t.split(/[;,\n|]/)) { const m = p.match(/^\s*([A-Za-zº°./ ]{2,20})\s*[:=]\s*(.+?)\s*$/); if (m) pares[m[1]] = m[2] }
  }
  const achar = (re) => { const k = Object.keys(pares).find((c) => re.test(c.replace(/[^A-Za-z]/g, ''))); return k && ['string', 'number'].includes(typeof pares[k]) ? String(pares[k]).trim() || null : null }
  return { modelo: achar(/^(model|modelo|modelno|modelname|type|pn|partnumber)$/i), serie: achar(/^(sn|serial|serialno|serialnumber|nserie|numerodeserie)$/i) }
}

/** O modelo da etiqueta é o do projeto? Diferença avisa a engenharia; não trava a instalação. */
function ConferirModelo({ token, eq, sugestao, onConferido }) {
  const [outro, setOutro] = useState(false)
  const [modelo, setModelo] = useState('')
  const [lendo, setLendo] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState(null)
  const c = eq.conferencia
  const mandar = useCallback(async (corpo) => {
    setOcupado(true); setErro(null)
    try {
      const j = await pedir(api(token, `/${eq._id}/modelo`), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...corpo, codigo: eq.codigo }) })
      setOutro(false); onConferido(j.equipamento)
    } catch (e) { setErro(e.message) } finally { setOcupado(false) }
  }, [token, eq._id, eq.codigo, onConferido])
  // O código lido já trazia o modelo: confere sem perguntar.
  useEffect(() => { if (sugestao) mandar({ modelo_etiqueta: sugestao }) }, [sugestao, mandar])
  const lido = useCallback((t) => { setLendo(false); setModelo(lerCodigo(t).modelo ?? t) }, [])
  const nome = [eq.fabricante, eq.modelo].filter(Boolean).join(' ') || 'sem modelo no projeto'
  const botao = 'rounded px-3 py-2 text-sm font-medium disabled:opacity-50'
  return (
    <div className={`mt-3 rounded border p-3 text-sm ${c?.situacao === 'divergente' ? 'border-amber-400 bg-amber-50' : c ? 'border-emerald-300 bg-emerald-50' : 'border-slate-300'}`} data-testid="conferir-modelo">
      {c?.situacao === 'divergente' && <p className="text-amber-900">A etiqueta mostra <strong>{c.lido}</strong>, diferente do projeto. A engenharia foi avisada: confirme com ela antes de ligar.</p>}
      {c && c.situacao !== 'divergente' && <p className="text-emerald-800">Modelo conferido ✓</p>}
      {!c && <p className="text-slate-800">O modelo na etiqueta é exatamente <strong>{nome}</strong>?</p>}
      {outro ? (
        <div className="mt-2">
          <label className="block text-xs text-slate-600">Modelo que está na etiqueta
            <div className="flex gap-2">
              <input className="mt-0.5 w-full rounded border border-slate-300 px-2 py-2 font-mono text-sm" value={modelo} onChange={(e) => setModelo(e.target.value)} aria-label="Modelo da etiqueta" autoCapitalize="characters" />
              <button type="button" className="mt-0.5 shrink-0 rounded bg-slate-900 px-3 text-sm text-white" onClick={() => setLendo(true)} aria-label="Ler modelo">ler</button>
            </div>
          </label>
          <button type="button" disabled={ocupado || modelo.trim().length < 3} onClick={() => mandar({ modelo_etiqueta: modelo })} className={`${botao} mt-2 bg-amber-600 text-white`}>Avisar a engenharia</button>
        </div>
      ) : c ? <button type="button" className="mt-1 text-xs underline" onClick={() => setOutro(true)}>corrigir</button> : (
        <div className="mt-2 flex gap-2">
          <button type="button" disabled={ocupado || !eq.modelo} onClick={() => mandar({ confere: true })} className={`${botao} bg-emerald-600 text-white`}>Sim, é igual</button>
          <button type="button" disabled={ocupado} onClick={() => setOutro(true)} className={`${botao} border border-slate-400`}>Não, é outro</button>
        </div>
      )}
      {erro && <p className="mt-2 text-red-700" role="alert">{erro}</p>}
      {lendo && <LeitorCodigo titulo="Código do modelo" onLer={lido} onFechar={() => setLendo(false)} />}
    </div>
  )
}

function Registro({ token, eq, onSalvo, onFechar, onConferido }) {
  const [serie, setSerie] = useState(eq.numero_serie ?? '')
  const [logger, setLogger] = useState(eq.logger_id ?? '')
  const [senha, setSenha] = useState('')
  const [lendo, setLendo] = useState(null)   // 'serie' | 'logger'
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState(null)
  const [sugestao, setSugestao] = useState(null)

  const lido = useCallback((texto) => {
    const c = lerCodigo(texto)
    if (lendo === 'serie') { setSerie(c.serie ?? texto); if (c.modelo) setSugestao(c.modelo) } else setLogger(c.serie ?? texto)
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

  const campo = 'mt-0.5 w-full rounded border border-slate-300 px-2 py-2 font-mono text-sm'
  return (
    <div className="fixed inset-0 z-40 flex items-end bg-black/40 sm:items-center sm:justify-center" role="dialog" aria-label={`Registrar ${eq.codigo}`}>
      <div className="max-h-full w-full overflow-y-auto rounded-t-lg bg-white p-4 sm:max-w-md sm:rounded-lg">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-sm font-semibold text-slate-900">{eq.codigo} · {eq.tipo === 'microinversor' ? 'Microinversor' : 'Inversor'}</p>
            <p className="text-xs text-slate-500">{[eq.fabricante, eq.modelo].filter(Boolean).join(' ')}</p>
          </div>
          <button type="button" className="text-sm text-slate-500 underline" onClick={onFechar}>fechar</button>
        </div>

        <ConferirModelo token={token} eq={eq} sugestao={sugestao} onConferido={onConferido} />

        <label className="mt-3 block text-xs text-slate-600">Número de série do {eq.tipo === 'microinversor' ? 'micro' : 'inversor'}
          <div className="flex gap-2">
            <input className={campo} value={serie} onChange={(e) => setSerie(e.target.value)} aria-label="Número de série" autoCapitalize="characters" />
            <button type="button" className="mt-0.5 shrink-0 rounded bg-slate-900 px-3 text-sm text-white" onClick={() => setLendo('serie')}>ler</button>
          </div>
        </label>
        <label className="mt-3 block text-xs text-slate-600">Número do datalogger (Wi-Fi / DTU)
          <div className="flex gap-2">
            <input className={campo} value={logger} onChange={(e) => setLogger(e.target.value)} aria-label="Número do datalogger" autoCapitalize="characters" />
            <button type="button" className="mt-0.5 shrink-0 rounded bg-slate-900 px-3 text-sm text-white" onClick={() => setLendo('logger')}>ler</button>
          </div>
        </label>
        <label className="mt-3 block text-xs text-slate-600">Senha do datalogger (se tiver)
          <input className={campo} value={senha} onChange={(e) => setSenha(e.target.value)} aria-label="Senha do datalogger" autoComplete="off"
            placeholder={eq.senha_definida ? 'já registrada — digite só para trocar' : ''} />
        </label>
        <p className="mt-1 text-[11px] text-slate-500">A senha é guardada cifrada; só a engenharia consegue ver.</p>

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
  const [placas, setPlacas] = useState([])

  useEffect(() => {
    let vivo = true
    pedir(api(token)).then((j) => { if (vivo) { setEqs(j.equipamentos ?? []); setPlacas(j.placas ?? []) } }).catch((e) => vivo && setErro(e.message))
    return () => { vivo = false }
  }, [token])

  if (erro) return <p className="text-sm text-red-700" role="alert">{erro}</p>
  if (!eqs) return <p className="text-sm text-slate-500">Carregando…</p>
  if (!eqs.length && !placas.length) return <p className="text-sm text-slate-500">Nenhum inversor ou microinversor neste projeto.</p>

  const arranjos = [...new Set(eqs.map((e) => e.arranjo_id ?? ''))]
  const feitos = eqs.filter((e) => e.numero_serie).length
  function salvo(novo) {
    setEqs((l) => l.map((e) => (e._id === novo._id ? { ...e, ...novo, codigo: e.codigo } : e)))
    setAberto(null)
  }
  const conferido = (novo) => {
    const juntar = (l) => l.map((e) => (e._id === novo._id ? { ...e, conferencia: novo.conferencia } : e))
    setEqs(juntar); setPlacas(juntar)
    setAberto((a) => (a?._id === novo._id ? { ...a, conferencia: novo.conferencia } : a))
  }

  return (
    <div>
      {placas.length > 0 && (
        <div className="mb-4" aria-label="Conferir placas">
          <p className="text-sm text-slate-700">Olhe a etiqueta atrás de uma placa de cada modelo.</p>
          {placas.map((p) => <ConferirModelo key={p._id} token={token} eq={p} onConferido={conferido} />)}
        </div>
      )}
      <p className="text-sm text-slate-700">Toque no equipamento para registrar o número de série, o datalogger e a senha. <strong>{feitos} de {eqs.length}</strong> com número de série.</p>
      {arranjos.map((a, i) => (
        <div key={a} className="mt-3 rounded border border-slate-200 p-3">
          {arranjos.length > 1 && <p className="mb-2 text-xs font-semibold uppercase text-slate-500">Arranjo {i + 1}</p>}
          <div className="flex flex-wrap justify-center gap-3">
            {eqs.filter((e) => (e.arranjo_id ?? '') === a).map((e) => {
              const ok = !!e.numero_serie
              return (
                <button key={e._id} type="button" onClick={() => setAberto(e)} aria-label={`Registrar ${e.codigo}`}
                  className={`w-40 rounded-lg border-2 p-2 text-left ${ok ? 'border-emerald-500 bg-emerald-50' : 'border-slate-400 bg-slate-50'}`}>
                  <div className="text-sm font-bold text-slate-900">{e.codigo} {ok ? '✓' : ''}</div>
                  <div className="truncate text-[11px] text-slate-600">{[e.fabricante, e.modelo].filter(Boolean).join(' ')}</div>
                  {e.conferencia?.situacao === 'divergente' && <div className="text-[11px] font-semibold text-amber-800">modelo diferente</div>}
                  <div className="mt-1 truncate font-mono text-[11px] text-slate-700">{e.numero_serie ?? 'sem nº de série'}</div>
                  {e.logger_id && <div className="truncate font-mono text-[11px] text-slate-500">DL {e.logger_id}{e.senha_definida ? ' · senha ✓' : ''}</div>}
                </button>
              )
            })}
          </div>
          <div className="mx-auto mt-2 h-4 w-0.5 bg-slate-400" />
          <div className="mx-auto w-24 rounded border-2 border-slate-500 py-1 text-center text-xs font-bold text-slate-600">REDE</div>
        </div>
      ))}
      {aberto && <Registro token={token} eq={aberto} onSalvo={salvo} onFechar={() => setAberto(null)} onConferido={conferido} />}
    </div>
  )
}
