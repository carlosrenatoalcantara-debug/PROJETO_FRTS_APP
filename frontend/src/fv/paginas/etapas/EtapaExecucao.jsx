import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { comissionarAtivoObra, emitirAsBuilt, obterDocumentoTecnico, obterEntrega, pdfDoAsBuilt, reabrirListaObra, salvarExecucaoObra } from '../../api/agregadosFvApi'
import { salvarArquivosNaPastaDoProjeto } from '../../utils/pastaClienteOneDrive'

/**
 * Entrega — 2026-12-08. Uma página, três seções (o que se faz na obra, em ordem):
 *   1. Obra: início, conclusão, observações;
 *   2. Equipamentos: o que o campo registrou (série, datalogger) e o
 *      comissionamento de cada inversor/micro (medição → "operacional");
 *   3. As-Built: congela o que foi instalado. Só com o Executivo emitido e
 *      todos os conversores com série e comissionados.
 * A rota /asbuilt abre esta página na seção 3.
 */
const rev = (n) => `Rev ${String(n).padStart(2, '0')}`
const dia = (d) => (d ? new Date(d).toLocaleDateString('pt-BR') : '—')
const paraInput = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '')
const STATUS = { planejado: 'Planejado', instalado: 'Instalado', operacional: 'Comissionado', manutencao: 'Em manutenção' }
const MEDIDAS = [['voc', 'Voc (V)'], ['isc', 'Isc (A)'], ['vac', 'Vac (V)'], ['iac', 'Iac (A)'], ['potencia', 'P (W)']]

function Secao({ id, titulo, children }) {
  return (
    <section id={id} className="mt-6 rounded border border-brand-line bg-white p-4" aria-label={titulo}>
      <h3 className="text-sm font-semibold text-brand-ink">{titulo}</h3>
      {children}
    </section>
  )
}

function Obra({ projetoId, execucao, onSalvo }) {
  const [fim, setFim] = useState(paraInput(execucao?.conclusao_em))
  const [obs, setObs] = useState(execucao?.observacoes ?? '')
  const [salvando, setSalvando] = useState(false)
  const [msg, setMsg] = useState(null)
  async function salvar() {
    setSalvando(true); setMsg(null)
    try {
      await salvarExecucaoObra(projetoId, { conclusao_em: fim || '', observacoes: obs })
      setMsg({ ok: true, texto: 'Salvo.' }); onSalvo()
    } catch (e) { setMsg({ ok: false, texto: e.message }) } finally { setSalvando(false) }
  }
  const campo = 'mt-0.5 rounded border border-brand-muted px-2 py-1 text-sm'
  return (
    <div className="mt-3 flex flex-wrap items-end gap-3 text-sm">
      <div className="flex flex-col text-xs text-brand-muted">Início da obra
        <span className="mt-0.5 py-1 text-sm text-brand-ink" aria-label="Início da obra">
          {execucao?.inicio_em ? new Date(execucao.inicio_em).toLocaleDateString('pt-BR') : 'quando o Executivo for enviado ao instalador'}
        </span>
        <span className="text-[11px] text-brand-muted">= 1º envio do Executivo ao instalador</span>
      </div>
      <label className="flex flex-col text-xs text-brand-muted">Conclusão
        <input type="date" className={campo} value={fim} onChange={(e) => setFim(e.target.value)} aria-label="Conclusão da obra" />
      </label>
      <label className="flex min-w-[16rem] flex-1 flex-col text-xs text-brand-muted">Observações
        <input className={campo} value={obs} onChange={(e) => setObs(e.target.value)} aria-label="Observações da obra" />
      </label>
      <button type="button" onClick={salvar} disabled={salvando} className="rounded bg-brand-deep px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
        {salvando ? 'Salvando…' : 'Salvar'}
      </button>
      {msg && <p className={`w-full text-sm ${msg.ok ? 'text-emerald-700' : 'text-red-700'}`} role={msg.ok ? 'status' : 'alert'}>{msg.texto}</p>}
    </div>
  )
}

function Comissionar({ projetoId, ativo, onFeito, onFechar }) {
  const [v, setV] = useState({})
  const [obs, setObs] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState(null)
  async function salvar() {
    setSalvando(true); setErro(null)
    try { await comissionarAtivoObra(projetoId, ativo._id, { ...v, observacao: obs }); onFeito() } catch (e) { setErro(e.message) } finally { setSalvando(false) }
  }
  return (
    <tr className="bg-brand-cream"><td colSpan={6} className="p-3">
      <div className="flex flex-wrap items-end gap-2 text-xs" aria-label={`Comissionar ${ativo.codigo}`}>
        {MEDIDAS.map(([k, r]) => (
          <label key={k} className="flex flex-col text-brand-muted">{r}
            <input inputMode="decimal" className="mt-0.5 w-20 rounded border border-brand-muted px-2 py-1 text-sm" aria-label={r}
              value={v[k] ?? ''} onChange={(e) => setV((x) => ({ ...x, [k]: e.target.value }))} />
          </label>
        ))}
        <label className="flex min-w-[12rem] flex-1 flex-col text-brand-muted">Observação
          <input className="mt-0.5 rounded border border-brand-muted px-2 py-1 text-sm" value={obs} onChange={(e) => setObs(e.target.value)} aria-label="Observação da medição" />
        </label>
        <button type="button" onClick={salvar} disabled={salvando} className="rounded bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
          {salvando ? 'Gravando…' : 'Gravar comissionamento'}
        </button>
        <button type="button" onClick={onFechar} className="text-sm text-brand-muted underline">cancelar</button>
      </div>
      {erro && <p className="mt-1 text-sm text-red-700" role="alert">{erro}</p>}
    </td></tr>
  )
}

const resumoMedicao = (m) => (m ? MEDIDAS.filter(([k]) => m[k] != null).map(([k, r]) => `${r.split(' ')[0]} ${m[k]}`).join(' · ') : '')

function Equipamentos({ projetoId, estado, onMudou }) {
  const [aberto, setAberto] = useState(null)
  const { conversores, modulos, resumo } = estado
  if (!conversores.length) return <p className="mt-2 text-sm text-brand-muted">Nenhum inversor ou micro neste projeto.</p>
  return (
    <>
      <p className="mt-1 text-xs text-brand-muted">
        {resumo.com_serie} de {resumo.conversores} com número de série · {resumo.comissionados} de {resumo.conversores} comissionados.
        O número de série e o datalogger vêm do link do instalador (Projeto Executivo → Enviar para campo).
      </p>
      <table className="mt-2 w-full text-sm">
        <thead><tr className="text-left text-[11px] uppercase tracking-wide text-brand-muted">
          <th className="pr-3">Equip.</th><th className="pr-3">Modelo</th><th className="pr-3">Nº de série</th><th className="pr-3">Datalogger</th><th className="pr-3">Situação</th><th>Comissionamento</th>
        </tr></thead>
        <tbody>
          {conversores.map((a) => (
            <FragmentoLinha key={a._id} a={a} aberto={aberto === a._id} onAbrir={() => setAberto(a._id)} onFechar={() => setAberto(null)}
              projetoId={projetoId} onFeito={() => { setAberto(null); onMudou() }} />
          ))}
        </tbody>
      </table>
      {modulos.length > 0 && (
        <p className="mt-2 text-xs text-brand-muted">Módulos: {modulos.map((m) => `${m.quantidade}× ${[m.fabricante, m.modelo].filter(Boolean).join(' ')}`).join(' · ')}</p>
      )}
    </>
  )
}

function FragmentoLinha({ a, aberto, onAbrir, onFechar, projetoId, onFeito }) {
  return (
    <>
      <tr className="border-t border-brand-line align-top">
        <td className="py-1.5 pr-3 font-medium">{a.codigo}</td>
        <td className="py-1.5 pr-3 text-xs">{[a.fabricante, a.modelo].filter(Boolean).join(' ')}</td>
        <td className="py-1.5 pr-3 font-mono text-xs">{a.numero_serie ?? <span className="text-amber-700">falta</span>}</td>
        <td className="py-1.5 pr-3 font-mono text-xs">{a.logger_id ?? '—'}{a.senha_definida ? ' · senha ✓' : ''}</td>
        <td className="py-1.5 pr-3 text-xs">{STATUS[a.status] ?? a.status}</td>
        <td className="py-1.5 text-xs">
          {a.status === 'operacional' && <span className="text-emerald-700">{dia(a.data_comissionamento)} · {resumoMedicao(a.medicao)} </span>}
          {a.numero_serie
            ? !aberto && <button type="button" className="text-sky-700 underline" onClick={onAbrir}>{a.status === 'operacional' ? 'medir de novo' : 'comissionar'}</button>
            : <span className="text-brand-muted">registre a série antes</span>}
        </td>
      </tr>
      {aberto && <Comissionar projetoId={projetoId} ativo={a} onFeito={onFeito} onFechar={onFechar} />}
    </>
  )
}

function AsBuiltDoc({ projetoId, doc, onFechar }) {
  const [cheio, setCheio] = useState(null)
  const [erro, setErro] = useState(null)
  useEffect(() => {
    let vivo = true
    obterDocumentoTecnico(projetoId, doc._id).then((r) => vivo && setCheio(r?.documento ?? null)).catch((e) => vivo && setErro(e.message))
    return () => { vivo = false }
  }, [projetoId, doc._id])
  const conv = cheio?.ativos?.conversores ?? []
  return (
    <div className="mt-3 rounded border border-brand-line p-3" aria-label={`As-Built ${rev(doc.revisao)}`}>
      <div className="flex justify-between"><h4 className="text-sm font-semibold">As-Built {rev(doc.revisao)} · {dia(doc.emitido_em)}</h4>
        <button type="button" className="text-xs underline" onClick={onFechar}>fechar</button></div>
      {erro && <p className="text-sm text-red-700" role="alert">{erro}</p>}
      {!cheio && !erro && <p className="text-sm text-brand-muted">Carregando…</p>}
      {cheio && (
        <>
          <p className="text-xs text-brand-muted">A partir do Projeto Executivo {rev(cheio.executivo_revisao ?? 0)}
            {cheio.ativos?.execucao?.inicio_em ? ` · obra ${dia(cheio.ativos.execucao.inicio_em)} a ${dia(cheio.ativos.execucao.conclusao_em)}` : ''}</p>
          <table className="mt-2 w-full text-sm">
            <thead><tr className="text-left text-[11px] uppercase tracking-wide text-brand-muted"><th className="pr-3">Equip.</th><th className="pr-3">Modelo</th><th className="pr-3">Nº de série</th><th className="pr-3">Datalogger</th><th>Medição</th></tr></thead>
            <tbody>{conv.map((a) => (
              <tr key={a.codigo} className="border-t border-brand-line">
                <td className="pr-3 font-medium">{a.codigo}</td><td className="pr-3 text-xs">{[a.fabricante, a.modelo].filter(Boolean).join(' ')}</td>
                <td className="pr-3 font-mono text-xs">{a.numero_serie}</td><td className="pr-3 font-mono text-xs">{a.logger_id ?? '—'}</td>
                <td className="text-xs">{resumoMedicao(a.medicao)}</td>
              </tr>))}</tbody>
          </table>
          {cheio.unifilar_svg && <div className="mt-3 overflow-auto rounded border border-brand-line" aria-label="Unifilar do As-Built" dangerouslySetInnerHTML={{ __html: cheio.unifilar_svg }} />}
          <p className="mt-2 break-all font-mono text-[10px] text-brand-muted">hash {cheio.hash}</p>
        </>
      )}
    </div>
  )
}

const qtd = (v, u) => (v === null || v === undefined ? '—' : `${String(v).replace('.', ',')} ${u ?? ''}`)
const brl = (v) => (v === null || v === undefined ? '' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }))

/** Lista de material da obra: previsto × usado, preenchida pelo instalador no link. */
function ListaObra({ projetoId, lista, onMudou }) {
  const [erro, setErro] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  if (!lista) return <p className="mt-2 text-sm text-brand-muted">O instalador ainda não mexeu na lista (ela fica no link do Executivo).</p>
  async function reabrir() {
    const motivo = window.prompt('Por que reabrir a lista para o instalador?')
    if (!motivo?.trim()) return
    setOcupado(true); setErro(null)
    try { await reabrirListaObra(projetoId, motivo.trim()); await onMudou() } catch (e) { setErro(e.message) } finally { setOcupado(false) }
  }
  const r = lista.resumo ?? {}
  return (
    <>
      <p className="mt-1 text-sm text-brand-ink">
        {lista.fechada
          ? <>Fechada em {dia(lista.fechada.em)} por {String(lista.fechada.por ?? '').replace(/^campo:/, '')}.</>
          : <>Aberta: o instalador ainda está ajustando{lista.atualizado_em ? ` (última mudança ${dia(lista.atualizado_em)})` : ''}.</>}
        {' '}{r.alterados ?? 0} item(ns) com quantidade diferente · {r.adicionados ?? 0} acrescentado(s){r.total_valor ? ` · ${brl(r.total_valor)} informados` : ''}
      </p>
      <table className="mt-2 w-full text-sm" aria-label="Previsto e usado">
        <thead><tr className="text-left text-[11px] uppercase tracking-wide text-brand-muted">
          <th className="pr-3">Item</th><th className="pr-3 text-right">Previsto</th><th className="pr-3 text-right">Usado</th><th className="text-right">Valor un.</th>
        </tr></thead>
        <tbody>{(lista.itens ?? []).map((i) => {
          const difere = i.origem === 'adicionado' || (i.qtd_real ?? null) !== (i.qtd_projeto ?? null)
          return (
            <tr key={i.id} className={`border-t border-brand-line ${difere ? 'bg-amber-50' : ''}`}>
              <td className="py-1 pr-3">{i.descricao}{i.origem === 'adicionado' && <span className="ml-1 text-xs text-amber-800">(acrescentado)</span>}{i.kit && <span className="ml-1 text-xs text-sky-800">(kit)</span>}</td>
              <td className="whitespace-nowrap py-1 pr-3 text-right">{i.origem === 'adicionado' ? '—' : qtd(i.qtd_projeto, i.unidade)}</td>
              <td className="whitespace-nowrap py-1 pr-3 text-right font-medium">{qtd(i.qtd_real, i.unidade)}</td>
              <td className="whitespace-nowrap py-1 text-right">{brl(i.valor_unitario)}</td>
            </tr>)
        })}</tbody>
      </table>
      {lista.fechada && (
        <button type="button" onClick={reabrir} disabled={ocupado} className="mt-2 text-xs underline">Reabrir para o instalador</button>
      )}
      {erro && <p className="mt-2 text-sm text-red-700" role="alert">{erro}</p>}
    </>
  )
}

/** As-Built na pasta do projeto: PDF (equipamentos comissionados) e fotos opcionais. Fotos NÃO vão ao sistema. */
function AsBuiltNaPasta({ projetoId, revisao }) {
  const [fotos, setFotos] = useState([])
  const [msg, setMsg] = useState(null)
  const [erro, setErro] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  async function gravar(arquivos, rotulo) {
    setOcupado(true); setErro(null); setMsg(null)
    try {
      const g = await salvarArquivosNaPastaDoProjeto(projetoId, arquivos)
      setMsg(`${rotulo}: ${g.length} arquivo(s) em ${g[0].split('/').slice(0, -1).join('/')}`)
      return true
    } catch (e) { if (e?.name !== 'AbortError') setErro(e.message); return false } finally { setOcupado(false) }
  }
  async function salvarPdf() {
    setOcupado(true)
    let blob
    try { blob = await pdfDoAsBuilt(projetoId) } catch (e) { setErro(e.message); setOcupado(false); return }
    await gravar([{ nome: `As-Built ${rev(revisao)}.pdf`, blob }], 'As-Built')
  }
  async function gravarFotos() {
    const ok = await gravar(fotos.map((f) => ({ nome: `As-Built foto - ${f.name}`, blob: f })), 'Fotos')
    if (ok) setFotos([])
  }
  return (
    <div className="mt-3 rounded border border-slate-200 bg-slate-50 p-3 text-sm" aria-label="As-Built na pasta do projeto">
      <p className="text-xs text-slate-500">Guarda no OneDrive, na pasta do projeto. As fotos não ficam gravadas no sistema.</p>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button type="button" disabled={ocupado} onClick={salvarPdf} className="rounded bg-slate-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
          Salvar As-Built ({rev(revisao)}) na pasta do projeto
        </button>
        <label className="text-sm text-slate-700">
          Fotos da instalação{' '}
          <input type="file" multiple accept="image/*" aria-label="Fotos da instalação" onChange={(e) => setFotos([...e.target.files])} />
        </label>
        {fotos.length > 0 && (
          <button type="button" disabled={ocupado} onClick={gravarFotos} className="rounded border border-slate-400 px-3 py-1.5 text-sm font-medium disabled:opacity-50">
            Gravar {fotos.length} foto(s) na pasta do projeto
          </button>
        )}
      </div>
      {msg && <p className="mt-2 text-xs text-emerald-700" role="status">{msg}</p>}
      {erro && <p className="mt-2 text-xs text-red-700" role="alert">{erro}</p>}
    </div>
  )
}

function AsBuilt({ projetoId, estado, onMudou }) {
  const [emitindo, setEmitindo] = useState(false)
  const [erro, setErro] = useState(null)
  const [aberto, setAberto] = useState(null)
  const proxima = estado.asbuilts.length ? Math.max(...estado.asbuilts.map((d) => d.revisao)) + 1 : 0
  const falta = estado.pendencias_asbuilt
  async function emitir() {
    setEmitindo(true); setErro(null)
    try { const r = await emitirAsBuilt(projetoId); await onMudou(); if (r?.documento?._id) setAberto(String(r.documento._id)) } catch (e) { setErro(e.message) } finally { setEmitindo(false) }
  }
  return (
    <>
      <p className="mt-1 text-xs text-brand-muted">Congela o que foi instalado: números de série, dataloggers, medições, lista de material da obra, unifilar e memorial. Mudou algo na obra depois? Emita nova revisão.</p>
      {falta.length > 0 && (
        <ul className="mt-2 list-disc pl-5 text-sm text-amber-800" aria-label="Falta para o As-Built">{falta.map((f) => <li key={f}>{f}</li>)}</ul>
      )}
      <button type="button" onClick={emitir} disabled={emitindo || falta.length > 0}
        className="mt-3 rounded bg-brand-deep px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
        {emitindo ? 'Emitindo…' : `Emitir As-Built (${rev(proxima)})`}
      </button>
      {erro && <p className="mt-2 text-sm text-red-700" role="alert">{erro}</p>}
      {estado.asbuilts.length > 0 && <AsBuiltNaPasta projetoId={projetoId} revisao={Math.max(...estado.asbuilts.map((d) => d.revisao))} />}
      {estado.asbuilts.length > 0 && (
        <table className="mt-3 w-full text-sm">
          <thead><tr className="text-left text-[11px] uppercase tracking-wide text-brand-muted"><th className="pr-3">Revisão</th><th className="pr-3">Emitido</th><th className="pr-3">Do Executivo</th><th /></tr></thead>
          <tbody>{estado.asbuilts.map((d) => (
            <tr key={d._id} className="border-t border-brand-line">
              <td className="pr-3 font-medium">{rev(d.revisao)}</td><td className="pr-3">{dia(d.emitido_em)}{d.por ? ` · ${d.por}` : ''}</td>
              <td className="pr-3">{d.executivo_revisao != null ? rev(d.executivo_revisao) : '—'}</td>
              <td className="text-right"><button type="button" className="text-xs underline" onClick={() => setAberto(aberto === String(d._id) ? null : String(d._id))}>{aberto === String(d._id) ? 'fechar' : 'ver'}</button></td>
            </tr>))}</tbody>
        </table>
      )}
      {aberto && estado.asbuilts.some((d) => String(d._id) === aberto) && (
        <AsBuiltDoc projetoId={projetoId} doc={estado.asbuilts.find((d) => String(d._id) === aberto)} onFechar={() => setAberto(null)} />
      )}
    </>
  )
}

export default function EtapaExecucao({ foco = null }) {
  const { id } = useParams()
  const [estado, setEstado] = useState(null)
  const [erro, setErro] = useState(null)
  const rolou = useRef(false)

  const carregar = useCallback(async () => {
    try { setEstado(await obterEntrega(id)); setErro(null) } catch (e) { setErro(e.message) }
  }, [id])
  useEffect(() => { carregar() }, [carregar])
  useEffect(() => {
    if (!foco || !estado || rolou.current) return
    rolou.current = true
    document.getElementById(foco)?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
  }, [foco, estado])

  return (
    <section className="mx-auto max-w-6xl p-6">
      <h2 className="text-lg font-semibold text-brand-ink">Entrega</h2>
      {erro && <p className="mt-2 text-sm text-red-700" role="alert">{erro}</p>}
      {!estado && !erro && <p className="mt-2 text-sm text-brand-muted">Carregando…</p>}
      {estado && (
        <>
          <p className="mt-1 text-sm text-brand-muted">
            {estado.executivo
              ? <>Obra pelo Projeto Executivo <strong>{rev(estado.executivo.revisao)}</strong> ({dia(estado.executivo.emitido_em)}) · {estado.envios ? `${estado.envios} envio(s) para campo` : 'ainda não enviado para campo'} · <Link className="text-sky-700 underline" to="../executivo">abrir o Executivo</Link></>
              : <>O Projeto Executivo ainda não foi emitido. <Link className="text-sky-700 underline" to="../executivo">Emitir</Link></>}
          </p>
          {estado.liberacao_obra && !estado.liberacao_obra.liberado && (
            <p className="mt-3 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900" role="status" aria-label="Obra travada">
              <strong>Obra travada.</strong> {estado.liberacao_obra.mensagem ?? 'Compra e obra exigem o contrato assinado.'}{' '}
              <Link className="text-sky-700 underline" to="../baseline">Abrir o Acordo aprovado</Link>
            </p>
          )}
          <Secao id="obra" titulo="Obra">
            <Obra projetoId={id} execucao={estado.execucao} onSalvo={carregar} />
          </Secao>
          <Secao id="comissionamento" titulo="Equipamentos e comissionamento">
            <Equipamentos projetoId={id} estado={estado} onMudou={carregar} />
          </Secao>
          <Secao id="lista-obra" titulo="Lista de material da obra">
            <ListaObra projetoId={id} lista={estado.lista_obra} onMudou={carregar} />
          </Secao>
          <Secao id="asbuilt" titulo="As-Built">
            <AsBuilt projetoId={id} estado={estado} onMudou={carregar} />
          </Secao>
        </>
      )}
    </section>
  )
}
