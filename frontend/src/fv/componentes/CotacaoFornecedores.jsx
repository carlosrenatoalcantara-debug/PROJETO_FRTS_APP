import { useCallback, useEffect, useState } from 'react'
import {
  listarFornecedores, salvarFornecedor, desativarFornecedor,
  listarCotacoesMaterial, pedirCotacoesMaterial, revogarCotacaoMaterial,
} from '../api/agregadosFvApi'

/**
 * Cotação da lista de material com fornecedores — 2026-12-08.
 *
 * Marca os fornecedores (Lampadinha, Alphatronic, Ivanlux, Comcel…) e pede
 * cotação da lista da revisão vigente do Executivo. Cada um recebe um link
 * próprio: o WhatsApp abre com a mensagem pronta (quem envia é o operador) e o
 * e-mail sai pelo sistema. As respostas caem no quadro comparativo.
 * Itens do kit FV não vão para cotação.
 */
const moeda = (v) => (v === null || v === undefined ? '—' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }))
const quando = (d) => (d ? new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—')
const qtd = (v) => (v === null || v === undefined ? '—' : String(v).replace('.', ','))
const inp = 'rounded border border-brand-line px-2 py-1 text-sm'
const VAZIO = { nome: '', contato: '', whatsapp: '', email: '' }

function NovoFornecedor({ aoSalvar }) {
  const [aberto, setAberto] = useState(false)
  const [f, setF] = useState(VAZIO)
  const [erro, setErro] = useState(null)
  const [salvando, setSalvando] = useState(false)
  async function salvar(ev) {
    ev.preventDefault(); setSalvando(true); setErro(null)
    try { const r = await salvarFornecedor(f); setF(VAZIO); setAberto(false); aoSalvar(r.fornecedor) }
    catch (e) { setErro(e.message) } finally { setSalvando(false) }
  }
  if (!aberto) return <button type="button" className="text-sm text-brand-ink underline" onClick={() => setAberto(true)}>+ Cadastrar fornecedor</button>
  return (
    <form onSubmit={salvar} className="mt-2 grid gap-2 rounded border border-brand-line p-3 sm:grid-cols-4" aria-label="Novo fornecedor">
      {[['nome', 'Nome (ex.: Lampadinha)'], ['contato', 'Contato (opcional)'], ['whatsapp', 'WhatsApp (DDD + número)'], ['email', 'E-mail']].map(([k, ph]) => (
        <input key={k} className={inp} placeholder={ph} aria-label={ph} value={f[k]} onChange={(e) => setF((x) => ({ ...x, [k]: e.target.value }))} />
      ))}
      <div className="flex gap-2 sm:col-span-4">
        <button type="submit" disabled={salvando} className="rounded bg-brand-deep px-3 py-1 text-sm text-white disabled:opacity-50">{salvando ? 'Salvando…' : 'Salvar fornecedor'}</button>
        <button type="button" className="text-sm underline" onClick={() => { setAberto(false); setErro(null) }}>cancelar</button>
      </div>
      {erro && <p role="alert" className="text-sm text-red-700 sm:col-span-4">{erro}</p>}
    </form>
  )
}

function Quadro({ quadro }) {
  if (!quadro?.fornecedores?.length) return null
  const cols = quadro.fornecedores
  return (
    <div className="mt-4 overflow-x-auto">
      <table className="min-w-full text-sm" aria-label="Quadro comparativo">
        <thead>
          <tr className="border-b border-brand-line text-left text-xs text-brand-muted">
            <th className="py-1 pr-3">Item</th><th className="py-1 pr-3 text-right">Qtd</th>
            {cols.map((c) => <th key={c.cotacao_id} className="py-1 pr-3 text-right">{c.fornecedor}{!c.respondeu && <span className="block font-normal text-amber-700">aguardando</span>}</th>)}
          </tr>
        </thead>
        <tbody>
          {quadro.linhas.map((l) => (
            <tr key={l.id} className="border-b border-brand-line">
              <td className="py-1 pr-3">{l.descricao}</td>
              <td className="py-1 pr-3 text-right whitespace-nowrap">{qtd(l.quantidade)} {l.unidade ?? ''}</td>
              {l.valores.map((v) => (
                <td key={v.cotacao_id} className={`py-1 pr-3 text-right whitespace-nowrap ${v.valor_unitario !== null && v.valor_unitario === l.menor ? 'font-semibold text-emerald-700' : ''}`}
                  title={v.observacao ?? undefined}>
                  {v.disponivel === false ? <span className="text-brand-muted">não tem</span> : moeda(v.valor_unitario)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        <tfoot className="text-sm">
          {[
            ['Subtotal (itens cotados)', (c) => moeda(c.subtotal)],
            ['Frete', (c) => (c.respondeu ? moeda(c.frete) : '—')],
            ['Total', (c) => <span className={c.melhor ? 'font-semibold text-emerald-700' : 'font-semibold'}>{moeda(c.total)}{c.melhor && ' ★'}</span>],
            ['Itens sem preço', (c) => (c.faltando === null ? '—' : c.faltando)],
            ['Prazo (dias)', (c) => c.prazo_dias ?? '—'],
            ['Validade (dias)', (c) => c.validade_dias ?? '—'],
          ].map(([rot, f]) => (
            <tr key={rot} className="border-t border-brand-line">
              <td className="py-1 pr-3 text-brand-muted" colSpan={2}>{rot}</td>
              {cols.map((c) => <td key={c.cotacao_id} className="py-1 pr-3 text-right">{f(c)}</td>)}
            </tr>
          ))}
        </tfoot>
      </table>
      <p className="mt-1 text-xs text-brand-muted">Verde = menor preço do item. ★ = menor total entre quem cotou todos os itens. Item sem preço não entra como zero.</p>
      {cols.filter((c) => c.observacao).map((c) => <p key={c.cotacao_id} className="mt-1 text-xs text-brand-muted"><strong>{c.fornecedor}:</strong> {c.observacao}</p>)}
    </div>
  )
}

export default function CotacaoFornecedores({ projetoId }) {
  const [fornecedores, setFornecedores] = useState(null)
  const [estado, setEstado] = useState(null)
  const [marcados, setMarcados] = useState([])
  const [porEmail, setPorEmail] = useState(true)
  const [enviando, setEnviando] = useState(false)
  const [pedidos, setPedidos] = useState(null)
  const [erro, setErro] = useState(null)

  const carregar = useCallback(async () => {
    try {
      const [f, c] = await Promise.all([listarFornecedores(), listarCotacoesMaterial(projetoId)])
      setFornecedores(f?.fornecedores ?? []); setEstado(c ?? null); setErro(null)
    } catch (e) { setErro(e.message) }
  }, [projetoId])
  useEffect(() => { carregar() }, [carregar])

  const alternar = (id) => setMarcados((m) => (m.includes(id) ? m.filter((x) => x !== id) : [...m, id]))

  async function pedir() {
    setEnviando(true); setErro(null)
    try {
      const r = await pedirCotacoesMaterial(projetoId, { fornecedor_ids: marcados, enviar_email: porEmail })
      setPedidos(r?.pedidos ?? []); setMarcados([]); await carregar()
    } catch (e) { setErro(e.message) } finally { setEnviando(false) }
  }
  async function cancelar(id) {
    if (!window.confirm('Cancelar este pedido de cotação? O link do fornecedor deixa de funcionar.')) return
    try { await revogarCotacaoMaterial(projetoId, id); await carregar() } catch (e) { setErro(e.message) }
  }
  async function desativar(f) {
    if (!window.confirm(`Desativar ${f.nome}? Ele some da lista (as cotações antigas continuam).`)) return
    try { await desativarFornecedor(f._id); setMarcados((m) => m.filter((x) => x !== f._id)); await carregar() } catch (e) { setErro(e.message) }
  }
  const copiar = (t) => navigator.clipboard?.writeText(t).catch(() => {})

  return (
    <section className="mt-6 rounded border border-brand-line bg-white p-4" aria-label="Cotação com fornecedores">
      <h3 className="text-sm font-semibold text-brand-ink">Cotação com fornecedores</h3>
      <p className="mt-1 text-xs text-brand-muted">
        Marque os fornecedores e peça cotação da lista de material{estado?.revisao != null ? ` da Rev ${String(estado.revisao).padStart(2, '0')}` : ''}.
        Itens que vêm no kit fotovoltaico não vão. Cada fornecedor recebe um link para preencher os preços.
      </p>
      {erro && <p role="alert" className="mt-2 text-sm text-red-700">{erro}</p>}
      {fornecedores === null && !erro && <p className="mt-2 text-sm text-brand-muted">Carregando…</p>}

      {fornecedores && (
        <div className="mt-3">
          {fornecedores.length === 0 && <p className="text-sm text-brand-muted">Nenhum fornecedor cadastrado.</p>}
          <ul className="grid gap-1 sm:grid-cols-2">
            {fornecedores.map((f) => (
              <li key={f._id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={marcados.includes(f._id)} onChange={() => alternar(f._id)} aria-label={`Marcar ${f.nome}`} />
                <span className="font-medium">{f.nome}</span>
                <span className="text-xs text-brand-muted">{[f.whatsapp && 'WhatsApp', f.email && 'e-mail'].filter(Boolean).join(' · ')}</span>
                <button type="button" className="ml-auto text-xs text-brand-muted underline" onClick={() => desativar(f)}>desativar</button>
              </li>
            ))}
          </ul>
          <div className="mt-2"><NovoFornecedor aoSalvar={(f) => { setMarcados((m) => [...m, f._id]); carregar() }} /></div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={porEmail} onChange={(e) => setPorEmail(e.target.checked)} /> enviar também por e-mail</label>
            <button type="button" onClick={pedir} disabled={enviando || marcados.length === 0}
              className="rounded bg-brand-deep px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
              {enviando ? 'Gerando…' : `Pedir cotação (${marcados.length})`}
            </button>
          </div>
        </div>
      )}

      {pedidos?.length > 0 && (
        <div className="mt-4 rounded border border-emerald-200 bg-emerald-50 p-3" aria-label="Pedidos gerados">
          <p className="text-sm font-medium text-emerald-900">Pedidos gerados. Envie pelo WhatsApp (abre com a mensagem pronta):</p>
          <ul className="mt-2 space-y-1">
            {pedidos.map((p) => (
              <li key={p.cotacao._id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium">{p.cotacao.fornecedor.nome}</span>
                {p.whatsapp && <a href={p.whatsapp} target="_blank" rel="noopener noreferrer" className="rounded bg-emerald-700 px-2 py-0.5 text-white">Enviar no WhatsApp</a>}
                <button type="button" className="underline" onClick={() => copiar(p.texto)}>copiar mensagem</button>
                {p.cotacao.email?.enviado_em && <span className="text-emerald-800">e-mail enviado</span>}
                {p.cotacao.email?.motivo && <span className="text-amber-800">e-mail não enviado: {p.cotacao.email.motivo}</span>}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-emerald-900">O link só aparece agora. Perdeu? Peça de novo e cancele o anterior.</p>
        </div>
      )}

      <Quadro quadro={estado?.quadro} />

      {estado?.cotacoes?.length > 0 && (
        <details className="mt-4">
          <summary className="cursor-pointer text-sm text-brand-ink">Pedidos ({estado.cotacoes.length})</summary>
          <ul className="mt-2 divide-y divide-brand-line text-sm">
            {estado.cotacoes.map((c) => (
              <li key={c._id} className="flex flex-wrap items-center gap-2 py-1">
                <span className="font-medium">{c.fornecedor.nome}</span>
                <span className="text-xs text-brand-muted">Rev {String(c.revisao).padStart(2, '0')} · pedido {quando(c.criado_em)}</span>
                {c.revogado_em ? <span className="text-xs text-brand-muted">cancelado</span>
                  : c.respondido_em ? <span className="text-xs text-emerald-700">respondido {quando(c.respondido_em)}</span>
                    : <span className="text-xs text-amber-700">aguardando{c.acessos ? ` (abriu ${c.acessos}×)` : ''}</span>}
                {!c.revogado_em && <button type="button" className="ml-auto text-xs text-red-700 underline" onClick={() => cancelar(c._id)}>cancelar</button>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}
