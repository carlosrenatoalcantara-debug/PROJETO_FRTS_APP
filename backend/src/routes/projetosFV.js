import { Router } from 'express'
import { uploadDatasheet } from '../middleware/uploadDatasheet.js'
import {
  listarProjetosFV,
  buscarProjetoFV,
  criarProjetoFV,
  listarEnderecosDoCliente,
  atualizarProjetoFV,
  excluirProjetoFV,
  listarProjetosFVPorCliente,
  salvarTelhado,
  obterTelhado,
  gerarUnifilarProjeto,
  gerarMemorialCalculoProjeto,
  listarDocumentosTecnicos,
  obterDocumentoTecnico,
  emitirProjetoExecutivo,
  listaMaterialProjeto,
  salvarEtapaProjetoFV,  // S2.7 — persistência incremental por slice do Wizard v2
  congelarProjetoFV,           // S3.5 — governança
  criarRevisaoProjetoFV,
  alterarStatusGovernanca,
  detectarDivergenciaProjetoFV,
  salvarComercialProjetoFV,    // S4.2 — comercial enterprise
  atualizarWorkflowComercial,
  registrarAssinaturaComercial,
  registrarAprovacaoComercial,
  criarRevisaoComercial,       // S4.3 — revisão comercial
  congelarCenarioComercial,    // S4.3.1 — governança por cenário
  workflowCenarioComercial,
  assinarCenarioComercial,
  revisaoCenarioComercial,
  atualizarCrm,                // S5 — CRM leve + comunicação
  registrarComunicacao,
  criarCompartilhamento,
  duplicarProjetoFV,           // S8.4 — ciclo de vida
  ampliarProjetoFV,            // P1-UX-CORE-EVOLUTION-01 (FASE 4)
  criarOpcaoFV,                // FV-DOM-032 — opções concorrentes da proposta
  enviarPropostaFV,            // FV-UX-035 — envio da proposta ao cliente
  obterEnvioDaProposta,
  registrarCanalDaProposta,    // 2026-12-01 — canal do envio (WhatsApp, e-mail, impresso…)
  registrarParecerFV,         // FV-DOM-042 — Parecer de Acesso
  anexarContaProjetoFV,       // 2026-12-22 — conta de energia do projeto
  obterParecerFV,
  listarInstaladoresCampo, listarEnviosCampo,
  listarFornecedores, salvarFornecedor, desativarFornecedor, listarCotacoesMaterial, pedirCotacoesMaterial, revogarCotacaoMaterial, lerOrcamentoMaterial, confirmarOrcamentoMaterial, escolherLojaMaterial, criarEnvioCampo, revogarEnvioCampo, listarAtivosCampo, revelarSenhaCampo, resolverDivergenciaCampo, obterEntrega, salvarExecucaoObra, comissionarAtivoObra, emitirAsBuilt, pdfAsBuilt, reabrirListaObra,
  confirmarParecerFV,
  obterConexaoFV,              // FV-DOM-047 — conexão física da usina
  registrarConexaoFV,
  removerConexaoFV,
  listarOpcoesFV,
  listarOpcoesLoteFV,
  aceitarOpcaoDaProposta,
  cancelarAceiteDaProposta,
  totaisProjetoFV,             // P1-MULTIINVERSOR (FASE 4)
  arquivarProjetoFV,
  restaurarProjetoFV,
  alterarStatusCiclo,
} from '../controllers/projetosFVController.js'
import { listarCotacoesKit, pedirCotacoesKit, mudarEstadoCotacaoKit, salvarDistribuidor, removerDistribuidor } from '../controllers/cotacaoKitController.js'
import * as respostaKit from '../controllers/respostaKitController.js'
import * as listaKit from '../controllers/listaKitController.js'
import {
  prepararComFatura,
  finalizarComFatura,
} from '../controllers/projetoFVFunilController.js'
import {
  listarCotacoes,
  obterCotacao,
  listarOrcamentos,
  obterOrcamento,
  obterOrcamentoVigente,
  calcularFinanceiro,
  obterBaseline,
  obterGate,
  listarFases,
  criarCotacao,
  criarOrcamento,
  atualizarOrcamento,
  emitirOrcamento,
  aprovarOrcamento,
  rejeitarOrcamento,
  cancelarOrcamento,
  garantirGrupoDaOpcao,
} from '../controllers/agregadosFvController.js'

import { obterTrilhas, marcarPassoDaTrilha } from '../controllers/trilhasController.js'
import {
  obterContrato, previaContrato, rascunhoContrato, gerarContrato, pdfDoContrato, envioContrato, assinaturaContrato, desfazerContrato, itensContrato,
} from '../controllers/contratoController.js'
import {
  obterCaixa, gerarPrevisto, criarLancamento, realizarLancamento, estornarLancamento,
  pedirQuitacao, aprovarQuitacao, rejeitarQuitacao,
} from '../controllers/caixaController.js'

const router = Router()

// LGPD 2026-12-20: o log de DEBUG que imprimia o corpo inteiro (dados do cliente) saiu.

// ── Funil v2 (S2 — endpoints encadeados sem efeito no fluxo legado) ─────────
router.post('/preparar-com-fatura', prepararComFatura)
router.post('/finalizar-com-fatura', finalizarComFatura)

// ── S2.7: Persistência incremental por etapa (Wizard v2) ────────────────────
router.put('/:id/etapa',           salvarEtapaProjetoFV)
// 2026-12-22 — conta de energia DESTE projeto (mesma leitura de Clientes).
router.post('/:id/conta',          anexarContaProjetoFV)

// ── S3.5: Governança técnica (snapshots, revisões, divergência) ─────────────
// FV-DOM-032 — opções concorrentes da MESMA proposta comercial.
router.get('/opcoes-lote',             listarOpcoesLoteFV)   // 2026-12-26: lista de projetos, uma chamada
router.get('/:id/opcoes',              listarOpcoesFV)
router.post('/:id/opcoes',             criarOpcaoFV)
router.post('/:id/opcoes/grupo',       garantirGrupoDaOpcao)   // 2026-12-05: opção única vira "Opção 01"
router.post('/:id/proposta/aceitar',   aceitarOpcaoDaProposta)
router.post('/:id/proposta/cancelar-aceite', cancelarAceiteDaProposta)
// FV-UX-035 — o envio ao cliente precede o aceite.
router.post('/:id/proposta/enviar',    enviarPropostaFV)
router.get('/:id/proposta/envio',      obterEnvioDaProposta)
router.post('/:id/proposta/canal',     registrarCanalDaProposta)
// 2026-12-01 — trilhas paralelas depois do aceite (Financeiro, Homologação, Engenharia).
router.get('/:id/trilhas',                obterTrilhas)
router.put('/:id/trilhas/:trilha/:passo', marcarPassoDaTrilha)
// 2026-12-02 — livro caixa da opção aceita.
router.get('/:id/caixa',                          obterCaixa)
router.post('/:id/caixa/gerar-previsto',          gerarPrevisto)
router.post('/:id/caixa/quitacao',                pedirQuitacao)
router.post('/:id/caixa/quitacao/:qid/aprovar',   aprovarQuitacao)
router.post('/:id/caixa/quitacao/:qid/rejeitar',  rejeitarQuitacao)
router.post('/:id/caixa',                         criarLancamento)
router.post('/:id/caixa/:lid/realizar',           realizarLancamento)
router.post('/:id/caixa/:lid/estornar',           estornarLancamento)

// 2026-12-05 — contrato a partir de template (Formalização).
router.get('/:id/contrato',                obterContrato)
router.post('/:id/contrato/previa',        previaContrato)
router.post('/:id/contrato/rascunho',      rascunhoContrato)
router.post('/:id/contrato/gerar',         gerarContrato)
router.get('/:id/contrato/:docId/pdf',     pdfDoContrato)
router.post('/:id/contrato/:docId/envio',      envioContrato)
router.post('/:id/contrato/:docId/assinatura', assinaturaContrato)
router.post('/:id/contrato/:docId/desfazer',   desfazerContrato)
router.put('/:id/contrato/:docId/itens',       itensContrato)

// FV-DOM-042 — Parecer de Acesso. Pertence a um projeto que já existe (D2);
// a confirmação humana é o portão antes de qualquer uso do dado.
router.post('/:id/parecer',            registrarParecerFV)
router.get('/:id/parecer',             obterParecerFV)
// Envio para campo (Projeto Executivo → instalador, link sem login) — 2026-12-07.
router.get('/:id/campo/instaladores',              listarInstaladoresCampo)
router.get('/:id/campo/envios',                    listarEnviosCampo)
router.post('/:id/campo/envios',                   criarEnvioCampo)
router.post('/:id/campo/envios/:envioId/revogar',  revogarEnvioCampo)
router.get('/:id/cotacoes-material',                       listarCotacoesMaterial)
router.post('/:id/cotacoes-material',                      pedirCotacoesMaterial)
// 2027-01-02 — orçamento da loja em PDF/foto: lê (não grava), confirma e escolhe a loja do item.
router.post('/:id/cotacoes-material/escolha',              escolherLojaMaterial)
router.post('/:id/cotacoes-material/:cotacaoId/ler',       uploadDatasheet('arquivo', 'orçamento'), lerOrcamentoMaterial)
router.post('/:id/cotacoes-material/:cotacaoId/orcamento', confirmarOrcamentoMaterial)
router.post('/:id/cotacoes-material/:cotacaoId/revogar',   revogarCotacaoMaterial)
// P1-COT-KIT-01 — pedido de kit FV a distribuidor (antes do Executivo).
router.get('/:id/cotacoes-kit',                     listarCotacoesKit)
router.post('/:id/cotacoes-kit',                    pedirCotacoesKit)
router.post('/:id/cotacoes-kit/:cotacaoId/estado',  mudarEstadoCotacaoKit)
// Kit mais próximo nas tabelas de preço (P1-COT-LISTA-01)
router.get('/:id/kits-de-lista',         ...listaKit.buscar)
router.post('/:id/kits-de-lista/usar',   ...listaKit.usar)
// Resposta do distribuidor (P1-COT-RESP-01)
router.get('/:id/cotacoes-kit/respostas',                     ...respostaKit.listar)
router.get('/:id/cotacoes-kit/respostas/:rid/planilha',       ...respostaKit.planilha)
router.put('/:id/cotacoes-kit/respostas/:rid',                ...respostaKit.conferir)
router.post('/:id/cotacoes-kit/respostas/:rid/aprovar',       ...respostaKit.aprovar)
router.post('/:id/cotacoes-kit/respostas/:rid/rejeitar',      ...respostaKit.rejeitar)
router.post('/:id/cotacoes-kit/respostas/:rid/reabrir',       ...respostaKit.reabrir)
router.post('/:id/cotacoes-kit/respostas/:rid/substituir',    ...respostaKit.substituir)
router.post('/:id/cotacoes-kit/respostas/:rid/outro-kit',     ...respostaKit.outroKit)
router.post('/:id/cotacoes-kit/respostas/:rid/aplicar',       ...respostaKit.aplicar)
router.post('/:id/cotacoes-kit/:cotacaoId/link',              ...respostaKit.novoLink)
router.post('/:id/cotacoes-kit/:cotacaoId/anexo',             ...respostaKit.anexar)
router.post('/:id/cotacoes-kit/:cotacaoId/digitar',           ...respostaKit.digitar)
router.get('/:id/campo/ativos',                     listarAtivosCampo)
// POST de propósito: exige Engenharia (editar) no RBAC; cada exibição vai ao histórico.
router.post('/:id/campo/ativos/:ativoId/senha',     revelarSenhaCampo)
router.post('/:id/campo/ativos/:ativoId/divergencia', resolverDivergenciaCampo)
// Entrega (2026-12-08): execução da obra, comissionamento e As-Built.
router.get('/:id/entrega',                                  obterEntrega)
router.put('/:id/entrega/execucao',                         salvarExecucaoObra)
router.post('/:id/entrega/ativos/:ativoId/comissionar',     comissionarAtivoObra)
router.post('/:id/entrega/lista-obra/reabrir',              reabrirListaObra)
router.post('/:id/asbuilt/emitir',                          emitirAsBuilt)
router.get('/:id/asbuilt/pdf',                              pdfAsBuilt)
router.post('/:id/parecer/confirmar',  confirmarParecerFV)

// FV-DOM-047 — o FATO da conexão. Não altera Gate, Baseline nem projeto.status.
router.get('/:id/conexao',             obterConexaoFV)
router.put('/:id/conexao',             registrarConexaoFV)
router.delete('/:id/conexao',          removerConexaoFV)

router.post('/:id/governanca/congelar',    congelarProjetoFV)
router.post('/:id/governanca/revisao',      criarRevisaoProjetoFV)
router.put('/:id/governanca/status',        alterarStatusGovernanca)
router.get('/:id/governanca/divergencia',   detectarDivergenciaProjetoFV)

// ── S4.2: Comercial enterprise ──────────────────────────────────────────────
router.post('/:id/governanca/comercial/snapshot',   salvarComercialProjetoFV)
router.put('/:id/governanca/comercial/workflow',     atualizarWorkflowComercial)
router.post('/:id/governanca/comercial/assinatura',  registrarAssinaturaComercial)
router.post('/:id/governanca/comercial/aprovacao',   registrarAprovacaoComercial)
router.post('/:id/governanca/comercial/revisao',     criarRevisaoComercial)

// ── S4.3.1: Governança individual por cenário ───────────────────────────────
router.post('/:id/governanca/comercial/cenario/freeze',      congelarCenarioComercial)
router.put('/:id/governanca/comercial/cenario/workflow',      workflowCenarioComercial)
router.post('/:id/governanca/comercial/cenario/assinatura',   assinarCenarioComercial)
router.post('/:id/governanca/comercial/cenario/revisao',      revisaoCenarioComercial)

// ── S5: CRM operacional leve + comunicação auditável ────────────────────────
router.put('/:id/governanca/comercial/crm',           atualizarCrm)
router.post('/:id/governanca/comercial/comunicacao',  registrarComunicacao)
router.post('/:id/governanca/comercial/compartilhar', criarCompartilhamento)

// ── FV-API-001 · API canônica dos agregados (SOMENTE LEITURA) ───────────────
// Respondem direto por Cotacao/Orcamento/Baseline/Gate, sem adapters e sem
// tocar no subdocumento legado. Nenhuma rota existente foi alterada.
// `/orcamentos/vigente` vem antes de `/orcamentos` por clareza — os padrões têm
// contagens de segmento diferentes, então não há ambiguidade de roteamento.
// Leitura
router.get('/:id/cotacoes',                 listarCotacoes)
router.get('/:id/cotacoes/:cotacaoId',      obterCotacao)
// `/vigente` ANTES de `/:orcamentoId` — senao o parametro captura a palavra.
router.get('/:id/orcamentos/vigente',       obterOrcamentoVigente)
router.get('/:id/orcamentos',               listarOrcamentos)
router.get('/:id/orcamentos/:orcamentoId',  obterOrcamento)
router.get('/:id/baseline',                 obterBaseline)
router.get('/:id/gate',                     obterGate)
router.get('/:id/fases',                    listarFases)

// ── FV-API-002 · Escrita do fluxo comercial ─────────────────────────────────
// Cada rota delega a UMA operacao de dominio. A Baseline NAO tem rota de
// escrita: ela nasce exclusivamente de `/orcamentos/:id/aprovar` e e imutavel
// (M-2) — nao existe PUT, PATCH nem DELETE para ela.
router.post('/:id/cotacoes',                          criarCotacao)
router.post('/:id/orcamentos',                        criarOrcamento)
router.put('/:id/orcamentos/:orcamentoId',            atualizarOrcamento)
router.post('/:id/orcamentos/:orcamentoId/emitir',    emitirOrcamento)
router.post('/:id/orcamentos/:orcamentoId/aprovar',   aprovarOrcamento)
router.post('/:id/orcamentos/:orcamentoId/rejeitar',  rejeitarOrcamento)
router.post('/:id/orcamentos/:orcamentoId/cancelar',  cancelarOrcamento)

// ── CRUD existente (preservado) ─────────────────────────────────────────────
router.get('/',                    listarProjetosFV)
router.get('/enderecos',           listarEnderecosDoCliente)
// Fornecedores de material (cotação da lista do Executivo) — 2026-12-08.
router.get('/fornecedores',          listarFornecedores)
router.post('/fornecedores',         salvarFornecedor)
router.put('/fornecedores/:fid',     salvarFornecedor)
router.delete('/fornecedores/:fid',  desativarFornecedor)
router.post('/distribuidores',         salvarDistribuidor)
router.put('/distribuidores/:fid',     salvarDistribuidor)
router.delete('/distribuidores/:fid',  removerDistribuidor)
// Tabela de preços do distribuidor (P1-COT-LISTA-01) — da empresa, não de um projeto.
router.get('/listas-kit',                 ...listaKit.listar)
router.post('/listas-kit',                ...listaKit.importar)
router.put('/listas-kit/:lid/previa',     ...listaKit.previa)
router.post('/listas-kit/:lid/publicar',  ...listaKit.publicar)
router.post('/listas-kit/:lid/retirar',   ...listaKit.retirar)
router.get('/:id',                 buscarProjetoFV)
router.get('/:id/totais',          totaisProjetoFV)
router.get('/:id/telhado',         obterTelhado)
router.get('/cliente/:clienteId',  listarProjetosFVPorCliente)
router.post('/',                   criarProjetoFV)
router.post('/:id/telhado',        salvarTelhado)
router.post('/:id/unifilar/gerar', gerarUnifilarProjeto)
router.get('/:id/memorial-calculo', gerarMemorialCalculoProjeto)
router.get('/:id/documentos-tecnicos', listarDocumentosTecnicos)
router.get('/:id/documentos-tecnicos/:docId', obterDocumentoTecnico)
router.post('/:id/executivo/emitir', emitirProjetoExecutivo)
router.get('/:id/lista-material', listaMaterialProjeto)
router.put('/:id',                 atualizarProjetoFV)
router.patch('/:id',               atualizarProjetoFV)  // alias para consistência com EV
router.delete('/:id',              excluirProjetoFV)

// ── S8.4: Ciclo de vida ─────────────────────────────────────────────────────
router.post('/:id/duplicar',  duplicarProjetoFV)
router.post('/:id/ampliar',   ampliarProjetoFV)
router.post('/:id/arquivar',  arquivarProjetoFV)
router.post('/:id/restaurar', restaurarProjetoFV)
router.put('/:id/status',     alterarStatusCiclo)

// FV-DOM-012 — contrato financeiro V1. POST porque executa o motor; não grava.
router.post('/:id/financeiro/calcular', calcularFinanceiro)

export default router
