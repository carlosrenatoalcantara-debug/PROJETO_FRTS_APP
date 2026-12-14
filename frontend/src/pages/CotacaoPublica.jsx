import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'

/**
 * Pedido de cotação para o fornecedor — 2026-12-08. Rota pública
 * /cotacao/:token (sem login). Ele preenche o preço unitário de cada item (ou
 * marca "não tenho"), prazo, frete e validade, e pode corrigir até o link vencer.
 * Só texto — leve no celular.
 */
const url = (t) => `/api/publico/cotacao/${encodeURIComponent(t)}`
const num = (v) => (v === null || v === undefined ? '' : String(v).replace('.', ','))
const qtd = (v) => (v === null || v === undefined ? 'conforme obra' : String(v).replace('.', ','))
const inp = 'rounded border border-brand-line px-2 py-1 text-sm'
const paraNumero = (t) => {
  const s = String(t ?? '').trim()
  if (!s) return null
  const n = Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s)
  return Number.isFinite(n) ? n : NaN
}
const moeda = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

function estadoInicial(c) {
  const porId = new Map((c?.resposta?.precos ?? []).map((p) => [p.id, p]))
  return {
    precos: Object.fromEntries((c?.itens ?? []).map((i) => {
      const p = porId.get(i.id)
      return [i.id, { valor: num(p?.valor_unitario), naoTem: p?.disponivel === false, obs: p?.observacao ?? '' }]
    })),
    prazo_dias: num(c?.resposta?.prazo_dias), frete: num(c?.resposta?.frete),
    validade_dias: num(c?.resposta?.validade_dias), observacao: c?.resposta?.observacao ?? '',
  }
}

export default function CotacaoPublica() {
  const { token } = useParams()
  const [c, setC] = useState(null)
  const [f, setF] = useState(null)
  const [erro, setErro] = useState(null)
  const [msg, setMsg] = useState(null)
  const [salvando, setSalvando] = useState(false)

  useEffect(() => {
    let vivo = true
    fetch(url(token), { cache: 'no-store' })
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.erro || `Erro ${r.status}`); return j })
      .then((j) => { if (vivo) { setC(j.cotacao); setF(estadoInicial(j.cotacao)) } })
      .catch((e) => vivo && setErro(e.message))
    return () => { vivo = false }
  }, [token])

  const preco = (id, k, v) => setF((x) => ({ ...x, precos: { ...x.precos, [id]: { ...x.precos[id], [k]: v } } }))
  const total = c && f ? c.itens.reduce((s, i) => {
    const p = f.precos[i.id]; const v = paraNumero(p?.valor)
    return !p?.naoTem && Number.isFinite(v) && i.quantidade !== null ? s + v * i.quantidade : s
  }, 0) : 0

  async function enviar(ev) {
    ev.preventDefault(); setSalvando(true); setMsg(null)
    try {
      const corpo = {
        precos: c.itens.map((i) => ({ id: i.id, valor_unitario: f.precos[i.id].valor, disponivel: !f.precos[i.id].naoTem, observacao: f.precos[i.id].obs })),
        prazo_dias: f.prazo_dias, frete: f.frete, validade_dias: f.validade_dias, observacao: f.observacao,
      }
      const r = await fetch(url(token), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.erro || `Erro ${r.status}`)
      setC(j.cotacao); setMsg({ ok: true, texto: 'Cotação enviada. Obrigado! Você pode corrigir e enviar de novo até o link vencer.' })
    } catch (e) { setMsg({ ok: false, texto: e.message }) } finally { setSalvando(false) }
  }

  if (erro) return <main className="mx-auto max-w-2xl p-6"><p role="alert" className="text-red-700">{erro}</p></main>
  if (!c || !f) return <main className="mx-auto max-w-2xl p-6"><p className="text-brand-muted">Carregando…</p></main>

  return (
    <main className="mx-auto max-w-2xl p-4">
      <h1 className="text-lg font-semibold text-brand-ink">Pedido de cotação — {c.empresa}</h1>
      <p className="mt-1 text-sm text-brand-muted">
        {c.fornecedor ? `Para ${c.fornecedor}. ` : ''}{c.cidade_obra ? `Entrega em ${c.cidade_obra}. ` : ''}
        Válido até {new Date(c.expira_em).toLocaleDateString('pt-BR')}. Informe o preço UNITÁRIO de cada item.
      </p>
      {c.resposta?.respondido_em && <p className="mt-2 rounded bg-emerald-50 px-3 py-2 text-sm text-emerald-900">Você já respondeu em {new Date(c.resposta.respondido_em).toLocaleString('pt-BR')}. Pode corrigir abaixo.</p>}
      <form onSubmit={enviar}>
        <ul className="mt-3 divide-y divide-brand-line">
          {c.itens.map((i) => (
            <li key={i.id} className="py-2" aria-label={`Item ${i.descricao}`}>
              <p className="text-sm font-medium text-brand-ink">{i.descricao}</p>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-brand-muted">
                <span>Qtd: {qtd(i.quantidade)} {i.unidade ?? ''}</span>
                <label className="flex items-center gap-1">R$ un.
                  <input className={`${inp} w-24`} inputMode="decimal" value={f.precos[i.id].valor} disabled={f.precos[i.id].naoTem}
                    onChange={(e) => preco(i.id, 'valor', e.target.value)} aria-label={`Preço de ${i.descricao}`} />
                </label>
                <label className="flex items-center gap-1">
                  <input type="checkbox" checked={f.precos[i.id].naoTem} onChange={(e) => preco(i.id, 'naoTem', e.target.checked)} aria-label={`Não tenho ${i.descricao}`} /> não tenho
                </label>
                <input className={`${inp} min-w-0 flex-1`} placeholder="marca / observação" value={f.precos[i.id].obs}
                  onChange={(e) => preco(i.id, 'obs', e.target.value)} aria-label={`Observação de ${i.descricao}`} />
              </div>
            </li>
          ))}
        </ul>
        <div className="mt-3 grid grid-cols-3 gap-2 text-sm">
          <label>Prazo (dias)<input className={`${inp} mt-1 w-full`} inputMode="numeric" value={f.prazo_dias} onChange={(e) => setF((x) => ({ ...x, prazo_dias: e.target.value }))} /></label>
          <label>Frete R$<input className={`${inp} mt-1 w-full`} inputMode="decimal" value={f.frete} onChange={(e) => setF((x) => ({ ...x, frete: e.target.value }))} /></label>
          <label>Validade (dias)<input className={`${inp} mt-1 w-full`} inputMode="numeric" value={f.validade_dias} onChange={(e) => setF((x) => ({ ...x, validade_dias: e.target.value }))} /></label>
        </div>
        <textarea className={`${inp} mt-2 w-full`} rows={2} placeholder="Observações (condição de pagamento, marcas…)" value={f.observacao}
          onChange={(e) => setF((x) => ({ ...x, observacao: e.target.value }))} aria-label="Observações" />
        <p className="mt-2 text-sm text-brand-ink">Total dos itens preenchidos: <strong>{moeda(total)}</strong>{paraNumero(f.frete) ? ` + frete ${moeda(paraNumero(f.frete))}` : ''}</p>
        <button type="submit" disabled={salvando} className="mt-3 rounded bg-brand-deep px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
          {salvando ? 'Enviando…' : 'Enviar cotação'}
        </button>
        {msg && <p className={`mt-2 text-sm ${msg.ok ? 'text-emerald-700' : 'text-red-700'}`} role={msg.ok ? 'status' : 'alert'}>{msg.texto}</p>}
      </form>
    </main>
  )
}
