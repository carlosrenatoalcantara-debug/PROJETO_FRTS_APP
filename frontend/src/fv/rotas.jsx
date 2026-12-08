import { Navigate, Route } from 'react-router-dom'
import ListaProjetos from './paginas/ListaProjetos'
import ProjetoFluxoLayout from './paginas/ProjetoFluxoLayout'
import { PaginaCadastro, PaginaOrcamento, PaginaProposta } from './paginas/PaginaSecoes'
import EtapaBaseline from './paginas/etapas/EtapaBaseline'
import EtapaLivroCaixa from './paginas/etapas/EtapaLivroCaixa'
import EtapaEngenharia from './paginas/etapas/EtapaEngenharia'
import EtapaHomologacao from './paginas/etapas/EtapaHomologacao'
import EtapaUnifilar from './paginas/etapas/EtapaUnifilar'
import EtapaExecutivo from './paginas/etapas/EtapaExecutivo'
import EtapaExecucao from './paginas/etapas/EtapaExecucao'

/**
 * rotas.jsx — rotas da nova UX FV — FV-UX-010.
 *
 * Vivem sob `/fv/*`, separadas das rotas clássicas (`/projetos-fv/*`), que
 * permanecem intactas. É a convivência exigida pelo §6: nenhuma tela antiga foi
 * removida e nenhum comportamento existente mudou.
 *
 * Cada etapa é uma ROTA, não um passo de estado. Recarregar a página mantém o
 * lugar; compartilhar o link abre a mesma etapa.
 */
export const rotasFv = (
  <>
    {/* Entrada principal do módulo FV (FV-UX-011). */}
    <Route path="fv/projetos" element={<ListaProjetos />} />
    <Route path="fv/projetos/:id" element={<ProjetoFluxoLayout />}>
    <Route index element={<Navigate to="projeto" replace />} />
    {/* Páginas compostas: a rota de uma seção abre a página do pai nela. */}
    <Route path="projeto"         element={<PaginaCadastro />} />
    <Route path="beneficiarias"   element={<PaginaCadastro foco="beneficiarias" />} />
    {/* FV-COM-001: Orçamento é uma página só; as rotas antigas abrem nela. */}
    <Route path="orcamentos"      element={<PaginaOrcamento />} />
    <Route path="dimensionamento" element={<PaginaOrcamento foco="dimensionamento" />} />
    <Route path="cotacao"         element={<PaginaOrcamento foco="cotacao" />} />
    <Route path="equipamentos"    element={<PaginaOrcamento foco="equipamentos" />} />
    <Route path="estrutura"       element={<PaginaOrcamento foco="estrutura" />} />
    <Route path="mppt"            element={<PaginaOrcamento foco="mppt" />} />
    {/* 2026-12-01: Aprovação virou seção da Proposta. */}
    <Route path="aprovacao"   element={<PaginaProposta foco="aprovacao" />} />
    <Route path="proposta"    element={<PaginaProposta />} />
    {/* 2026-12-01: indicadores no cartão de cada opção; a rota abre a Proposta. */}
    <Route path="financeiro"  element={<PaginaProposta foco="aprovacao" />} />
    <Route path="baseline"    element={<EtapaBaseline />} />
    {/* 2026-12-07: Liberação é faixa no fim do Acordo aprovado. */}
    <Route path="gate"        element={<Navigate to="../baseline" replace />} />
    <Route path="caixa"       element={<EtapaLivroCaixa />} />
    <Route path="engenharia"  element={<EtapaEngenharia />} />
    <Route path="homologacao" element={<EtapaHomologacao />} />
    <Route path="unifilar"    element={<EtapaUnifilar />} />
    <Route path="executivo"   element={<EtapaExecutivo />} />
    <Route path="execucao"    element={<EtapaExecucao />} />
    {/* 2026-12-08: As-Built é seção da página Entrega. */}
    <Route path="asbuilt"     element={<EtapaExecucao foco="asbuilt" />} />
    </Route>
  </>
)

export default rotasFv
