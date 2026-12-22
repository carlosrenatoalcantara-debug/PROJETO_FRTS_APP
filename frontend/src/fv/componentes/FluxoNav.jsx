import { useEffect, useState } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { GRUPOS_FLUXO, etapasRaizDoGrupo, progressoDosGrupos, paginaDaEtapa } from '../fluxo'
import { useOrcamentos } from '../providers/OrcamentosProvider'
import { FolderOpen, Calculator, FileSignature, Wrench, PackageCheck, Wallet } from 'lucide-react'

/** 2026-12-16 (rediagramação): ícone de cada aba; o nome some em tela estreita. */
const ICONE_GRUPO = { origem: FolderOpen, comercial: Calculator, formalizacao: FileSignature, execucao: Wrench, entrega: PackageCheck, caixa: Wallet }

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
        'rounded px-2 py-0.5 text-sm transition',
        indisponivel ? 'cursor-not-allowed text-slate-300' : 'text-slate-700 hover:bg-slate-100',
        (isActive || ativaPorSecao) && !indisponivel ? 'bg-slate-900 text-white hover:bg-slate-900' : '',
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
    // `-top-3 md:-top-4`: igual ao padding do <main> do app (p-3 md:p-4); com
    // top-0 o menu parava abaixo da borda e o conteúdo aparecia por cima ao rolar.
    <nav aria-label="Menu do projeto" className="sticky -top-3 md:-top-4 z-20 bg-slate-100 pt-1" data-testid="menu-projeto">
      <div role="tablist" className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-slate-300 px-3">
        {grupos.map((g) => {
          const on = g.chave === aberta
          const Icone = ICONE_GRUPO[g.chave] ?? null
          return (
            <button key={g.chave} type="button" role="tab" aria-selected={on} onClick={() => clicar(g)}
              aria-label={g.rotulo} title={g.descricao ?? g.rotulo}
              className={`-mb-px flex shrink-0 items-center gap-1.5 rounded-t-lg border border-b-0 px-3 py-1 text-sm transition ${
                on ? 'border-slate-300 bg-white font-medium text-slate-900'
                  : `border-transparent hover:bg-white/60 ${g.alcancado ? 'text-emerald-700' : 'text-slate-400'}`}`}>
              {Icone && <Icone size={15} aria-hidden className="shrink-0" />}
              <span className="hidden sm:inline">{g.rotulo}</span>
            </button>
          )
        })}
      </div>
      {itens.length > 1 && (
        <ul className="flex flex-wrap gap-1 border-b border-slate-200 bg-white px-3 py-1" data-testid="sub-itens">
          {itens.map((e) => <li key={e.chave}><ItemEtapa etapa={e} projetoId={projetoId} /></li>)}
        </ul>
      )}
    </nav>
  )
}
