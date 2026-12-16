import { useEffect, useState } from 'react'
import { Outlet, useParams, Link, useLocation } from 'react-router-dom'
import { FvProviders } from '../providers/FvProviders'
import { useProjeto } from '../providers/ProjetoProvider'
import FluxoNav from '../componentes/FluxoNav'
import SituacaoProjeto from '../componentes/SituacaoProjeto'
import { listarOpcoes } from '../api/agregadosFvApi'
import { EVENTO_ACEITE } from '../eventosAceite'

/**
 * ProjetoFluxoLayout — shell da nova UX FV — FV-UX-010.
 *
 * Monta os providers uma única vez e serve o fluxo canônico por `Outlet`.
 * Cada etapa é uma rota: recarregar a página abre onde o usuário estava, o que
 * o wizard antigo só conseguia via `localStorage`.
 */

/** Mesma etapa, outra opção: troca só o id na rota atual. */
export function rotaNaOpcao(pathname, atualId, outroId) {
  const prefixo = `/fv/projetos/${atualId}`
  return pathname.startsWith(prefixo)
    ? `/fv/projetos/${outroId}${pathname.slice(prefixo.length)}`
    : `/fv/projetos/${outroId}/proposta`
}

/**
 * Seletor das opções do grupo + aviso quando a opção aberta não é a aceita.
 * Sem ele, abrir a Opção 03 depois de aceitar a 01 mostrava Baseline, Gate e
 * Unifilar da 03 como se fossem a proposta — e o Gate bloqueava sem dizer onde ir.
 */
export function OpcoesDoGrupo({ projetoId, grupoId }) {
  const { pathname } = useLocation()
  const [grupo, setGrupo] = useState(null)

  useEffect(() => {
    if (!grupoId) { setGrupo(null); return undefined }
    let vivo = true
    const carregar = () => listarOpcoes(projetoId)
      .then((g) => { if (vivo) setGrupo(g) })
      .catch(() => { if (vivo) setGrupo(null) })
    carregar()
    window.addEventListener(EVENTO_ACEITE, carregar)
    return () => { vivo = false; window.removeEventListener(EVENTO_ACEITE, carregar) }
  }, [projetoId, grupoId])

  const opcoes = grupo?.opcoes ?? []
  if (opcoes.length < 2) return null
  const aceita = grupo?.aceita ?? null
  const atual = opcoes.find((o) => String(o._id) === String(projetoId))
  const foraDaEscolha = aceita && String(aceita._id) !== String(projetoId)
  if (aceita && !foraDaEscolha) return null

  // 2026-12-05: depois do aceite não há o que comutar — o seletor some. Na
  // opção aceita nada aparece; numa não aceita (link direto) só o aviso.
  return (
    <div className="px-4 pt-2" data-testid="opcoes-do-grupo">
      {!aceita && <nav className="flex flex-wrap items-center gap-1.5 text-xs" aria-label="Opções da proposta">
        {opcoes.map((o) => {
          const ehAtual = String(o._id) === String(projetoId)
          const ehAceita = o.proposta_aceite?.aceita === true
          return (
            <Link key={o._id} to={rotaNaOpcao(pathname, projetoId, o._id)}
              aria-current={ehAtual ? 'page' : undefined}
              className={`rounded-full border px-2.5 py-0.5 ${
                ehAtual ? 'border-slate-900 bg-slate-900 text-white'
                  : ehAceita ? 'border-emerald-400 bg-emerald-50 text-emerald-800'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}>
              {o.opcao_rotulo ?? o.nome}{ehAceita ? ' ✓ aceita' : ''}
            </Link>
          )
        })}
      </nav>}
      {foraDaEscolha && (
        <p role="status" className="mt-2 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          Você está na <strong>{atual?.opcao_rotulo ?? 'opção'}</strong>, que não foi a escolhida.
          A proposta foi aceita na <strong>{aceita.opcao_rotulo}</strong>: Baseline, Gate,
          Engenharia e Unifilar seguem por ela.{' '}
          <Link to={rotaNaOpcao(pathname, projetoId, aceita._id)} className="font-medium underline">
            Ir para a {aceita.opcao_rotulo}
          </Link>
        </p>
      )}
    </div>
  )
}

function Cabecalho() {
  const { projeto, carregando, erro, projetoId } = useProjeto()
  if (carregando) return <p className="p-4 text-sm text-slate-500">Carregando projeto…</p>
  if (erro) return <p className="p-4 text-sm text-red-600">Erro ao carregar o projeto: {erro}</p>
  return (
    <>
      {/* 2026-12-16: nome e cliente numa linha só — libera altura útil. */}
      <header className="flex flex-wrap items-baseline gap-x-2 px-4 pt-2">
        <h1 className="text-lg font-semibold text-slate-900">{projeto?.nome || 'Projeto FV'}</h1>
        <p className="text-xs text-slate-500">
          {projeto?.clienteId?.nome || 'Sem cliente vinculado'}
        </p>
      </header>
      <OpcoesDoGrupo projetoId={projetoId} grupoId={projeto?.proposta_grupo_id ?? null} />
      <SituacaoProjeto projeto={projeto} projetoId={projetoId} />
    </>
  )
}

export default function ProjetoFluxoLayout() {
  const { id } = useParams()
  return (
    <FvProviders projetoId={id}>
      <div className="min-h-full bg-slate-50">
        {/* 2026-12-05: menu em abas, fixo no topo, acima do nome do cliente. */}
        <FluxoNav projetoId={id} />
        <Cabecalho />
        <main><Outlet /></main>
      </div>
    </FvProviders>
  )
}
