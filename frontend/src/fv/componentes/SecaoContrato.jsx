import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useProjeto } from '../providers/ProjetoProvider'
import {
  obterContrato, previaContrato, gerarContrato, rascunhoContratoPdf, pdfDoContrato,
} from '../api/agregadosFvApi'
import PacoteAssinatura from './PacoteAssinatura'
import PastaClienteOneDrive from './PastaClienteOneDrive'
import { salvarNaPastaDoCliente } from '../utils/pastaClienteOneDrive'
import { useContratoOpcional } from '../providers/ContratoProvider'

/**
 * SecaoContrato — gerar o contrato a partir de um template (2026-12-05).
 *
 * O backend monta tudo (dados do sistema + campos manuais) e diz o que falta.
 * A tela só escolhe template, preenche os campos "na geração", marca anexos.
 *   • Ver rascunho: PDF com marca d'água, aceita pendências, não grava;
 *   • Gerar contrato: só sem pendências; grava o nº seguinte (nunca edita).
 */
const MOTIVO = {
  OPCAO_NAO_ACEITA: 'O contrato sai da opção aceita pelo cliente. Registre o aceite na Proposta.',
  SEM_ORCAMENTO_APROVADO: 'Sem orçamento aprovado: o contrato parte do acordo congelado.',
}
const SITUACAO = { gerado: 'Gerado', enviado: 'Enviado', assinado: 'Assinado', substituido: 'Substituído' }

async function abrirBlob(blob, nome) {
  const url = URL.createObjectURL(blob)
  const janela = window.open(url, '_blank', 'noopener')
  if (!janela) {
    const a = document.createElement('a')
    a.href = url
    a.download = nome
    a.click()
  }
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}

export default function SecaoContrato() {
  const { projetoId } = useProjeto()
  const contratoCtx = useContratoOpcional()
  const [dados, setDados] = useState(null)
  const [erro, setErro] = useState(null)
  const [templateId, setTemplateId] = useState('')
  const [manuais, setManuais] = useState({})
  const [anexos, setAnexos] = useState([])
  const [pendencias, setPendencias] = useState(null)
  const [ocupado, setOcupado] = useState(null)
  const [aviso, setAviso] = useState(null)

  const carregar = useCallback(async () => {
    try {
      const d = await obterContrato(projetoId)
      setDados(d)
      setErro(null)
      return d
    } catch (e) { setErro(e.message) }
    return null
  }, [projetoId])

  useEffect(() => { carregar() }, [carregar])

  const template = useMemo(() => dados?.templates?.find((t) => t._id === templateId) ?? null, [dados, templateId])

  // Escolhe o primeiro template ao carregar; trocar de template reinicia campos e anexos.
  useEffect(() => {
    if (!templateId && dados?.templates?.length) setTemplateId(dados.templates[0]._id)
  }, [dados, templateId])
  useEffect(() => {
    if (!template) return
    setManuais(Object.fromEntries(template.campos_manuais.map((c) => [c.chave, template.valores_padrao?.[c.chave] ?? ''])))
    setAnexos(template.anexos.filter((a) => a.marcado_padrao).map((a) => a.id))
    // Só na TROCA de template: recarregar a lista após gerar não apaga o digitado.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [template?._id])

  const corpo = useMemo(() => (template ? { template_id: template._id, manuais, anexos } : null), [template, manuais, anexos])

  // Prévia ao vivo (com folga para a digitação).
  const seq = useRef(0)
  useEffect(() => {
    if (!corpo || !dados?.liberado) return undefined
    const n = ++seq.current
    const t = setTimeout(async () => {
      try {
        const p = await previaContrato(projetoId, corpo)
        if (n === seq.current) setPendencias(p.pendencias)
      } catch (e) { if (n === seq.current) setErro(e.message) }
    }, 400)
    return () => clearTimeout(t)
  }, [corpo, projetoId, dados?.liberado])

  async function verRascunho() {
    setOcupado('rascunho'); setAviso(null)
    try { await abrirBlob(await rascunhoContratoPdf(projetoId, corpo), 'contrato-rascunho.pdf') } catch (e) { setErro(e.message) } finally { setOcupado(null) }
  }
  async function gerar() {
    setOcupado('gerar'); setAviso(null)
    try {
      const r = await gerarContrato(projetoId, corpo)
      await carregar()
      setAviso(`Contrato nº ${r.documento.numero} gerado.`)
      setErro(null)
    } catch (e) {
      if (e.pendencias) setPendencias(e.pendencias)
      setErro(e.message)
    } finally { setOcupado(null) }
  }
  async function salvarNaPasta(d) {
    setOcupado(`pasta:${d._id}`)
    try {
      const blob = await pdfDoContrato(projetoId, d._id)
      setAviso(`Salvo em ${await salvarNaPastaDoCliente(projetoId, `Contrato ${d.numero}.pdf`, blob)}`)
      setErro(null)
    } catch (e) { if (e?.name !== 'AbortError') setErro(e.message) } finally { setOcupado(null) }
  }
  async function abrirPdf(d) {
    setOcupado(`pdf:${d._id}`)
    try { await abrirBlob(await pdfDoContrato(projetoId, d._id), `contrato-${d.numero}.pdf`) } catch (e) { setErro(e.message) } finally { setOcupado(null) }
  }

  if (!dados) {
    return (
      <section className="mt-8" aria-label="Contrato">
        <h3 className="text-base font-semibold text-brand-ink">Contrato</h3>
        <p className="mt-2 text-sm text-brand-muted">{erro ?? 'Carregando…'}</p>
      </section>
    )
  }

  return (
    <section className="mt-8" aria-label="Contrato">
      <h3 className="text-base font-semibold text-brand-ink">Contrato</h3>
      <p className="mt-1 text-xs text-brand-muted">
        Preenchido com os dados do sistema. O que faltar aparece como pendência — nada sai em branco.
      </p>

      {dados.liberado && <PastaClienteOneDrive projetoId={projetoId} />}

      {!dados.liberado && (
        <p className="mt-3 rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          {MOTIVO[dados.motivo] ?? 'Contrato indisponível para este projeto.'}
        </p>
      )}

      {dados.liberado && dados.templates.length === 0 && (
        <p className="mt-3 rounded border border-brand-line bg-brand-cream p-3 text-sm text-brand-ink">
          Nenhum template de contrato cadastrado.{' '}
          <Link className="text-blue-700 underline" to="/configuracoes?aba=templates">Criar em Configurações → Templates</Link>.
        </p>
      )}

      {dados.liberado && template && (
        <div className="mt-3 space-y-4 rounded border border-brand-line bg-white p-4">
          <label className="block text-sm">
            <span className="text-brand-muted">Template</span>
            <select className="mt-1 block w-full rounded border border-brand-muted px-2 py-1.5 text-sm"
              value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
              {dados.templates.map((t) => <option key={t._id} value={t._id}>{t.nome} (v{t.versao})</option>)}
            </select>
          </label>

          {template.campos_manuais.length > 0 && (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-brand-ink">Padrões do contrato <span className="font-normal text-brand-muted">(já preenchidos; ajuste só se este cliente for diferente)</span></legend>
              {template.campos_manuais.map((c) => (
                <label key={c.chave} className="block text-sm">
                  <span className="text-brand-muted">{c.rotulo}</span>
                  <textarea rows={2} className="mt-1 block w-full rounded border border-brand-muted px-2 py-1 text-sm"
                    value={manuais[c.chave] ?? ''} onChange={(e) => setManuais((m) => ({ ...m, [c.chave]: e.target.value }))} />
                </label>
              ))}
            </fieldset>
          )}

          {template.anexos.length > 0 && (
            <fieldset>
              <legend className="text-sm font-medium text-brand-ink">Anexos</legend>
              {template.anexos.map((a) => (
                <label key={a.id} className="mt-1 flex items-center gap-2 text-sm text-brand-ink">
                  <input type="checkbox" checked={anexos.includes(a.id)}
                    onChange={(e) => setAnexos((l) => (e.target.checked ? [...l, a.id] : l.filter((x) => x !== a.id)))} />
                  {a.titulo}
                </label>
              ))}
            </fieldset>
          )}

          {pendencias === null ? (
            <p className="text-xs text-brand-muted">Conferindo dados…</p>
          ) : pendencias.length > 0 ? (
            <div className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="status">
              <p className="font-medium">Faltam {pendencias.length} dado(s) para gerar:</p>
              <ul className="mt-1 list-disc pl-5">
                {pendencias.map((p) => <li key={p.campo}>{p.rotulo}</li>)}
              </ul>
              <p className="mt-1 text-xs">Campos do cadastro (cliente, empresa, kit) se corrigem na origem; o rascunho mostra onde cada um entra.</p>
            </div>
          ) : (
            <p className="text-sm text-emerald-700" role="status">Todos os dados preenchidos.</p>
          )}

          <div className="flex flex-wrap gap-2">
            <button type="button" className="rounded border border-brand-line px-3 py-1.5 text-sm text-brand-ink hover:bg-brand-cream disabled:opacity-50"
              disabled={!!ocupado} onClick={verRascunho}>
              {ocupado === 'rascunho' ? 'Abrindo…' : 'Ver rascunho'}
            </button>
            <button type="button" className="rounded bg-blue-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50"
              disabled={!!ocupado || pendencias === null || pendencias.length > 0} onClick={gerar}>
              {ocupado === 'gerar' ? 'Gerando…' : 'Gerar contrato'}
            </button>
          </div>
        </div>
      )}

      {aviso && <p className="mt-2 text-sm text-emerald-700">{aviso}</p>}
      {erro && <p className="mt-2 text-sm text-red-600">{erro}</p>}

      {dados.documentos.length > 0 && (
        <ul className="mt-4 divide-y divide-brand-line rounded border border-brand-line bg-white text-sm" aria-label="Contratos gerados">
          {dados.documentos.map((d) => (
            <li key={d._id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
              <span className={`font-medium ${d.situacao === 'substituido' ? 'text-brand-muted line-through' : 'text-brand-ink'}`}>Contrato nº {d.numero}</span>
              <span className="text-xs text-brand-muted">
                {d.template_nome} v{d.template_versao} · {new Date(d.gerado_em).toLocaleString('pt-BR')}
                {d.gerado_por_nome ? ` · ${d.gerado_por_nome}` : ''}
              </span>
              <span className="rounded bg-brand-subtle px-1.5 text-xs text-brand-muted">{SITUACAO[d.situacao] ?? d.situacao}</span>
              <button type="button" className="ml-auto text-sm text-blue-700 underline disabled:opacity-50"
                disabled={ocupado === `pdf:${d._id}`} onClick={() => abrirPdf(d)}>
                Abrir PDF
              </button>
              <button type="button" className="text-sm text-blue-700 underline disabled:opacity-50"
                disabled={ocupado === `pasta:${d._id}`} onClick={() => salvarNaPasta(d)}>
                Salvar na pasta do cliente
              </button>
              {d.situacao !== 'substituido' && (
                <div className="w-full">
                  <PacoteAssinatura projetoId={projetoId} doc={d} canais={dados.canais_envio} formas={dados.formas_assinatura}
                    onAtualizado={(novo) => {
                      setDados((x) => ({ ...x, documentos: x.documentos.map((y) => (y._id === novo._id ? novo : y)) }))
                      contratoCtx?.recarregar() // assinatura muda a Liberação (compra e obra)
                    }} />
                </div>
              )}
              {d.situacao === 'substituido' && d.substituido_por && (
                <span className="w-full text-xs text-brand-muted">Substituído pelo contrato nº {d.substituido_por}.</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
