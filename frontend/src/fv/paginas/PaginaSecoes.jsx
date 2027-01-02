import { useEffect } from 'react'
import EtapaProjeto from './etapas/EtapaProjeto'
import EtapaDimensionamento from './etapas/EtapaDimensionamento'
import EtapaBeneficiarias from './etapas/EtapaBeneficiarias'
import EtapaEquipamentos from './etapas/EtapaEquipamentos'
import EtapaMppt from './etapas/EtapaMppt'
import SecaoPreco from './etapas/SecaoPreco'
import OpcoesDoOrcamento from './etapas/OpcoesDoOrcamento'
import EtapaProposta from './etapas/EtapaProposta'
import CotarKit from '../componentes/CotarKit'
import TelhadoDaInstalacao from '../componentes/TelhadoDaInstalacao'
import { useProjetoOpcional } from '../providers/ProjetoProvider'
import { telhadoLigado } from '../telhado'

/**
 * PaginaSecoes — etapas que se complementam numa página só (2026-11-22).
 *
 * Cada seção é a MESMA etapa de antes, com o seu estado e o seu botão de
 * salvar: nada de regra ou de gravação mudou, só deixou de ser preciso trocar
 * de aba. Todas leem o mesmo `useProjeto()`, então salvar uma seção atualiza as
 * outras.
 *
 * `foco` = chave da seção a exibir primeiro (rota antiga `/dimensionamento`,
 * `/mppt`…): a página rola até ela.
 */
function PaginaSecoes({ secoes, foco = null, atalhos = [], largura = 'max-w-3xl' }) {
  useEffect(() => {
    if (!foco) return
    const alvo = document.getElementById(`secao-${foco}`)
    if (alvo && typeof alvo.scrollIntoView === 'function') alvo.scrollIntoView({ block: 'start' })
  }, [foco])

  return (
    <div className="pb-10">
      <nav aria-label="Seções da página" className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50/95 backdrop-blur">
        <ul className={`mx-auto flex ${largura} flex-wrap gap-2 px-6 py-2 text-xs`}>
          {[...secoes, ...atalhos].map((s) => (
            <li key={s.chave}>
              <a href={`#secao-${s.chave}`} className="rounded px-2 py-1 text-slate-600 hover:bg-slate-200 hover:text-slate-900">
                {s.rotulo}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      {secoes.map(({ chave, Componente }, i) => (
        <div key={chave} id={`secao-${chave}`} className={`scroll-mt-12 ${i > 0 ? 'border-t border-slate-200' : ''}`}>
          <Componente />
        </div>
      ))}
    </div>
  )
}

/** Cadastro: dados do cliente/conta e beneficiárias. */
export function PaginaCadastro({ foco = null }) {
  return (
    <PaginaSecoes foco={foco} secoes={[
      { chave: 'projeto', rotulo: 'Cadastro', Componente: EtapaProjeto },
      { chave: 'beneficiarias', rotulo: 'Beneficiárias', Componente: EtapaBeneficiarias },
    ]} />
  )
}

/**
 * Orçamento — FV-COM-001 (2026-11-28). O comercial inteiro de UMA opção, na
 * ordem em que o operador trabalha: necessidade → equipamentos (topologia,
 * inversor, módulos, estrutura) → MPPT → preço. A rota antiga `/estrutura`
 * rola até `#secao-estrutura`, dentro de Equipamentos; `/cotacao` cai na
 * Necessidade, que é o que a cotação passou a ser.
 */
const FOCO_ORCAMENTO = { cotacao: 'dimensionamento' }

/**
 * 2026-12-01: a Necessidade é do grupo (mesma em todas as opções) e fica no
 * topo; "Equipamentos" é o acordeão das opções, e o formulário da opção aberta
 * — equipamentos, MPPT e preço — vive dentro do cartão dela. As âncoras
 * antigas (`/mppt`, `/estrutura`, `/orcamentos`) continuam rolando até lá.
 */
const FormularioDaOpcao = () => (
  <>
    <EtapaEquipamentos embutida />
    <div id="secao-mppt" className="scroll-mt-12 border-t border-slate-100"><EtapaMppt naComposicao /></div>
    <div id="secao-orcamentos" className="scroll-mt-12 border-t border-slate-100"><SecaoPreco /></div>
  </>
)
/**
 * P1-FV-LOCAL-01: com a chave ligada, o telhado é informado junto da Necessidade
 * (a âncora `/estrutura` abre aqui). Desligada, a seção é a de sempre.
 * P1-COT-KIT-01: idem para a cotação de kit, logo antes das opções.
 */
function Necessidade() {
  const projeto = useProjetoOpcional()?.projeto
  return (
    <>
      <EtapaDimensionamento />
      {telhadoLigado(projeto) && <div id="secao-estrutura" className="scroll-mt-12"><TelhadoDaInstalacao /></div>}
      {projeto?.recursos?.cotacao_kit === true && <CotarKit />}
    </>
  )
}
const Opcoes = () => <OpcoesDoOrcamento formulario={<FormularioDaOpcao />} />

export function PaginaOrcamento({ foco = null }) {
  return (
    <PaginaSecoes largura="max-w-[96rem]" foco={FOCO_ORCAMENTO[foco] ?? foco} secoes={[
      { chave: 'dimensionamento', rotulo: '1 · Necessidade', Componente: Necessidade },
      { chave: 'equipamentos', rotulo: '2 · Opções e equipamentos', Componente: Opcoes },
    ]} atalhos={[
      { chave: 'mppt', rotulo: '3 · MPPT e strings' },
      { chave: 'orcamentos', rotulo: '4 · Preço' },
    ]} />
  )
}

/**
 * Proposta (2026-12-01): situação, envio e opções numa página. Aceitar a
 * opção aprova e congela — a seção "Aprovar e congelar" deixou de existir.
 * `/aprovacao` abre aqui, rolada até as opções.
 */
export function PaginaProposta({ foco = null }) {
  useEffect(() => {
    if (foco !== 'aprovacao') return
    const t = setTimeout(() => {
      const alvo = document.querySelector('[data-testid="opcoes-da-proposta"]')
      if (alvo && typeof alvo.scrollIntoView === 'function') alvo.scrollIntoView({ block: 'start' })
    }, 300)
    return () => clearTimeout(t)
  }, [foco])
  return <EtapaProposta />
}

/** Compatibilidade: o nome antigo continua exportado e abre a página nova. */
export const PaginaComposicao = PaginaOrcamento

export default PaginaSecoes
