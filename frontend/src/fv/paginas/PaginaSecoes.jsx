import { useEffect } from 'react'
import EtapaProjeto from './etapas/EtapaProjeto'
import EtapaDimensionamento from './etapas/EtapaDimensionamento'
import EtapaBeneficiarias from './etapas/EtapaBeneficiarias'
import EtapaEquipamentos from './etapas/EtapaEquipamentos'
import EtapaMppt from './etapas/EtapaMppt'
import SecaoPreco from './etapas/SecaoPreco'
import EtapaProposta from './etapas/EtapaProposta'
import EtapaAprovacao from './etapas/EtapaAprovacao'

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
function PaginaSecoes({ secoes, foco = null }) {
  useEffect(() => {
    if (!foco) return
    const alvo = document.getElementById(`secao-${foco}`)
    if (alvo && typeof alvo.scrollIntoView === 'function') alvo.scrollIntoView({ block: 'start' })
  }, [foco])

  return (
    <div className="pb-10">
      <nav aria-label="Seções da página" className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50/95 backdrop-blur">
        <ul className="mx-auto flex max-w-3xl flex-wrap gap-2 px-6 py-2 text-xs">
          {secoes.map((s) => (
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
const MpptNaComposicao = () => <EtapaMppt naComposicao />

const FOCO_ORCAMENTO = { cotacao: 'dimensionamento' }

export function PaginaOrcamento({ foco = null }) {
  return (
    <PaginaSecoes foco={FOCO_ORCAMENTO[foco] ?? foco} secoes={[
      { chave: 'dimensionamento', rotulo: '1 · Necessidade', Componente: EtapaDimensionamento },
      { chave: 'equipamentos', rotulo: '2 · Equipamentos', Componente: EtapaEquipamentos },
      { chave: 'mppt', rotulo: '3 · MPPT e strings', Componente: MpptNaComposicao },
      { chave: 'orcamentos', rotulo: '4 · Preço e opções', Componente: SecaoPreco },
    ]} />
  )
}

/**
 * Proposta + Aprovação (2026-12-01): situação e envio no topo, opções com o kit
 * e, no fim, a aprovação do orçamento desta opção. `/aprovacao` abre aqui,
 * rolada até a aprovação.
 */
export function PaginaProposta({ foco = null }) {
  useEffect(() => {
    if (foco !== 'aprovacao') return
    const t = setTimeout(() => {
      const alvo = document.querySelector('[data-testid="aprovacao-embutida"]')
      if (alvo && typeof alvo.scrollIntoView === 'function') alvo.scrollIntoView({ block: 'start' })
    }, 300)
    return () => clearTimeout(t)
  }, [foco])
  return (
    <EtapaProposta secaoAprovacao={(aoMudar) => <EtapaAprovacao embutida aoMudar={aoMudar} />} />
  )
}

/** Compatibilidade: o nome antigo continua exportado e abre a página nova. */
export const PaginaComposicao = PaginaOrcamento

export default PaginaSecoes
