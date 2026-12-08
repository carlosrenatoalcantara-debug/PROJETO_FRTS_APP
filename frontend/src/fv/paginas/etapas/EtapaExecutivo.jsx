import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { emitirProjetoExecutivo, listarDocumentosTecnicos, obterDocumentoTecnico } from '../../api/agregadosFvApi'
import MemorialCalculo from '../../componentes/MemorialCalculo'
import EnvioCampo from '../../componentes/EnvioCampo'

/**
 * Projeto Executivo — 2026-12-07.
 *
 * Emitir = congelar o unifilar e o memorial de cálculo como estão agora
 * (Rev 00, 01…). O servidor recusa com item não conforme no memorial. Aqui
 * também ficam as versões congeladas no envio da homologação.
 */
const MARCO = {
  executivo_emitido: 'Projeto Executivo',
  homologacao_enviada: 'Enviado à concessionária',
  as_built: 'As-Built',
}
const SITUACAO = { completo: 'Completo', com_lacunas: 'Com lacunas de cadastro', nao_conforme: 'Não conforme', impedido: 'Impedido' }
const rev = (n) => `Rev ${String(n).padStart(2, '0')}`
const quando = (d) => (d ? new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—')

function Documento({ projetoId, doc, onFechar }) {
  const [cheio, setCheio] = useState(null)
  const [erro, setErro] = useState(null)
  useEffect(() => {
    let vivo = true
    obterDocumentoTecnico(projetoId, doc._id)
      .then((r) => vivo && setCheio(r?.documento ?? null))
      .catch((e) => vivo && setErro(e.message))
    return () => { vivo = false }
  }, [projetoId, doc._id])

  return (
    <div className="mt-3 rounded border border-slate-300 bg-white p-4" aria-label={`Documento ${rev(doc.revisao)}`}>
      <div className="flex items-center justify-between print:hidden">
        <h4 className="text-sm font-semibold">{MARCO[doc.marco]} — {rev(doc.revisao)} · {quando(doc.criado_em)}</h4>
        <button type="button" className="text-xs underline" onClick={onFechar}>fechar</button>
      </div>
      {erro && <p className="text-sm text-red-700" role="alert">{erro}</p>}
      {!cheio && !erro && <p className="text-sm text-slate-500">Carregando…</p>}
      {cheio && (
        <>
          {cheio.unifilar_svg
            ? <div className="mt-3 overflow-auto rounded border border-slate-200 bg-white" aria-label="Unifilar congelado"
                dangerouslySetInnerHTML={{ __html: cheio.unifilar_svg }} />
            : <p className="mt-3 text-sm text-amber-800">O unifilar não pôde ser desenhado neste marco.</p>}
          <MemorialCalculo projetoId={projetoId} congelado={cheio.memorial} />
          <p className="mt-2 break-all font-mono text-[10px] text-slate-400">hash {cheio.hash}</p>
        </>
      )}
    </div>
  )
}

export default function EtapaExecutivo() {
  const { id } = useParams()
  const [docs, setDocs] = useState(null)
  const [erro, setErro] = useState(null)
  const [emitindo, setEmitindo] = useState(false)
  const [aberto, setAberto] = useState(null)

  const carregar = useCallback(async () => {
    try { setDocs((await listarDocumentosTecnicos(id))?.documentos ?? []); setErro(null) } catch (e) { setErro(e.message) }
  }, [id])
  useEffect(() => { carregar() }, [carregar])

  const emitidos = (docs ?? []).filter((d) => d.marco === 'executivo_emitido')
  const proxima = emitidos.length ? Math.max(...emitidos.map((d) => d.revisao)) + 1 : 0

  async function emitir() {
    setEmitindo(true); setErro(null)
    try {
      const r = await emitirProjetoExecutivo(id)
      await carregar()
      if (r?.documento?._id) setAberto(r.documento._id)
    } catch (e) { setErro(e.message) } finally { setEmitindo(false) }
  }

  return (
    <section className="mx-auto max-w-6xl p-6">
      <h2 className="text-lg font-semibold text-slate-900">Projeto Executivo</h2>
      <p className="mt-1 text-sm text-slate-600">
        Emitir congela o diagrama unifilar e o memorial de cálculo como estão agora. Mudou o projeto depois? Emita uma nova revisão.
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" onClick={emitir} disabled={emitindo || docs === null}
          className="rounded bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
          {emitindo ? 'Emitindo…' : `Emitir Projeto Executivo (${rev(proxima)})`}
        </button>
        <span className="text-xs text-slate-500">Recusa se o memorial tiver item não conforme.</span>
      </div>
      {erro && <p className="mt-2 text-sm text-red-700" role="alert">{erro}</p>}

      <h3 className="mt-6 text-sm font-semibold text-slate-900">Versões congeladas</h3>
      {docs === null && !erro && <p className="text-sm text-slate-500">Carregando…</p>}
      {docs?.length === 0 && <p className="text-sm text-slate-500">Nenhuma ainda. A homologação congela ao ser marcada como enviada; o Executivo, ao ser emitido.</p>}
      {docs?.length > 0 && (
        <table className="mt-1 w-full text-sm">
          <thead><tr className="text-left text-[11px] uppercase tracking-wide text-slate-500">
            <th className="pr-4">Marco</th><th className="pr-4">Revisão</th><th className="pr-4">Quando</th><th className="pr-4">Memorial</th><th />
          </tr></thead>
          <tbody>
            {docs.map((d) => (
              <tr key={d._id} className="border-t border-slate-200">
                <td className="pr-4">{MARCO[d.marco] ?? d.marco}</td>
                <td className="pr-4 font-medium">{rev(d.revisao)}</td>
                <td className="pr-4">{quando(d.criado_em)}{d.criado_por ? ` · ${d.criado_por}` : ''}</td>
                <td className="pr-4">{SITUACAO[d.situacao] ?? d.situacao ?? '—'}</td>
                <td className="text-right">
                  <button type="button" className="text-xs underline" onClick={() => setAberto(aberto === d._id ? null : d._id)}>
                    {aberto === d._id ? 'fechar' : 'ver'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {aberto && docs?.some((d) => d._id === aberto) && (
        <Documento projetoId={id} doc={docs.find((d) => d._id === aberto)} onFechar={() => setAberto(null)} />
      )}
      {docs !== null && <EnvioCampo projetoId={id} temExecutivo={emitidos.length > 0} />}
    </section>
  )
}
