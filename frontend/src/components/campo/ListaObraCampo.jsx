import { useState } from 'react'

/**
 * Lista de material da obra no link do instalador — 2026-12-08.
 *
 * Ele ajusta durante a obra: quantidade real de cada item do projeto (o
 * previsto fica ao lado), acrescenta o que não estava previsto (descrição,
 * unidade, quantidade, valor) e salva quantas vezes quiser. Ao terminar,
 * FECHA: a lista congela. Só texto — leve no celular.
 */
const url = (token, sufixo = '') => `/api/publico/campo/${encodeURIComponent(token)}/lista${sufixo}`
async function pedir(u, opcoes) {
  const r = await fetch(u, { cache: 'no-store', ...opcoes })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.erro || `Erro ${r.status}`)
  return j
}
const num = (v) => (v === null || v === undefined ? '' : String(v).replace('.', ','))
const moeda = (v) => (v === null || v === undefined ? '' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }))
const hora = (d) => (d ? new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '')
const paraLinha = (i) => ({ ...i, qtd_txt: num(i.qtd_real), valor_txt: num(i.valor_unitario) })
const inp = 'rounded border border-brand-line px-2 py-1 text-sm'

export default function ListaObraCampo({ token, inicial, precosRef = [] }) {
  const [lista, setLista] = useState(inicial)
  const [linhas, setLinhas] = useState(() => (inicial?.itens ?? []).map(paraLinha))
  const [ocupado, setOcupado] = useState(false)
  const [msg, setMsg] = useState(null)
  const fechada = !!lista?.fechada

  const muda = (k, campo, v) => setLinhas((ls) => ls.map((l, i) => (i === k ? { ...l, [campo]: v } : l)))
  const acrescentar = () => setLinhas((ls) => [...ls, { origem: 'adicionado', descricao: '', unidade: 'un', qtd_txt: '', valor_txt: '', novo: true }])
  const corpo = () => linhas.map((l) => ({
    ...(l.id ? { id: l.id } : {}), descricao: l.descricao, unidade: l.unidade,
    qtd_real: l.qtd_txt, valor_unitario: l.valor_txt, ...(l.removido ? { removido: true } : {}),
  })).filter((l) => l.id || !l.removido)

  function aplicar(j) { setLista(j.lista_obra); setLinhas((j.lista_obra?.itens ?? []).map(paraLinha)) }

  async function salvar() {
    setOcupado(true); setMsg(null)
    try {
      const j = await pedir(url(token), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ itens: corpo() }) })
      aplicar(j); setMsg({ ok: true, texto: `Salvo ${hora(new Date())}.` })
      return true
    } catch (e) { setMsg({ ok: false, texto: e.message }); return false } finally { setOcupado(false) }
  }
  async function fechar() {
    if (!window.confirm('Fechar a lista? Depois de fechada ela não se edita mais (só a engenharia reabre).')) return
    if (!(await salvar())) return
    setOcupado(true)
    try { aplicar(await pedir(url(token, '/fechar'), { method: 'POST' })); setMsg({ ok: true, texto: 'Lista fechada.' }) }
    catch (e) { setMsg({ ok: false, texto: e.message }) } finally { setOcupado(false) }
  }

  if (!lista) return <p className="text-sm text-brand-muted">Sem lista de material neste envio.</p>
  const visiveis = linhas.map((l, k) => ({ l, k })).filter(({ l }) => !l.removido)

  return (
    <div aria-label="Lista de material da obra">
      {fechada
        ? <p className="mb-2 rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">Lista fechada em {hora(lista.fechada.em)}. Precisa mudar? Fale com a engenharia.</p>
        : <p className="mb-2 text-xs text-brand-muted">Ajuste a quantidade que realmente usou e acrescente o que não estava previsto. Salve durante a obra; no fim, feche a lista.</p>}
      <ul className="divide-y divide-brand-line">
        {visiveis.map(({ l, k }) => (
          <li key={l.id ?? `n${k}`} className="py-2" aria-label={`Item ${l.descricao || 'novo'}`}>
            {l.origem === 'projeto'
              ? <p className="text-sm font-medium text-brand-ink">{l.descricao}{l.kit && <span className="ml-1 rounded bg-sky-100 px-1.5 text-[11px] font-normal text-sky-800">vem no kit</span>}{l.nota && <span className="block text-xs font-normal italic text-brand-muted">{l.nota}</span>}</p>
              : <input className={`${inp} w-full`} placeholder="O que foi usado (ex.: Curva 3/4&quot;)" value={l.descricao} disabled={fechada}
                  onChange={(e) => muda(k, 'descricao', e.target.value)} aria-label="Descrição do item" />}
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-brand-muted">
              {l.origem === 'projeto' && <span>Previsto: {l.qtd_projeto !== null && l.qtd_projeto !== undefined ? `${num(l.qtd_projeto)} ${l.unidade}` : 'conforme obra'}</span>}
              {l.origem === 'projeto' && precosRef[Number(String(l.id).slice(1)) - 1] != null && <span>· ref. {moeda(precosRef[Number(String(l.id).slice(1)) - 1])}</span>}
              {l.origem !== 'projeto' && <span className="rounded bg-amber-100 px-1.5 text-amber-900">acrescentado na obra</span>}
              <label className="flex items-center gap-1">Usado
                <input className={`${inp} w-20`} inputMode="decimal" value={l.qtd_txt} disabled={fechada}
                  onChange={(e) => muda(k, 'qtd_txt', e.target.value)} aria-label={`Quantidade usada de ${l.descricao || 'item novo'}`} />
              </label>
              {l.origem === 'projeto'
                ? <span>{l.unidade}</span>
                : <input className={`${inp} w-16`} value={l.unidade} disabled={fechada} onChange={(e) => muda(k, 'unidade', e.target.value)} aria-label="Unidade" />}
              <label className="flex items-center gap-1">Valor un. R$
                <input className={`${inp} w-24`} inputMode="decimal" value={l.valor_txt} disabled={fechada}
                  onChange={(e) => muda(k, 'valor_txt', e.target.value)} aria-label={`Valor de ${l.descricao || 'item novo'}`} />
              </label>
              {l.origem !== 'projeto' && !fechada && (
                <button type="button" className="text-red-700 underline" onClick={() => muda(k, 'removido', true)}>tirar</button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {!fechada && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={acrescentar} className="rounded border border-brand-line px-3 py-1.5 text-sm">+ Acrescentar item</button>
          <button type="button" onClick={salvar} disabled={ocupado} className="rounded bg-brand-deep px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
            {ocupado ? 'Salvando…' : 'Salvar lista'}
          </button>
          <button type="button" onClick={fechar} disabled={ocupado} className="rounded bg-emerald-700 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
            Terminei: fechar lista
          </button>
        </div>
      )}
      {msg && <p className={`mt-2 text-sm ${msg.ok ? 'text-emerald-700' : 'text-red-700'}`} role={msg.ok ? 'status' : 'alert'}>{msg.texto}</p>}
    </div>
  )
}
