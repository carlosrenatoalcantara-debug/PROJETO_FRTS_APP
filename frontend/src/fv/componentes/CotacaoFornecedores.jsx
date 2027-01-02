import { useCallback, useEffect, useState } from 'react'
import QuadroCotacao from './QuadroCotacao'
import EscolherItens, { linhasIniciais, pedidoDasLinhas } from './EscolherItens'
import ConferirOrcamento from './ConferirOrcamento'
import {
  listarFornecedores, salvarFornecedor, desativarFornecedor,
  listarCotacoesMaterial, pedirCotacoesMaterial, revogarCotacaoMaterial,
  lerOrcamentoMaterial, escolherLojaMaterial,
} from '../api/agregadosFvApi'

/**
 * Cotação da lista de material com fornecedores — 2026-12-08.
 *
 * Marca os fornecedores (Lampadinha, Alphatronic, Ivanlux, Comcel…) e pede
 * cotação da lista da revisão vigente do Executivo. Cada um recebe um link
 * próprio: o WhatsApp abre com a mensagem pronta (quem envia é o operador) e o
 * e-mail sai pelo sistema. A resposta vem pelo link ou pelo orçamento em PDF/foto
 * que a loja devolve (2027-01-02), e cai na comparação item a item.
 * Ao marcar a loja, a pessoa escolhe os itens (2027-01-02); o que costuma vir no
 * kit FV começa desmarcado.
 */
const quando = (d) => (d ? new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—')
const inp = 'rounded border border-slate-300 px-2 py-1 text-sm'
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
  if (!aberto) return <button type="button" className="text-sm text-slate-700 underline" onClick={() => setAberto(true)}>+ Cadastrar fornecedor</button>
  return (
    <form onSubmit={salvar} className="mt-2 grid gap-2 rounded border border-slate-200 p-3 sm:grid-cols-4" aria-label="Novo fornecedor">
      {[['nome', 'Nome (ex.: Lampadinha)'], ['contato', 'Contato (opcional)'], ['whatsapp', 'WhatsApp (DDD + número)'], ['email', 'E-mail']].map(([k, ph]) => (
        <input key={k} className={inp} placeholder={ph} aria-label={ph} value={f[k]} onChange={(e) => setF((x) => ({ ...x, [k]: e.target.value }))} />
      ))}
      <div className="flex gap-2 sm:col-span-4">
        <button type="submit" disabled={salvando} className="rounded bg-slate-900 px-3 py-1 text-sm text-white disabled:opacity-50">{salvando ? 'Salvando…' : 'Salvar fornecedor'}</button>
        <button type="button" className="text-sm underline" onClick={() => { setAberto(false); setErro(null) }}>cancelar</button>
      </div>
      {erro && <p role="alert" className="text-sm text-red-700 sm:col-span-4">{erro}</p>}
    </form>
  )
}

export default function CotacaoFornecedores({ projetoId }) {
  const [fornecedores, setFornecedores] = useState(null)
  const [estado, setEstado] = useState(null)
  const [marcados, setMarcados] = useState([])
  const [itens, setItens] = useState(null)   // linhas do pedido; null = sugestão do app
  const [porEmail, setPorEmail] = useState(true)
  const [enviando, setEnviando] = useState(false)
  const [pedidos, setPedidos] = useState(null)
  const [erro, setErro] = useState(null)
  const [lendo, setLendo] = useState(null)
  const [conferencia, setConferencia] = useState(null)
  const [salvo, setSalvo] = useState(null)

  const carregar = useCallback(async () => {
    try {
      const [f, c] = await Promise.all([listarFornecedores(), listarCotacoesMaterial(projetoId)])
      setFornecedores(f?.fornecedores ?? []); setEstado(c ?? null); setErro(null)
    } catch (e) { setErro(e.message) }
  }, [projetoId])
  useEffect(() => { carregar() }, [carregar])

  const alternar = (id) => setMarcados((m) => (m.includes(id) ? m.filter((x) => x !== id) : [...m, id]))

  const lista = estado?.itens ?? []
  const linhas = itens ?? linhasIniciais(lista, estado?.ultimos_itens)
  const pedido = pedidoDasLinhas(linhas)

  async function pedir() {
    setEnviando(true); setErro(null)
    try {
      const r = await pedirCotacoesMaterial(projetoId, { fornecedor_ids: marcados, enviar_email: porEmail, ...(lista.length ? { itens: pedido.itens } : {}) })
      setPedidos(r?.pedidos ?? []); setMarcados([]); setItens(null); await carregar()
    } catch (e) { setErro(e.message) } finally { setEnviando(false) }
  }
  async function cancelar(id) {
    if (!window.confirm('Cancelar este pedido de cotação? O link do fornecedor deixa de funcionar.')) return
    try { await revogarCotacaoMaterial(projetoId, id); await carregar() } catch (e) { setErro(e.message) }
  }
  async function anexar(c, arquivo) {
    if (!arquivo) return
    setLendo(c._id); setErro(null); setSalvo(null); setConferencia(null)
    try { setConferencia({ cotacaoId: c._id, ...(await lerOrcamentoMaterial(projetoId, c._id, arquivo)) }) }
    catch (e) { setErro(e.message) } finally { setLendo(null) }
  }
  async function escolher(itemId, cotacaoId) {
    setErro(null)
    try { setEstado(await escolherLojaMaterial(projetoId, itemId, cotacaoId)) } catch (e) { setErro(e.message) }
  }
  const abertas = (estado?.cotacoes ?? []).filter((c) => !c.revogado_em && c.revisao === estado?.revisao)
  async function desativar(f) {
    if (!window.confirm(`Desativar ${f.nome}? Ele some da lista (as cotações antigas continuam).`)) return
    try { await desativarFornecedor(f._id); setMarcados((m) => m.filter((x) => x !== f._id)); await carregar() } catch (e) { setErro(e.message) }
  }
  const copiar = (t) => navigator.clipboard?.writeText(t).catch(() => {})

  return (
    <section className="mt-6 rounded border border-slate-300 bg-white p-4" aria-label="Cotação com fornecedores">
      <h3 className="text-sm font-semibold text-slate-900">Cotação com fornecedores</h3>
      <p className="mt-1 text-xs text-slate-600">
        Marque os fornecedores e peça cotação da lista de material{estado?.revisao != null ? ` da Rev ${String(estado.revisao).padStart(2, '0')}` : ''}.
        Depois de marcar, escolha os itens que vai pedir. Cada fornecedor recebe um link para preencher os preços.
      </p>
      {erro && <p role="alert" className="mt-2 text-sm text-red-700">{erro}</p>}
      {fornecedores === null && !erro && <p className="mt-2 text-sm text-slate-500">Carregando…</p>}

      {fornecedores && (
        <div className="mt-3">
          {fornecedores.length === 0 && <p className="text-sm text-slate-500">Nenhum fornecedor cadastrado.</p>}
          <ul className="grid gap-1 sm:grid-cols-2">
            {fornecedores.map((f) => (
              <li key={f._id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={marcados.includes(f._id)} onChange={() => alternar(f._id)} aria-label={`Marcar ${f.nome}`} />
                <span className="font-medium">{f.nome}</span>
                <span className="text-xs text-slate-500">{[f.whatsapp && 'WhatsApp', f.email && 'e-mail'].filter(Boolean).join(' · ')}</span>
                <button type="button" className="ml-auto text-xs text-slate-500 underline" onClick={() => desativar(f)}>desativar</button>
              </li>
            ))}
          </ul>
          <div className="mt-2"><NovoFornecedor aoSalvar={(f) => { setMarcados((m) => [...m, f._id]); carregar() }} /></div>
          {marcados.length > 0 && lista.length > 0 && (
            <EscolherItens linhas={linhas} aoMudar={setItens}
              repetidas={fornecedores.filter((f) => marcados.includes(f._id) && abertas.some((c) => String(c.fornecedor.fornecedor_id) === f._id)).map((f) => f.nome)} />
          )}
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={porEmail} onChange={(e) => setPorEmail(e.target.checked)} /> enviar também por e-mail</label>
            <button type="button" onClick={pedir} disabled={enviando || marcados.length === 0 || (lista.length > 0 && !pedido.ok)}
              className="rounded bg-slate-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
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

      {abertas.length > 0 && (
        <div className="mt-4" aria-label="Orçamentos das lojas">
          <h4 className="text-sm font-medium text-slate-900">A loja devolveu o orçamento em PDF ou foto?</h4>
          <ul className="mt-1 divide-y divide-slate-100">
            {abertas.map((c) => (
              <li key={c._id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                <span className="font-medium">{c.fornecedor.nome}</span>
                <span className={`text-xs ${c.respondido_em ? 'text-emerald-700' : 'text-amber-700'}`}>{c.respondido_em ? `respondeu ${quando(c.respondido_em)}` : 'aguardando'}</span>
                <label className={`ml-auto cursor-pointer rounded border border-slate-400 px-3 py-1 ${lendo ? 'opacity-50' : ''}`}>
                  {lendo === c._id ? 'Lendo…' : 'Anexar orçamento'}
                  <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="sr-only" disabled={!!lendo}
                    aria-label={`Anexar orçamento de ${c.fornecedor.nome}`} onChange={(e) => { anexar(c, e.target.files?.[0]); e.target.value = '' }} />
                </label>
              </li>
            ))}
          </ul>
          {lendo && <p className="text-xs text-slate-600" role="status">Lendo o orçamento. Foto pode levar até um minuto.</p>}
        </div>
      )}

      {conferencia && (
        <ConferirOrcamento key={`${conferencia.cotacaoId}-${conferencia.leitura?.numero ?? ''}-${conferencia.leitura?.soma}`} projetoId={projetoId} dados={conferencia}
          aoCancelar={() => setConferencia(null)}
          aoSalvar={async (r) => { setSalvo({ ...r, fornecedor: conferencia.fornecedor }); setConferencia(null); await carregar() }} />
      )}
      {salvo && (
        <div className="mt-3 rounded border border-emerald-200 bg-emerald-50 p-3 text-sm" role="status">
          <p>Orçamento de {salvo.fornecedor} salvo.{salvo.catalogo ? ` Preço atualizado no catálogo: ${salvo.catalogo.atualizados.length} item(ns).` : ''}</p>
          {salvo.faltaram?.length > 0 && <p className="mt-1 font-medium text-red-700">⚠️ {salvo.fornecedor} não cotou {salvo.faltaram.length} item(ns): {salvo.faltaram.join('; ')}.</p>}
          {salvo.catalogo?.fora?.length > 0 && <details className="mt-1 text-xs text-slate-700"><summary className="cursor-pointer">{salvo.catalogo.fora.length} item(ns) sem mudança no catálogo</summary>{salvo.catalogo.fora.map((x) => <p key={x}>{x}</p>)}</details>}
        </div>
      )}

      <QuadroCotacao quadro={estado?.quadro} aoEscolher={escolher} />

      {estado?.cotacoes?.length > 0 && (
        <details className="mt-4">
          <summary className="cursor-pointer text-sm text-slate-700">Pedidos ({estado.cotacoes.length})</summary>
          <ul className="mt-2 divide-y divide-slate-100 text-sm">
            {estado.cotacoes.map((c) => (
              <li key={c._id} className="flex flex-wrap items-center gap-2 py-1">
                <span className="font-medium">{c.fornecedor.nome}</span>
                <span className="text-xs text-slate-500">Rev {String(c.revisao).padStart(2, '0')} · pedido {quando(c.criado_em)}</span>
                {c.revogado_em ? <span className="text-xs text-slate-500">cancelado</span>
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
