import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { listarOpcoes, obterEnvioDaProposta, obterTrilhas, marcarPassoDaTrilha } from '../api/agregadosFvApi'
import { EVENTO_ACEITE, EVENTO_ENVIO } from '../eventosAceite'
import { linhaPrincipal, dataDoFato, hojeLocal } from '../situacaoProposta'
import { usePermissao } from '../../hooks/usePermissao'

/**
 * SituacaoProjeto — topo do projeto (2026-12-01).
 *
 *   Cadastro → Orçamento → Enviada → Aceita            (linha única)
 *   depois do aceite, três trilhas paralelas da opção aceita:
 *     Financeiro · Homologação · Engenharia e operação
 *
 * Horizontal (bolinhas ligadas) do `md` para cima; vertical no celular.
 * Cada passo de trilha é marcado com data e autor por quem EDITA o bloco
 * dela — o servidor cobra a mesma regra.
 */

function Bolinha({ feito, atual }) {
  return (
    <span aria-hidden className={`relative z-10 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 ${
      feito ? 'border-emerald-600 bg-emerald-600'
        : atual ? 'border-sky-600 bg-white' : 'border-brand-line bg-white'}`}>
      {feito && <svg viewBox="0 0 12 12" className="h-2.5 w-2.5 text-white"><path d="M2.5 6.2 5 8.5l4.5-5" fill="none" stroke="currentColor" strokeWidth="2" /></svg>}
    </span>
  )
}

/** Uma linha de passos. `aoClicar(passo)` torna cada passo um botão. */
function Linha({ passos, aoClicar = null, testid, aberto = null }) {
  const iAtual = passos.findIndex((p) => !p.feito)
  return (
    <ol className="flex flex-col gap-2 md:flex-row md:gap-0" data-testid={testid}>
      {passos.map((p, i) => {
        const ultimo = i === passos.length - 1
        const conteudo = (
          <>
            <span className="flex items-center md:w-full">
              <Bolinha feito={p.feito} atual={i === iAtual} />
              {!ultimo && <span aria-hidden className={`hidden h-0.5 flex-1 md:block ${p.feito ? 'bg-emerald-500' : 'bg-brand-subtle'}`} />}
            </span>
            <span className="min-w-0 md:mt-1 md:pr-2">
              <span className={`block text-xs font-medium leading-tight ${p.feito ? 'text-brand-ink' : 'text-brand-muted'}`}>{p.rotulo}</span>
              {p.detalhe && <span className="block text-[11px] leading-tight text-brand-muted">{p.detalhe}</span>}
            </span>
          </>
        )
        return (
          <li key={p.chave} className="min-w-0 md:flex-1" data-feito={p.feito ? 'sim' : 'nao'}>
            {aoClicar ? (
              <button type="button" onClick={() => aoClicar(p)} title={p.ajuda ?? undefined}
                aria-expanded={aberto === p.chave}
                className={`flex w-full items-start gap-2 rounded text-left hover:bg-brand-cream md:flex-col md:gap-0
                  ${aberto === p.chave ? 'bg-sky-50' : ''}`}>
                {conteudo}
              </button>
            ) : (
              <div className="flex items-start gap-2 md:flex-col md:gap-0" title={p.ajuda ?? undefined}>{conteudo}</div>
            )}
          </li>
        )
      })}
    </ol>
  )
}

/** Editor inline de um passo: data (hoje por padrão) + marcar, ou desmarcar. */
function EditorDoPasso({ trilha, passo, ocupado, aoSalvar, aoFechar }) {
  const [data, setData] = useState(hojeLocal())
  const [obs, setObs] = useState('')
  return (
    <div className="mt-2 flex flex-wrap items-end gap-2 rounded border border-sky-200 bg-sky-50 p-2 text-xs"
      data-testid={`editor-${trilha}-${passo.chave}`}>
      <span className="w-full font-medium text-brand-ink">{passo.rotulo}{passo.ajuda ? ` — ${passo.ajuda}` : ''}</span>
      {passo.feito ? (
        <>
          <span className="text-brand-muted">
            Feito em {dataDoFato(passo.feito_em)}{passo.por_nome ? ` por ${passo.por_nome}` : ''}
            {passo.observacao ? ` · ${passo.observacao}` : ''}
          </span>
          <button type="button" disabled={ocupado} onClick={() => aoSalvar({ feito: false })}
            className="rounded border border-red-300 bg-white px-2 py-1 text-red-700 hover:bg-red-50 disabled:text-brand-muted">
            Desmarcar
          </button>
        </>
      ) : (
        <>
          <label className="flex flex-col gap-0.5 text-brand-muted">Data
            <input type="date" value={data} max={hojeLocal()} onChange={(e) => setData(e.target.value)}
              className="rounded border border-brand-line bg-white px-1.5 py-0.5 text-xs text-brand-ink" />
          </label>
          <label className="flex min-w-[10rem] flex-1 flex-col gap-0.5 text-brand-muted">Observação (opcional)
            <input type="text" value={obs} maxLength={500} onChange={(e) => setObs(e.target.value)}
              className="rounded border border-brand-line bg-white px-1.5 py-0.5 text-xs text-brand-ink" />
          </label>
          <button type="button" disabled={ocupado || !data} onClick={() => aoSalvar({ feito: true, data, observacao: obs.trim() || null })}
            className="rounded bg-emerald-700 px-2 py-1 font-medium text-white hover:bg-emerald-800 disabled:bg-brand-muted">
            {ocupado ? 'Salvando…' : 'Marcar como feito'}
          </button>
        </>
      )}
      <button type="button" onClick={aoFechar} className="rounded px-2 py-1 text-brand-muted hover:bg-white">Fechar</button>
    </div>
  )
}

export default function SituacaoProjeto({ projeto, projetoId }) {
  const { pode } = usePermissao()
  const [grupo, setGrupo] = useState(null)
  const [envio, setEnvio] = useState(null)
  const [trilhas, setTrilhas] = useState(null)
  const [aberto, setAberto] = useState(null)          // { trilha, passo }
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState(null)

  const aceita = grupo?.aceita ?? null
  const aceitaId = aceita?._id ?? null

  const carregar = useCallback(() => {
    let vivo = true
    // Falha transitória (502 em rajada, servidor reiniciando): tenta de novo
    // em 2, 4 e 8 s antes de desistir — antes a faixa sumia em silêncio.
    const tentar = (n) => Promise.all([listarOpcoes(projetoId), obterEnvioDaProposta(projetoId).catch(() => null)])
      .then(([g, e]) => { if (vivo) { setGrupo(g); setEnvio(e) } })
      .catch(() => { if (vivo && n < 3) setTimeout(() => vivo && tentar(n + 1), 2000 * 2 ** n) })
    tentar(0)
    return () => { vivo = false }
  }, [projetoId])

  useEffect(() => {
    const parar = carregar()
    window.addEventListener(EVENTO_ACEITE, carregar)
    window.addEventListener(EVENTO_ENVIO, carregar)
    return () => {
      parar()
      window.removeEventListener(EVENTO_ACEITE, carregar)
      window.removeEventListener(EVENTO_ENVIO, carregar)
    }
  }, [carregar])

  useEffect(() => {
    if (!aceitaId) { setTrilhas(null); return undefined }
    let vivo = true
    obterTrilhas(aceitaId).then((t) => { if (vivo) setTrilhas(t) }).catch(() => { if (vivo) setTrilhas(null) })
    return () => { vivo = false }
  }, [aceitaId])

  if (!grupo) return null
  const linha = linhaPrincipal({ projeto, opcoes: grupo.opcoes ?? [], envio, aceita })

  const salvar = async (trilha, passo, dados) => {
    setOcupado(true); setErro(null)
    try {
      setTrilhas(await marcarPassoDaTrilha(aceitaId, trilha, passo, dados))
      setAberto(null)
    } catch (e) {
      setErro(e.message)
    } finally {
      setOcupado(false)
    }
  }

  const foraDaAceita = aceitaId && String(aceitaId) !== String(projetoId)

  return (
    <section className="mx-4 mt-3 rounded border border-brand-line bg-white p-3" data-testid="situacao-projeto"
      aria-label="Situação do projeto">
      <Linha passos={linha} testid="situacao-linha-principal" />

      {trilhas?.liberado && (
        <div className="mt-3 space-y-3 border-t border-brand-line pt-3" data-testid="situacao-trilhas">
          {foraDaAceita && (
            <p className="text-[11px] text-brand-muted">Trilhas da {aceita.opcao_rotulo ?? 'opção aceita'}.</p>
          )}
          {trilhas.trilhas.map((t) => {
            const edita = pode(t.bloco, 'editar')
            const feitos = t.passos.filter((p) => p.feito).length
            const passos = t.passos.map((p) => ({
              ...p,
              detalhe: p.feito ? `${dataDoFato(p.feito_em)}${p.por_nome ? ` · ${p.por_nome}` : ''}` : null,
            }))
            const passoAberto = aberto?.trilha === t.chave ? t.passos.find((p) => p.chave === aberto.passo) : null
            return (
              <div key={t.chave} className="md:grid md:grid-cols-[9rem_1fr] md:gap-3" data-testid={`trilha-${t.chave}`}>
                <div className="mb-1 md:mb-0 md:pt-0.5">
                  <p className="text-xs font-semibold text-brand-ink">{t.rotulo}</p>
                  <p className="text-[11px] text-brand-muted">{feitos} de {t.passos.length}{edita ? '' : ' · só leitura'}</p>
                  {t.chave === 'financeiro' && (
                    <Link to={`/fv/projetos/${aceitaId}/caixa`} className="text-[11px] text-sky-700 underline">Livro caixa</Link>
                  )}
                </div>
                <div className="min-w-0">
                  <Linha passos={passos} testid={`trilha-${t.chave}-passos`}
                    aberto={passoAberto?.chave ?? null}
                    aoClicar={edita ? (p) => setAberto(aberto?.trilha === t.chave && aberto.passo === p.chave
                      ? null : { trilha: t.chave, passo: p.chave }) : null} />
                  {passoAberto && (
                    <EditorDoPasso key={`${t.chave}.${passoAberto.chave}`} trilha={t.chave} passo={passoAberto}
                      ocupado={ocupado} aoFechar={() => setAberto(null)}
                      aoSalvar={(dados) => salvar(t.chave, passoAberto.chave, dados)} />
                  )}
                </div>
              </div>
            )
          })}
          {erro && <p role="alert" className="text-xs text-red-600">{erro}</p>}
        </div>
      )}
    </section>
  )
}
