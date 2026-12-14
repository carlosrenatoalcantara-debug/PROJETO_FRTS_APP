import { useEffect, useState } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { GRUPOS_FLUXO, etapasRaizDoGrupo, progressoDosGrupos, paginaDaEtapa } from '../fluxo'
import { useOrcamentos } from '../providers/OrcamentosProvider'

/**
 * FluxoNav — menu do projeto em abas de fichário (2026-12-05).
 *
 * Uma linha de abas (Projeto · Comercial · Formalização · Execução · Entrega ·
 * Livro caixa), fixa no topo da página do projeto. Clicar numa aba abre a
 * primeira página disponível dela e a faixa de sub-itens. A aba aberta ao carregar é a da página atual.
 *
 * Itens cujo agregado ainda não existe aparecem apagados e não navegam.
 */

/** Grupo que contém a página aberta. */
export function grupoDaRota(pathname) {
  const atual = pathname.split('/').filter(Boolean).pop()
  const pagina = paginaDaEtapa(atual) ?? atual
  return GRUPOS_FLUXO.map((g) => g.chave)
    .find((g) => etapasRaizDoGrupo(g).some((e) => e.chave === pagina)) ?? 'origem'
}

function ItemEtapa({ etapa, projetoId }) {
  const indisponivel = etapa.agregado == null
  const { pathname } = useLocation()
  const atual = pathname.split('/').filter(Boolean).pop()
  const ativaPorSecao = paginaDaEtapa(atual) === etapa.chave
  return (
    <NavLink
      to={`/fv/projetos/${projetoId}/${etapa.chave}`}
      aria-disabled={indisponivel}
      title={indisponivel ? 'Ainda não disponível' : etapa.rotulo}
      className={({ isActive }) => [
        'rounded px-2.5 py-1 text-sm transition',
        indisponivel ? 'cursor-not-allowed text-slate-300' : 'text-brand-ink hover:bg-brand-subtle',
        (isActive || ativaPorSecao) && !indisponivel ? 'bg-brand-deep text-white hover:bg-brand-deep' : '',
      ].join(' ')}
      onClick={(ev) => { if (indisponivel) ev.preventDefault() }}
    >
      {etapa.rotulo}
    </NavLink>
  )
}

export default function FluxoNav({ projetoId }) {
  const { temOrcamento, aprovado } = useOrcamentos()
  const { pathname } = useLocation()
  const navegar = useNavigate()
  const grupos = progressoDosGrupos({ temOrcamento, orcamentoAprovado: !!aprovado })
  const [aberta, setAberta] = useState(() => grupoDaRota(pathname))
  // Mudou de página por outro caminho (link, voltar): a aba acompanha.
  useEffect(() => { setAberta(grupoDaRota(pathname)) }, [pathname])

  const itens = etapasRaizDoGrupo(aberta)

  // 2026-12-05: clicar numa aba abre a PRIMEIRA página disponível dela
  // (Projeto → Cadastro, Comercial → Orçamento, Formalização → Acordo aprovado,
  // Execução → Engenharia ou a seguinte disponível). Já estando na aba, fica.
  const clicar = (g) => {
    const lista = etapasRaizDoGrupo(g.chave).filter((e) => e.agregado != null)
    if (lista.length > 0 && grupoDaRota(pathname) !== g.chave) {
      navegar(`/fv/projetos/${projetoId}/${lista[0].chave}`)
    }
    setAberta(g.chave)
  }

  return (
    // `-top-6`: o <main> do app tem p-6; com top-0 o menu parava 24 px abaixo
    // da borda e o conteúdo aparecia por cima dele ao rolar.
    <nav aria-label="Menu do projeto" className="sticky -top-6 z-20 bg-brand-subtle pt-2" data-testid="menu-projeto">
      <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-brand-line px-3">
        {grupos.map((g) => {
          const on = g.chave === aberta
          return (
            <button key={g.chave} type="button" role="tab" aria-selected={on} onClick={() => clicar(g)}
              className={`-mb-px shrink-0 rounded-t-lg border border-b-0 px-3.5 py-1.5 text-sm transition ${
                on ? 'border-brand-line bg-white font-medium text-brand-ink'
                  : `border-transparent hover:bg-white/60 ${g.alcancado ? 'text-emerald-700' : 'text-brand-muted'}`}`}>
              {g.rotulo}
            </button>
          )
        })}
      </div>
      {itens.length > 1 && (
        <ul className="flex flex-wrap gap-1.5 border-b border-brand-line bg-white px-3 py-2" data-testid="sub-itens">
          {itens.map((e) => <li key={e.chave}><ItemEtapa etapa={e} projetoId={projetoId} /></li>)}
        </ul>
      )}
    </nav>
  )
}
