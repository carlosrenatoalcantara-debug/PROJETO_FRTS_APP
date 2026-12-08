/**
 * fluxo.js — FONTE ÚNICA do fluxo canônico FV na UX — FV-UX-010.
 *
 * Espelha o ciclo aprovado na ADR-021 e detalhado em FV-DOM-002A §B.1:
 *
 *   Projeto → Cotação → Orçamentos → Aprovação → Baseline → Gate
 *           → ⑂ Engenharia ∥ Homologação → Projeto Executivo
 *           → Execução → As-Built
 *
 * ── Diferença essencial em relação ao wizard antigo ──────────────────────────
 * `config/etapasFunilFV.js` numera passos (1, 2, 2.5, 3…) e a navegação vive
 * hardcoded no `ProjetoFVContext` (`2 → 2.5 → 3`, `Math.min(…, 8)`). Aqui não há
 * numeração: cada etapa tem uma CHAVE estável, e a ordem é a ordem do array.
 * Inserir ou remover etapa não renumera nada.
 *
 * ── Bifurcação ───────────────────────────────────────────────────────────────
 * Engenharia e Homologação são PARALELAS (`paralela: true`), não sequenciais.
 * O fluxo só avança para Projeto Executivo quando ambas concluem — regra do
 * domínio, refletida aqui apenas para desenhar a navegação.
 *
 * Puro: sem React, sem I/O.
 */

/**
 * Agregado que cada etapa consome. `null` = agregado ainda não implementado.
 *
 * ── Reorganização (Sprint A) ────────────────────────────────────────────────
 * A ordem passou a refletir o fluxo operacional: dimensionar ANTES de escolher
 * equipamento. Antes, `equipamentos` e `estrutura` vinham antes de
 * `dimensionamento`, e a tela pedia quantidade de módulos que o sistema ainda
 * não havia calculado.
 *
 * `equipamentos` desceu para o grupo comercial e passou a ser o PAI de
 * `mppt` (topologia), `estrutura` e `cotacao` — via `subDe`. São configurações
 * da mesma composição, não etapas independentes do fluxo principal.
 *
 * Só agrupamento, ordem e navegação mudaram. Cada uma continua sendo a MESMA
 * rota, com a mesma chave: nenhum link quebra e nenhum comportamento muda.
 */
/*
 * ── Páginas compostas (2026-11-22) ──────────────────────────────────────────
 * Etapas que se complementam passaram a ser SEÇÕES de uma página só
 * (`secaoDe`): Cadastro reúne Projeto + Dimensionamento + Beneficiárias;
 * Equipamentos reúne Estrutura + composição + Topologia. As chaves e rotas
 * continuam existindo — o link antigo abre a página do pai rolada até a seção.
 * Só o pai aparece na navegação. A ordem do array (o fluxo) não mudou.
 */
/*
 * ── FV-COM-001 (2026-11-28): o comercial é UMA página ───────────────────────
 * Equipamentos, Cotações/Opções e Orçamentos viraram seções da página
 * "Orçamento", na ordem em que o operador trabalha: necessidade do cliente →
 * equipamentos (topologia → inversor → módulos → estrutura) → MPPT → preço.
 * A cotação deixou de ser digitada: é criada pelo sistema a partir da
 * necessidade. Chaves e rotas antigas continuam valendo — abrem a página nova
 * rolada até a seção. Ver docs/FV-COM-001-FLUXO-COMERCIAL.md.
 */
export const ETAPAS_FLUXO = Object.freeze([
  { chave: 'projeto',       rotulo: 'Cadastro',       grupo: 'origem',    agregado: 'ProjetoFV' },
  { chave: 'beneficiarias', rotulo: 'Beneficiárias',  grupo: 'origem',    agregado: 'UnidadeBeneficiaria', secaoDe: 'projeto' },
  // FV-UX-020: gravado em `ProjetoFV.dimensionamento`, calculado pelo motor do
  // servidor. FV-COM-001: é a NECESSIDADE do cliente — primeira seção do
  // Orçamento, porque o operador pode pedir mais que a conta (ex.: 400 → 1000).
  { chave: 'dimensionamento', rotulo: 'Necessidade', grupo: 'comercial', agregado: 'ProjetoFV', secaoDe: 'orcamentos' },
  // FV-UX-019/029: composição em `ProjetoFV.arranjos[]`, catálogo por `equipamento_id`.
  { chave: 'equipamentos',  rotulo: 'Equipamentos',   grupo: 'comercial', agregado: 'ProjetoFV', secaoDe: 'orcamentos' },
  // FV-UX-030: estrutura em `equipamentos.estrutura` — mora na seção Equipamentos.
  { chave: 'estrutura',     rotulo: 'Estrutura',      grupo: 'comercial', agregado: 'ProjetoFV', secaoDe: 'orcamentos' },
  // FV-UX-026: topologia autoral em `engenharia_eletrica.arranjo.mppts[]`.
  { chave: 'mppt',          rotulo: 'MPPT e strings', grupo: 'comercial', agregado: 'ProjetoFV', secaoDe: 'orcamentos' },
  // A cotação continua existindo no domínio (o orçamento deriva dela, M-1), mas
  // não é mais tela: o link antigo abre a seção Necessidade.
  { chave: 'cotacao',    rotulo: 'Necessidade',       grupo: 'comercial', agregado: 'Cotacao', secaoDe: 'orcamentos' },
  { chave: 'orcamentos', rotulo: 'Orçamento',         grupo: 'comercial', agregado: 'Orcamento' },
  // FV-DOM-032: opções concorrentes da MESMA proposta. Cada opção é um
  // ProjetoFV completo, ligado às irmãs por `proposta_grupo_id`.
  // FV-COM-001: Proposta vem ANTES da Aprovação — gera-se a proposta, depois
  // ela é enviada e aceita.
  { chave: 'proposta',   rotulo: 'Proposta',          grupo: 'comercial', agregado: 'ProjetoFV' },
  // 2026-12-01: Aprovação é SEÇÃO da Proposta — a situação da proposta (envio,
  // leitura, aceite, aprovação) fica no topo dela; `/aprovacao` abre lá.
  { chave: 'aprovacao',  rotulo: 'Aprovação',         grupo: 'comercial', agregado: 'Orcamento', secaoDe: 'proposta' },
  // FV-UX-017: o Financeiro é DERIVADO do projeto + orçamento vigente (INV-58),
  // não tem agregado próprio. Fica no comercial porque é o retorno da proposta.
  // 2026-12-01: os indicadores foram para o cartão de cada opção da Proposta;
  // `/financeiro` abre a Proposta.
  { chave: 'financeiro', rotulo: 'Financeiro',        grupo: 'comercial', agregado: 'Orcamento', secaoDe: 'proposta' },
  // 2026-12-05 — FORMALIZAÇÃO: o trabalho de quem fecha o pedido com o cliente
  // e a concessionária (acordo aprovado → contrato → homologação → liberação).
  // Contrato e homologação são feitos juntos, pela mesma pessoa: ficam na mesma
  // aba. Chaves e rotas não mudaram — só rótulo, grupo e ordem.
  { chave: 'baseline',   rotulo: 'Acordo aprovado',   grupo: 'formalizacao', agregado: 'Baseline' },
  // `agregado: null` deixava o item apagado no menu, embora a página e a API
  // (status, checklist, protocolo, parecer) existam desde FV-UX-034.
  { chave: 'homologacao', rotulo: 'Homologação',      grupo: 'formalizacao', agregado: 'Homologacao', paralela: true },
  // 2026-12-07: Liberação não tinha ação — virou faixa no fim do Acordo aprovado;
  // `/gate` abre lá.
  { chave: 'gate',       rotulo: 'Liberação',         grupo: 'formalizacao', agregado: 'Baseline', secaoDe: 'baseline' },
  // 2026-12-02: livro caixa da opção aceita (receitas, despesas, quitação).
  { chave: 'caixa',      rotulo: 'Livro caixa',       grupo: 'caixa',     agregado: 'LancamentoCaixa' },
  // 2026-12-07: memorial de cálculo e lista de material — derivados do ProjetoFV.
  { chave: 'engenharia',  rotulo: 'Engenharia',       grupo: 'execucao', agregado: 'ProjetoFV', paralela: true },
  // FV-UX-016: o unifilar é produto da engenharia elétrica. Não tem agregado
  // próprio — é DERIVADO do ProjetoFV pelo motor canônico (INV-58).
  { chave: 'unifilar',    rotulo: 'Unifilar',         grupo: 'execucao', agregado: 'ProjetoFV' },
  // 2026-12-07: emissão = congelamento de unifilar + memorial (Rev 00, 01…).
  { chave: 'executivo',  rotulo: 'Projeto Executivo', grupo: 'execucao',  agregado: 'CongelamentoTecnico' },
  // 2026-12-08: obra, comissionamento e As-Built numa página só (Entrega); `/asbuilt` abre na seção.
  { chave: 'execucao',   rotulo: 'Obra e As-Built',   grupo: 'entrega',   agregado: 'AtivoEquipamento' },
  { chave: 'asbuilt',    rotulo: 'As-Built',          grupo: 'entrega',   agregado: 'CongelamentoTecnico', secaoDe: 'execucao' },
])

/** Macro-etapas, para a navegação não exibir 11 itens soltos. */
export const GRUPOS_FLUXO = Object.freeze([
  { chave: 'origem',    rotulo: 'Projeto',   descricao: 'Conta de energia e beneficiárias' },
  { chave: 'comercial', rotulo: 'Comercial', descricao: 'Necessidade, equipamentos, preço, proposta e aprovação' },
  { chave: 'formalizacao', rotulo: 'Formalização', descricao: 'Acordo aprovado, contrato, homologação e liberação' },
  { chave: 'execucao',  rotulo: 'Execução',  descricao: 'Engenharia, unifilar e executivo' },
  { chave: 'entrega',   rotulo: 'Entrega',   descricao: 'Obra, as-built e comissionamento' },
  // 2026-12-05: aba própria no menu do projeto.
  { chave: 'caixa',     rotulo: 'Livro caixa', descricao: 'Receitas e despesas da opção aceita' },
])

export function etapaPorChave(chave) {
  return ETAPAS_FLUXO.find((e) => e.chave === chave) || null
}

export function etapasDoGrupo(grupo) {
  return ETAPAS_FLUXO.filter((e) => e.grupo === grupo)
}

/**
 * Etapas de PRIMEIRO NÍVEL do grupo — as que a navegação lista diretamente.
 * Uma sub-etapa (`subDe`) aparece aninhada sob o pai, não solta ao lado dele.
 */
export function etapasRaizDoGrupo(grupo) {
  return ETAPAS_FLUXO.filter((e) => e.grupo === grupo && !e.subDe && !e.secaoDe)
}

/**
 * Sub-etapas de uma etapa pai, na ordem do fluxo. As que viraram SEÇÃO da
 * página do pai não aparecem — não são mais destino de navegação próprio.
 */
export function subEtapasDe(chave) {
  return ETAPAS_FLUXO.filter((e) => e.subDe === chave && !e.secaoDe)
}

/** Seções que a página da etapa `chave` reúne (sem contar ela mesma). */
export function secoesDe(chave) {
  return ETAPAS_FLUXO.filter((e) => e.secaoDe === chave)
}

/** Etapa cuja PÁGINA exibe `chave`: ela mesma, ou o pai de quem é seção. */
export function paginaDaEtapa(chave) {
  const e = etapaPorChave(chave)
  return e?.secaoDe ?? e?.chave ?? null
}

export function indiceDaEtapa(chave) {
  return ETAPAS_FLUXO.findIndex((e) => e.chave === chave)
}

/** A etapa depende de um agregado que ainda não existe no domínio? */
export function etapaSemAgregado(chave) {
  return etapaPorChave(chave)?.agregado == null
}

/**
 * Etapas anteriores e posteriores. Etapas paralelas entre si não se ordenam —
 * Engenharia não vem "antes" de Homologação.
 */
export function vizinhas(chave) {
  const i = indiceDaEtapa(chave)
  if (i < 0) return { anterior: null, proxima: null }
  return {
    anterior: ETAPAS_FLUXO[i - 1]?.chave ?? null,
    proxima: ETAPAS_FLUXO[i + 1]?.chave ?? null,
  }
}

/**
 * Progresso por grupo, dado o estado do contrato.
 *
 * NÃO decide regra de negócio: recebe o que a API canônica já respondeu
 * (Gate liberado por fase, estado do orçamento) e traduz em rótulos.
 */
export function progressoDosGrupos({ temOrcamento = false, orcamentoAprovado = false } = {}) {
  // 2026-12-05: Execução abre no aceite, como as trilhas de engenharia — o
  // projeto elétrico e o unifilar são feitos ANTES da liberação (a concessionária
  // pede o unifilar no pedido de acesso). A liberação trava compra e obra.
  const alcancado = {
    origem: true,
    comercial: true,
    formalizacao: orcamentoAprovado,
    execucao: orcamentoAprovado,
    entrega: false,
    caixa: orcamentoAprovado,
  }
  return GRUPOS_FLUXO.map((g) => ({
    ...g,
    alcancado: alcancado[g.chave] ?? false,
    primeiraEtapa: etapasDoGrupo(g.chave)[0]?.chave ?? 'projeto',
    // `comercial` só é "em andamento" quando já existe algo comercial de fato.
    emAndamento: g.chave === 'comercial' ? temOrcamento && !orcamentoAprovado : false,
  }))
}
