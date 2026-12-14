import { useEffect, useState } from 'react'
import {
  registrarEnvioContrato, registrarAssinaturaContrato, desfazerPassoContrato, salvarItensPacote,
} from '../api/agregadosFvApi'

/**
 * PacoteAssinatura — envio e assinatura do contrato nº N (2026-12-06).
 *
 * Três passos: gerado → enviado → assinado. Junto do contrato, os documentos da
 * concessionária que o cliente também assina (procuração, formulário), cada um
 * com a sua marca. As regras são do servidor (dominio/formalizacao): a tela só
 * coleta o canal/forma/data e mostra o que ele devolve.
 */
const PASSOS = [['gerado', 'Gerado'], ['enviado', 'Enviado ao cliente'], ['assinado', 'Assinado']]
const ORDEM = { gerado: 0, enviado: 1, assinado: 2 }
const hoje = () => new Date().toISOString().slice(0, 10)
const dataBr = (v) => (v ? new Date(v).toLocaleDateString('pt-BR') : '—')
const rotulo = (lista, chave) => lista?.find((x) => x.chave === chave)?.rotulo ?? chave

export default function PacoteAssinatura({ projetoId, doc, canais = [], formas = [], onAtualizado, podeEditar = true }) {
  const [form, setForm] = useState(null)          // 'envio' | 'assinatura' | 'desfazer' | null
  const [dados, setDados] = useState({})
  const [itens, setItens] = useState(doc.itens_pacote ?? [])
  const [novoItem, setNovoItem] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState(null)
  useEffect(() => { setItens(doc.itens_pacote ?? []) }, [doc])

  const passo = ORDEM[doc.situacao] ?? 0
  async function executar(fn) {
    setOcupado(true); setErro(null)
    try { const r = await fn(); onAtualizado?.(r.documento); setForm(null); setDados({}) } catch (e) { setErro(e.message) } finally { setOcupado(false) }
  }
  const abrir = (f, inicial = {}) => { setForm(f); setDados(inicial); setErro(null) }
  const salvarLista = (lista) => executar(() => salvarItensPacote(projetoId, doc._id, lista))

  return (
    <div className="mt-2 rounded border border-brand-line bg-brand-cream p-3" aria-label={`Pacote do contrato nº ${doc.numero}`}>
      <ol className="flex flex-wrap items-center gap-2 text-xs">
        {PASSOS.map(([chave, nome], i) => (
          <li key={chave} className={`rounded-full px-2 py-0.5 ${i <= passo ? 'bg-emerald-100 text-emerald-800' : 'bg-brand-subtle text-brand-muted'}`}>
            {i <= passo ? '✓ ' : ''}{nome}
          </li>
        ))}
        {doc.pacote_completo && <li className="rounded-full bg-emerald-600 px-2 py-0.5 font-medium text-white">Pacote completo</li>}
      </ol>

      <dl className="mt-2 grid gap-x-4 gap-y-1 text-xs text-brand-muted sm:grid-cols-2">
        {doc.envio && (
          <div><dt className="inline font-medium text-brand-ink">Envio: </dt>
            <dd className="inline">{rotulo(canais, doc.envio.canal)} · {dataBr(doc.envio.em)}{doc.envio.destinatario ? ` · ${doc.envio.destinatario}` : ''}</dd></div>
        )}
        {doc.assinatura && (
          <div><dt className="inline font-medium text-brand-ink">Assinatura: </dt>
            <dd className="inline">{rotulo(formas, doc.assinatura.forma)} · {dataBr(doc.assinatura.em)}
              {doc.assinatura.referencia ? <span className="block break-all text-brand-muted">Arquivo: {doc.assinatura.referencia}</span> : null}</dd></div>
        )}
      </dl>

      {podeEditar && (
        <div className="mt-2 flex flex-wrap gap-2">
          {doc.situacao === 'gerado' && (
            <button type="button" className="rounded bg-blue-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-800"
              onClick={() => abrir('envio', { canal: canais[0]?.chave ?? '', em: hoje() })}>Registrar envio</button>
          )}
          {doc.situacao !== 'assinado' && (
            <button type="button" className={`rounded px-2.5 py-1 text-xs font-medium ${doc.situacao === 'enviado' ? 'bg-emerald-700 text-white hover:bg-emerald-800' : 'border border-brand-line text-brand-ink hover:bg-white'}`}
              onClick={() => abrir('assinatura', { forma: formas[0]?.chave ?? '', em: hoje() })}>
              {doc.situacao === 'gerado' ? 'Assinado em mãos' : 'Registrar assinatura'}
            </button>
          )}
          {doc.situacao !== 'gerado' && (
            <button type="button" className="rounded px-2.5 py-1 text-xs text-brand-muted hover:bg-white" onClick={() => abrir('desfazer', { motivo: '' })}>
              Desfazer último passo
            </button>
          )}
        </div>
      )}

      {form === 'envio' && (
        <form className="mt-2 grid gap-2 rounded border border-brand-line bg-white p-2 text-xs sm:grid-cols-4"
          onSubmit={(e) => { e.preventDefault(); executar(() => registrarEnvioContrato(projetoId, doc._id, dados)) }}>
          <label className="flex flex-col">Canal
            <select aria-label="Canal de envio" className="rounded border border-brand-muted px-1 py-0.5" value={dados.canal} onChange={(e) => setDados({ ...dados, canal: e.target.value })}>
              {canais.map((c) => <option key={c.chave} value={c.chave}>{c.rotulo}</option>)}
            </select></label>
          <label className="flex flex-col">Para (telefone/e-mail)
            <input aria-label="Destinatário" className="rounded border border-brand-muted px-1 py-0.5" value={dados.destinatario ?? ''} onChange={(e) => setDados({ ...dados, destinatario: e.target.value })} /></label>
          <label className="flex flex-col">Data
            <input aria-label="Data do envio" type="date" max={hoje()} className="rounded border border-brand-muted px-1 py-0.5" value={dados.em} onChange={(e) => setDados({ ...dados, em: e.target.value })} /></label>
          <div className="flex items-end gap-2">
            <button type="submit" disabled={ocupado} className="rounded bg-blue-700 px-2.5 py-1 font-medium text-white disabled:opacity-50">Salvar envio</button>
            <button type="button" className="text-brand-muted" onClick={() => setForm(null)}>Cancelar</button>
          </div>
        </form>
      )}

      {form === 'assinatura' && (
        <form className="mt-2 grid gap-2 rounded border border-brand-line bg-white p-2 text-xs sm:grid-cols-4"
          onSubmit={(e) => { e.preventDefault(); executar(() => registrarAssinaturaContrato(projetoId, doc._id, dados)) }}>
          <label className="flex flex-col">Forma
            <select aria-label="Forma de assinatura" className="rounded border border-brand-muted px-1 py-0.5" value={dados.forma} onChange={(e) => setDados({ ...dados, forma: e.target.value })}>
              {formas.map((c) => <option key={c.chave} value={c.chave}>{c.rotulo}</option>)}
            </select></label>
          <label className="flex flex-col sm:col-span-2">Onde está o assinado (pasta/arquivo no OneDrive)
            <input aria-label="Arquivo assinado" className="rounded border border-brand-muted px-1 py-0.5" value={dados.referencia ?? ''} onChange={(e) => setDados({ ...dados, referencia: e.target.value })} /></label>
          <label className="flex flex-col">Data
            <input aria-label="Data da assinatura" type="date" max={hoje()} className="rounded border border-brand-muted px-1 py-0.5" value={dados.em} onChange={(e) => setDados({ ...dados, em: e.target.value })} /></label>
          <div className="flex items-end gap-2 sm:col-span-4">
            <button type="submit" disabled={ocupado} className="rounded bg-emerald-700 px-2.5 py-1 font-medium text-white disabled:opacity-50">Salvar assinatura</button>
            <button type="button" className="text-brand-muted" onClick={() => setForm(null)}>Cancelar</button>
          </div>
        </form>
      )}

      {form === 'desfazer' && (
        <form className="mt-2 flex flex-wrap items-end gap-2 rounded border border-amber-200 bg-amber-50 p-2 text-xs"
          onSubmit={(e) => { e.preventDefault(); executar(() => desfazerPassoContrato(projetoId, doc._id, dados.motivo)) }}>
          <label className="flex flex-1 flex-col">Por que desfazer? (fica no histórico)
            <input aria-label="Motivo" className="rounded border border-brand-muted px-1 py-0.5" value={dados.motivo} onChange={(e) => setDados({ ...dados, motivo: e.target.value })} /></label>
          <button type="submit" disabled={ocupado || !dados.motivo?.trim()} className="rounded bg-amber-600 px-2.5 py-1 font-medium text-white disabled:opacity-50">Desfazer</button>
          <button type="button" className="text-brand-muted" onClick={() => setForm(null)}>Cancelar</button>
        </form>
      )}

      <fieldset className="mt-3">
        <legend className="text-xs font-medium text-brand-ink">Documentos da concessionária no pacote</legend>
        <ul className="mt-1 space-y-1">
          {itens.map((i) => (
            <li key={i.id} className="flex items-center gap-2 text-xs text-brand-ink">
              <label className="flex items-center gap-2">
                <input type="checkbox" aria-label={`Assinado: ${i.nome}`} checked={i.assinado} disabled={!podeEditar || ocupado}
                  onChange={(e) => salvarLista(itens.map((x) => (x.id === i.id ? { ...x, assinado: e.target.checked } : x)))} />
                {i.nome}
              </label>
              {i.assinado && <span className="text-brand-muted">assinado em {dataBr(i.assinado_em)}</span>}
              {podeEditar && (
                <button type="button" className="ml-auto text-brand-muted hover:text-red-600" aria-label={`Tirar do pacote: ${i.nome}`}
                  disabled={ocupado} onClick={() => salvarLista(itens.filter((x) => x.id !== i.id))}>×</button>
              )}
            </li>
          ))}
        </ul>
        {podeEditar && (
          <form className="mt-1 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (novoItem.trim()) { salvarLista([...itens, { nome: novoItem.trim(), assinado: false }]); setNovoItem('') } }}>
            <input aria-label="Novo documento do pacote" placeholder="Outro documento (ex.: termo de vistoria)"
              className="flex-1 rounded border border-brand-muted px-1.5 py-0.5 text-xs" value={novoItem} onChange={(e) => setNovoItem(e.target.value)} />
            <button type="submit" disabled={ocupado || !novoItem.trim()} className="rounded border border-brand-line px-2 py-0.5 text-xs disabled:opacity-50">Adicionar</button>
          </form>
        )}
      </fieldset>

      {erro && <p className="mt-2 text-xs text-red-600">{erro}</p>}

      {doc.eventos?.length > 0 && (
        <details className="mt-2 text-xs text-brand-muted">
          <summary className="cursor-pointer">Histórico ({doc.eventos.length})</summary>
          <ul className="mt-1 space-y-0.5">
            {doc.eventos.map((e, k) => (
              <li key={k}>{new Date(e.em).toLocaleString('pt-BR')} · {e.nome ?? '—'} · {e.acao}{e.detalhe ? ` — ${e.detalhe}` : ''}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
