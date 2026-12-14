import { useCallback, useEffect, useState } from 'react'
import { criarEnvioCampo, listarAtivosCampo, listarEnviosCampo, listarInstaladoresCampo, revelarSenhaCampo, revogarEnvioCampo } from '../api/agregadosFvApi'

/**
 * Enviar para campo — 2026-12-07.
 *
 * Manda a última revisão emitida do Projeto Executivo ao instalador, por um
 * link sem login (vale 30 dias, pode ser revogado). O link aparece uma vez,
 * logo após o envio: o servidor só guarda o hash.
 */
const rev = (n) => `Rev ${String(n).padStart(2, '0')}`
const data = (d) => (d ? new Date(d).toLocaleDateString('pt-BR') : '—')
const SITUACAO = { ativo: 'Ativo', vencido: 'Vencido', revogado: 'Revogado' }

/** wa.me exige DDI: número brasileiro sem 55 ganha 55. */
export function linkWhatsApp(telefone, texto) {
  let d = String(telefone ?? '').replace(/\D/g, '')
  if (!d) return null
  if (d.length <= 11) d = `55${d}`
  return `https://wa.me/${d}?text=${encodeURIComponent(texto)}`
}

/**
 * O que o instalador registrou no link: série e datalogger. A senha só aparece
 * ao pedir (exige Engenharia) e some em 30 s; cada exibição fica no histórico.
 */
export function RegistradoEmCampo({ projetoId }) {
  const [ativos, setAtivos] = useState(null)
  const [senhas, setSenhas] = useState({})
  const [erro, setErro] = useState(null)
  useEffect(() => {
    let vivo = true
    Promise.resolve().then(() => listarAtivosCampo(projetoId)).then((r) => vivo && setAtivos(r?.ativos ?? [])).catch(() => vivo && setAtivos([]))
    return () => { vivo = false }
  }, [projetoId])
  async function mostrar(id) {
    setErro(null)
    try {
      const r = await revelarSenhaCampo(projetoId, id)
      setSenhas((s) => ({ ...s, [id]: r.senha }))
      setTimeout(() => setSenhas((s) => { const n = { ...s }; delete n[id]; return n }), 30000)
    } catch (x) { setErro(x.message) }
  }
  if (!ativos?.some((a) => a.numero_serie || a.logger_id || a.senha_definida)) return null
  return (
    <div className="mt-4" aria-label="Registrado em campo">
      <h4 className="text-xs font-semibold uppercase tracking-wide text-brand-muted">Registrado em campo</h4>
      <table className="mt-1 w-full text-sm">
        <thead><tr className="text-left text-[11px] uppercase tracking-wide text-brand-muted">
          <th className="pr-3">Equip.</th><th className="pr-3">Modelo</th><th className="pr-3">Nº de série</th><th className="pr-3">Datalogger</th><th className="pr-3">Senha</th><th>Por</th>
        </tr></thead>
        <tbody>
          {ativos.map((a) => (
            <tr key={a._id} className="border-t border-brand-line">
              <td className="pr-3 font-medium">{a.codigo}</td>
              <td className="pr-3 text-xs">{[a.fabricante, a.modelo].filter(Boolean).join(' ')}</td>
              <td className="pr-3 font-mono text-xs">{a.numero_serie ?? '—'}</td>
              <td className="pr-3 font-mono text-xs">{a.logger_id ?? '—'}</td>
              <td className="pr-3 font-mono text-xs">
                {!a.senha_definida ? '—' : senhas[a._id] != null ? senhas[a._id]
                  : <button type="button" className="text-sky-700 underline" onClick={() => mostrar(a._id)}>mostrar senha</button>}
              </td>
              <td className="text-xs text-brand-muted">{a.comissionado_por ? `${a.comissionado_por.replace(/^campo:/, '')} · ${data(a.registrado_em)}` : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {erro && <p className="mt-1 text-sm text-red-700" role="alert">{erro}</p>}
      <p className="mt-1 text-[11px] text-brand-muted">A senha some em 30 s. Quem a vê fica registrado.</p>
    </div>
  )
}

export default function EnvioCampo({ projetoId, temExecutivo }) {
  const [instaladores, setInstaladores] = useState(null)
  const [envios, setEnvios] = useState([])
  const [instId, setInstId] = useState('')
  const [preco, setPreco] = useState(false)
  const [email, setEmail] = useState(true)
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState(null)
  const [ultimo, setUltimo] = useState(null)
  const [copiado, setCopiado] = useState(false)

  const carregar = useCallback(async () => {
    try {
      const [i, e] = await Promise.all([listarInstaladoresCampo(projetoId), listarEnviosCampo(projetoId)])
      setInstaladores(i?.instaladores ?? []); setEnvios(e?.envios ?? []); setErro(null)
    } catch (x) { setErro(x.message) }
  }, [projetoId])
  useEffect(() => { carregar() }, [carregar])

  async function enviar() {
    setEnviando(true); setErro(null); setUltimo(null)
    try {
      const r = await criarEnvioCampo(projetoId, { instalador_id: instId, mostrar_preco: preco, enviar_email: email })
      setUltimo(r); await carregar()
    } catch (x) { setErro(x.message) } finally { setEnviando(false) }
  }
  async function revogar(id) {
    try { await revogarEnvioCampo(projetoId, id); await carregar() } catch (x) { setErro(x.message) }
  }
  async function copiar() {
    try { await navigator.clipboard.writeText(ultimo.link); setCopiado(true); setTimeout(() => setCopiado(false), 2000) } catch { /* sem permissão */ }
  }

  const inst = ultimo?.envio?.instalador
  const wa = ultimo ? linkWhatsApp(inst?.telefone, ultimo.texto) : null

  return (
    <section className="mt-8 rounded border border-brand-line bg-white p-4" aria-label="Enviar para campo">
      <h3 className="text-sm font-semibold text-brand-ink">Enviar para campo</h3>
      <p className="mt-0.5 text-xs text-brand-muted">
        O instalador recebe um link (sem login, válido por 30 dias) com o unifilar e o memorial da última revisão emitida,
        o memorial descritivo, o parecer de acesso e a lista de material.
      </p>
      {!temExecutivo && <p className="mt-2 text-sm text-amber-800">Emita o Projeto Executivo antes de enviar.</p>}
      {instaladores?.length === 0 && (
        <p className="mt-2 text-sm text-amber-800">Nenhum instalador cadastrado. Cadastre em Configurações → Equipe, com o cargo “Instalador”.</p>
      )}

      {temExecutivo && instaladores?.length > 0 && (
        <div className="mt-3 flex flex-wrap items-end gap-3 text-sm">
          <label className="flex flex-col text-xs text-brand-muted">Instalador
            <select value={instId} onChange={(e) => setInstId(e.target.value)} aria-label="Instalador"
              className="mt-0.5 rounded border border-brand-line px-2 py-1 text-sm">
              <option value="">Escolha…</option>
              {instaladores.map((i) => <option key={i._id} value={i._id}>{i.nome}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={preco} onChange={(e) => setPreco(e.target.checked)} /> mostrar preço na lista</label>
          <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={email} onChange={(e) => setEmail(e.target.checked)} /> enviar por e-mail</label>
          <button type="button" onClick={enviar} disabled={!instId || enviando}
            className="rounded bg-brand-deep px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
            {enviando ? 'Enviando…' : 'Enviar para campo'}
          </button>
        </div>
      )}
      {erro && <p className="mt-2 text-sm text-red-700" role="alert">{erro}</p>}

      {ultimo && (
        <div className="mt-3 rounded border border-emerald-200 bg-emerald-50 p-3 text-sm" aria-label="Link gerado">
          <p className="font-medium text-emerald-900">{rev(ultimo.envio.revisao)} enviada para {inst?.nome}.</p>
          <p className="text-xs text-emerald-900">
            {ultimo.envio.email?.enviado_em ? `E-mail enviado para ${inst?.email}.`
              : ultimo.envio.email?.motivo ? `E-mail não enviado: ${ultimo.envio.email.motivo}` : 'Sem e-mail: mande o link abaixo.'}
          </p>
          <p className="mt-1 break-all font-mono text-xs text-brand-ink">{ultimo.link}</p>
          <div className="mt-2 flex flex-wrap gap-3 text-xs">
            <button type="button" className="underline" onClick={copiar}>{copiado ? 'copiado ✓' : 'copiar link'}</button>
            {wa ? <a className="underline" href={wa} target="_blank" rel="noreferrer">enviar pelo WhatsApp</a>
              : <span className="text-brand-muted">instalador sem telefone no cadastro</span>}
          </div>
          <p className="mt-1 text-[11px] text-brand-muted">O link só aparece agora. Perdeu? Envie de novo e revogue o anterior.</p>
        </div>
      )}

      {envios.length > 0 && (
        <table className="mt-4 w-full text-sm">
          <thead><tr className="text-left text-[11px] uppercase tracking-wide text-brand-muted">
            <th className="pr-3">Instalador</th><th className="pr-3">Revisão</th><th className="pr-3">Enviado</th>
            <th className="pr-3">Vale até</th><th className="pr-3">Aberto</th><th className="pr-3">Situação</th><th />
          </tr></thead>
          <tbody>
            {envios.map((e) => (
              <tr key={e._id} className="border-t border-brand-line">
                <td className="pr-3">{e.instalador?.nome}</td>
                <td className="pr-3">{rev(e.revisao)}{e.mostrar_preco ? ' · com preço' : ''}</td>
                <td className="pr-3">{data(e.criado_em)}</td>
                <td className="pr-3">{data(e.expira_em)}</td>
                <td className="pr-3">{e.acessos ? `${e.acessos}× · ${data(e.ultimo_acesso_em)}` : 'não'}</td>
                <td className="pr-3">{SITUACAO[e.situacao] ?? e.situacao}</td>
                <td className="text-right">{e.situacao === 'ativo' && (
                  <button type="button" className="text-xs text-red-700 underline" onClick={() => revogar(e._id)}>revogar</button>)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <RegistradoEmCampo projetoId={projetoId} />
    </section>
  )
}
