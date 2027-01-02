/**
 * agregadosFvApi.js — cliente da API canônica dos agregados FV — FV-API-001.
 *
 * Todos os endpoints abaixo respondem DIRETO pelos agregados do Core, sem
 * adapters e sem o subdocumento legado. Não há mais endpoint pendente: a lacuna
 * que a FV-UX-010 precisou declarar foi fechada nesta sprint.
 */

import { apiFetch } from '../../services/http'

async function obterJson(url, contexto) {
  return enviar(url, { method: 'GET', cache: 'no-store' }, contexto)
}

/**
 * Requisição à API canônica.
 *
 * Erros de DOMÍNIO vêm com `codigo` e mensagem do servidor — a UI os repassa ao
 * usuário sem reinterpretar. Nenhuma regra é recalculada no cliente.
 */
async function enviar(url, init, contexto) {
  const r = await apiFetch(url, {
    ...init,
    headers: init.body ? { 'Content-Type': 'application/json' } : undefined,
  })
  const corpo = await r.json().catch(() => null)
  if (!r.ok) {
    // Duas convenções coexistem: os endpoints canônicos respondem `erro`; os
    // anteriores (beneficiárias, S8.7) respondem `mensagem`. Perder o segundo
    // caso trocaria "Soma ultrapassaria 100%" por um "400" mudo.
    const erro = new Error(corpo?.erro || corpo?.mensagem || `${contexto}: ${r.status}`)
    erro.status = r.status
    erro.codigo = corpo?.codigo ?? null
    erro.erros = corpo?.erros ?? null
    erro.pendencias = corpo?.pendencias ?? null
    erro.conflitos = corpo?.conflitos ?? null
    throw erro
  }
  return corpo
}

const json = (dados) => JSON.stringify(dados)

const base = (projetoId) => `/api/projetos-fv/${projetoId}`

/** Projeto FV. `orcamento_vigente` continua na resposta, mas não é lido aqui. */
export function buscarProjeto(projetoId) {
  return obterJson(base(projetoId), 'buscarProjeto')
}

export function listarProjetos() {
  // Só os campos da lista (2026-12-26): o documento inteiro de cada projeto
  // pesava ~4 MB e levava dados pessoais do cliente que a lista não mostra.
  return obterJson('/api/projetos-fv?resumo=1', 'listarProjetos')
}

/**
 * Grava UMA etapa do agregado `ProjetoFV` — FV-UX-018.
 *
 * `PUT /api/projetos-fv/:id/etapa` já existia e é a operação de escrita do
 * agregado: lista fechada de etapas, whitelist de campos por etapa, escopo de
 * organização pelo token (M-4) e guard de congelamento (409 `PROJETO_CONGELADO`).
 * Nenhuma rota nova foi criada — a lacuna da FV-OPS-001 era de TELA, não de API.
 *
 * O servidor decide tudo: o cliente só transporta `{ etapa, dados }`.
 */
export function salvarEtapaProjeto(projetoId, etapa, dados) {
  return enviar(`${base(projetoId)}/etapa`,
    { method: 'PUT', body: json({ etapa, dados }) }, `salvarEtapa:${etapa}`)
}

/**
 * Conta de energia DESTE projeto (2026-12-22) — `POST /api/projetos-fv/:id/conta`.
 *
 * `dados` é o corpo de `/api/fatura/extrair` (a mesma leitura de Clientes).
 * `conflitos`: 'perguntar' (padrão: 409 CONTA_CONFLITO com `erro.conflitos`,
 * nada gravado), 'manter' (só o vazio) ou 'substituir' (confirmado).
 */
export function anexarContaProjeto(projetoId, { dados, arquivo_nome = null, conflitos = 'perguntar' }) {
  return enviar(`${base(projetoId)}/conta`,
    { method: 'POST', body: json({ dados, arquivo_nome, conflitos }) }, 'anexarConta')
}

/**
 * Cria um Projeto FV — FV-UX-014.
 *
 * `POST /api/projetos-fv` já existia (é o mesmo endpoint que o wizard usa). O
 * tenant é carimbado no servidor a partir do JWT; o cliente não o envia.
 * Exige `clienteId` e `nome` — a validação é do controller, não daqui.
 */
export function criarProjeto(dados) {
  return enviar('/api/projetos-fv', { method: 'POST', body: json(dados) }, 'criarProjeto')
}

/** Endereços/UCs já usados pelo cliente em projetos anteriores (um por UC). */
export function listarEnderecosDoCliente(clienteId) {
  return obterJson(`/api/projetos-fv/enderecos?clienteId=${encodeURIComponent(clienteId)}`, 'listarEnderecosDoCliente')
}

/**
 * Catálogo canônico de equipamentos — FV-UX-019.
 *
 * `GET /api/equipamentos/engenharia` é a API oficial do catálogo desde a S8.1:
 * já filtra por tipo, já exclui o que está bloqueado para projeto
 * (`utilizavel_em_projeto`). Com `resumo=1` devolve só os campos que estas telas
 * leem; tela nova que precise de outro campo o acrescenta em `CAMPOS_ENGENHARIA`.
 * Nenhum endpoint novo — e nenhuma especificação é copiada para outro lugar.
 *
 * @param {'modulo'|'inversor'} tipo
 */
/**
 * Catálogo por tipo, com cache curto em memória. A página Equipamentos reúne
 * seções que pedem o MESMO catálogo ao montar; sem isto eram 4 requisições
 * iguais. 60 s basta para a página e não esconde um cadastro novo por muito
 * tempo. Falha não fica em cache.
 */
const CATALOGO_TTL_MS = 60_000
const _cacheCatalogo = new Map()

export function listarCatalogo(tipo) {
  const agora = Date.now()
  const hit = _cacheCatalogo.get(tipo)
  if (hit && agora - hit.em < CATALOGO_TTL_MS) return hit.promessa
  const promessa = obterJson(`/api/equipamentos/engenharia?tipo=${encodeURIComponent(tipo)}&resumo=1`, 'listarCatalogo')
  promessa.catch(() => { if (_cacheCatalogo.get(tipo)?.promessa === promessa) _cacheCatalogo.delete(tipo) })
  _cacheCatalogo.set(tipo, { promessa, em: agora })
  return promessa
}

/**
 * Executa o motor de dimensionamento existente — FV-UX-020.
 *
 * `POST /api/dimensionamento/calcular` roda `dimensionarFV`, que é stateless e
 * NÃO persiste: a gravação continua sendo `PUT /:id/etapa`. Nenhuma fórmula de
 * dimensionamento existe do lado do cliente.
 *
 * ── Atenção ao que vem junto ─────────────────────────────────────────────────
 * A resposta traz também `payback_anos`, `vpl_r`, `tir_aa`, `economia_*` e
 * `custo_total_r`, calculados pelo motor ANTIGO com defaults próprios de tarifa,
 * custo por kWp, inflação e taxa. A FV-DOM-015E auditou esse bloco e o manteve
 * onde estava. Ele NÃO entra no fluxo canônico: o financeiro é o contrato V1.
 */
export function calcularDimensionamento(dados) {
  return enviar('/api/dimensionamento/calcular',
    { method: 'POST', body: json(dados) }, 'calcularDimensionamento')
}

/**
 * Irradiância do local — Sprint B.
 *
 * `GET /api/irradiancia/local` já existia e já é servido: consulta a NASA POWER
 * por latitude/longitude (`utils/nasaPowerAPI.js`) e, quando ela não responde,
 * devolve o padrão com `fonte: 'padrão'`. Nenhuma rota nova foi criada aqui — a
 * UX nova apenas passou a consumir o que o wizard antigo (`E4Irradiancia.jsx`)
 * já consumia e que a migração havia deixado para trás.
 *
 * Resposta: `{ sucesso, hsp_dia, hsp_anual, latitude, longitude, fonte, kt_medio?, mensagem? }`.
 * `fonte` é `'nasa-power'` ou `'padrão'` — o cliente NÃO reinterpreta: exibe o
 * que o servidor declarou.
 */
export function consultarIrradiancia({ latitude, longitude, fonte = null, uf = null }) {
  // 2026-11-30: `fonte: 'inpe'` (+ `uf`) consulta o Atlas INPE/LABREN; sem fonte, NASA.
  const q = new URLSearchParams({ latitude: String(latitude), longitude: String(longitude) })
  if (fonte) q.set('fonte', fonte)
  if (uf) q.set('uf', uf)
  return enviar(`/api/irradiancia/local?${q}`, { method: 'GET' }, 'consultarIrradiancia')
}

/**
 * Validação elétrica canônica — FV-UX-026.
 *
 * `POST /api/engenharia/compatibilidade-eletrica` é o adapter do contrato
 * consolidado na FV-DOM-025: correntes contra os limites do inversor, Voc a Tmin, Vmpp na
 * condição quente, coeficiente em %/°C convertido na fronteira, NOCT 44.
 *
 * Stateless — não persiste. Voc, Vmpp e Isc são grandezas POR MPPT, então a
 * tela chama uma vez por MPPT. Nenhum cálculo elétrico existe no cliente.
 */
export function validarCompatibilidadeEletrica(corpo) {
  return enviar('/api/engenharia/compatibilidade-eletrica',
    { method: 'POST', body: json(corpo) }, 'validarCompatibilidadeEletrica')
}

/** Clientes da organização — necessários para vincular o projeto na criação. */
export function listarClientes() {
  return obterJson('/api/clientes', 'listarClientes')
}

/** Todas as cotações do projeto (agregado `Cotacao`). */
export function listarCotacoes(projetoId) {
  return obterJson(`${base(projetoId)}/cotacoes`, 'listarCotacoes')
}

/** Todos os orçamentos do projeto (agregado `Orcamento`, N por projeto). */
export function listarOrcamentos(projetoId) {
  return obterJson(`${base(projetoId)}/orcamentos`, 'listarOrcamentos')
}

/** Orçamento vigente: o aprovado manda; senão o mais recente em elaboração. */
export function obterOrcamentoVigente(projetoId) {
  return obterJson(`${base(projetoId)}/orcamentos/vigente`, 'obterOrcamentoVigente')
}

/** Baseline congelada + verificação de integridade feita no servidor. */
export function obterBaseline(projetoId) {
  return obterJson(`${base(projetoId)}/baseline`, 'obterBaseline')
}

/** Decisão AUTORITATIVA do Gate por fase da bifurcação. */
export function obterGate(projetoId) {
  return obterJson(`${base(projetoId)}/gate`, 'obterGate')
}

/**
 * Memorial de cálculo — o MESMO modelo elétrico que o unifilar desenha, passo a
 * passo. Só leitura: o servidor monta, a tela só mostra.
 */
export function obterMemorialCalculo(projetoId) {
  return obterJson(`${base(projetoId)}/memorial-calculo`, 'obterMemorialCalculo')
}

/** Memorial descritivo de GD no modelo da Cosern, preenchido com a folha de homologação. */
export function obterMemorialDescritivo(projetoId) {
  return obterJson(`${base(projetoId)}/homologacao/memorial-descritivo`, 'obterMemorialDescritivo')
}

/**
 * Lista de material elétrico do unifilar, casada com o Catálogo Mestre
 * (o mesmo do EV). Item sem material → `material: null` (a tela oferece cadastrar).
 */
export function obterListaMaterial(projetoId) {
  return obterJson(`${base(projetoId)}/lista-material`, 'obterListaMaterial')
}

/** Cadastra no Catálogo Mestre um item da lista (categoria + especificações do template). */
export function cadastrarMaterialDaLista(item, preco) {
  const valor = preco === '' || preco === null || preco === undefined ? undefined : Number(String(preco).replace(',', '.'))
  return enviar('/api/materiais', { method: 'POST', body: json({
    descricao: item.descricao, categoria: item.categoria, unidade: item.unidade,
    especificacoes: item.especificacoes, aliases: [item.descricao],
    ...(valor !== undefined && Number.isFinite(valor) ? { precoReferencia: { valor } } : {}),
  }) }, 'cadastrarMaterialDaLista')
}

/** Unifilar + memorial congelados nos marcos (lista sem o conteúdo pesado). */
export function listarDocumentosTecnicos(projetoId) {
  return obterJson(`${base(projetoId)}/documentos-tecnicos`, 'listarDocumentosTecnicos')
}

export function obterDocumentoTecnico(projetoId, docId) {
  return obterJson(`${base(projetoId)}/documentos-tecnicos/${docId}`, 'obterDocumentoTecnico')
}

/** Envio para campo: instaladores (cargo Instalador), envios, criar e revogar. */
export function listarInstaladoresCampo(projetoId) {
  return obterJson(`${base(projetoId)}/campo/instaladores`, 'listarInstaladoresCampo')
}
// ─── Cotação de material com fornecedores (2026-12-08) ───
export function listarFornecedores() {
  return obterJson('/api/projetos-fv/fornecedores', 'listarFornecedores')
}
export function salvarFornecedor(dados, id = null) {
  return enviar(`/api/projetos-fv/fornecedores${id ? `/${id}` : ''}`, { method: id ? 'PUT' : 'POST', body: json(dados) }, 'salvarFornecedor')
}
export function desativarFornecedor(id) {
  return enviar(`/api/projetos-fv/fornecedores/${id}`, { method: 'DELETE' }, 'desativarFornecedor')
}
export function listarCotacoesMaterial(projetoId) {
  return obterJson(`${base(projetoId)}/cotacoes-material`, 'listarCotacoesMaterial')
}
export function pedirCotacoesMaterial(projetoId, corpo) {
  return enviar(`${base(projetoId)}/cotacoes-material`, { method: 'POST', body: json(corpo) }, 'pedirCotacoesMaterial')
}
/** Orçamento da loja (PDF ou foto): lê e sugere; não grava. */
export async function lerOrcamentoMaterial(projetoId, cotacaoId, arquivo) {
  const fd = new FormData()
  fd.append('arquivo', arquivo)
  const r = await apiFetch(`${base(projetoId)}/cotacoes-material/${cotacaoId}/ler`, { method: 'POST', body: fd })
  const corpo = await r.json().catch(() => null)
  if (!r.ok) throw new Error(corpo?.erro || `Não consegui ler o arquivo (${r.status}).`)
  return corpo
}
export function confirmarOrcamentoMaterial(projetoId, cotacaoId, corpo) {
  return enviar(`${base(projetoId)}/cotacoes-material/${cotacaoId}/orcamento`, { method: 'POST', body: json(corpo) }, 'confirmarOrcamentoMaterial')
}
/** `cotacaoId` null = voltar ao mais barato. */
export function escolherLojaMaterial(projetoId, itemId, cotacaoId) {
  return enviar(`${base(projetoId)}/cotacoes-material/escolha`, { method: 'POST', body: json({ item_id: itemId, cotacao_id: cotacaoId }) }, 'escolherLojaMaterial')
}
export function revogarCotacaoMaterial(projetoId, cotacaoId) {
  return enviar(`${base(projetoId)}/cotacoes-material/${cotacaoId}/revogar`, { method: 'POST' }, 'revogarCotacaoMaterial')
}

// ─── Cotação de kit FV com distribuidor (P1-COT-KIT-01) ───
export function listarCotacoesKit(projetoId) {
  return obterJson(`${base(projetoId)}/cotacoes-kit`, 'listarCotacoesKit')
}
export function pedirCotacoesKit(projetoId, corpo) {
  return enviar(`${base(projetoId)}/cotacoes-kit`, { method: 'POST', body: json(corpo) }, 'pedirCotacoesKit')
}
export function mudarEstadoCotacaoKit(projetoId, cotacaoId, estado) {
  return enviar(`${base(projetoId)}/cotacoes-kit/${cotacaoId}/estado`, { method: 'POST', body: json({ estado }) }, 'mudarEstadoCotacaoKit')
}
// ─── Resposta do distribuidor (P1-COT-RESP-01) ───
const baseKit = (projetoId) => `${base(projetoId)}/cotacoes-kit`
export function listarRespostasKit(projetoId) { return obterJson(`${baseKit(projetoId)}/respostas`, 'listarRespostasKit') }
export function novoLinkKit(projetoId, cotacaoId) { return enviar(`${baseKit(projetoId)}/${cotacaoId}/link`, { method: 'POST' }, 'novoLinkKit') }
export function digitarRespostaKit(projetoId, cotacaoId, chave) { return enviar(`${baseKit(projetoId)}/${cotacaoId}/digitar`, { method: 'POST', body: json({ chave }) }, 'digitarRespostaKit') }
export function planilhaDaRespostaKit(projetoId, id) { return obterJson(`${baseKit(projetoId)}/respostas/${id}/planilha`, 'planilhaDaRespostaKit') }
export async function anexarRespostaKit(projetoId, cotacaoId, arquivo) {
  const fd = new FormData(); fd.append('arquivo', arquivo)
  return lerOuErro(await apiFetch(`${baseKit(projetoId)}/${cotacaoId}/anexo`, { method: 'POST', body: fd }))
}
/** acao: salvar | aprovar | rejeitar | reabrir | outro-kit | aplicar. O erro leva o corpo: o servidor diz o que precisa de confirmação. */
export async function acaoNaRespostaKit(projetoId, id, acao, corpo = {}) {
  const salvar = acao === 'salvar'
  return lerOuErro(await apiFetch(`${baseKit(projetoId)}/respostas/${id}${salvar ? '' : `/${acao}`}`, { method: salvar ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: json(corpo) }))
}
// ─── Tabela de preços do distribuidor (P1-COT-LISTA-01) ───
const baseLista = '/api/projetos-fv/listas-kit'
export function listarListasKit() { return obterJson(baseLista, 'listarListasKit') }
export async function importarListaKit({ distribuidor_id, escopo, arquivo }) {
  const fd = new FormData(); fd.append('distribuidor_id', distribuidor_id); fd.append('escopo', escopo); fd.append('arquivo', arquivo)
  return lerOuErro(await apiFetch(baseLista, { method: 'POST', body: fd }))
}
const comCorpo = async (url, method, corpo) => lerOuErro(await apiFetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: json(corpo) }))
export function previaListaKit(id, corpo) { return comCorpo(`${baseLista}/${id}/previa`, 'PUT', corpo) }
export function publicarListaKit(id, sem_erros) { return comCorpo(`${baseLista}/${id}/publicar`, 'POST', { sem_erros }) }
export function retirarListaKit(id) { return comCorpo(`${baseLista}/${id}/retirar`, 'POST', {}) }
/** Filtro vazio = qualquer. */
export function buscarKitsDeLista(projetoId, filtros) {
  const q = new URLSearchParams(Object.entries(filtros).filter(([, v]) => v !== '' && v !== null && v !== undefined))
  return obterJson(`${base(projetoId)}/kits-de-lista?${q}`, 'buscarKitsDeLista')
}
export function usarKitDeLista(projetoId, kit) { return comCorpo(`${base(projetoId)}/kits-de-lista/usar`, 'POST', kit) }
async function lerOuErro(r) {
  const corpo = await r.json().catch(() => null)
  if (!r.ok) throw Object.assign(new Error(corpo?.erro || `Não foi possível concluir (${r.status}).`), { corpo })
  return corpo
}
export function salvarDistribuidorKit(dados, id = null) {
  return enviar(`/api/projetos-fv/distribuidores${id ? `/${id}` : ''}`, { method: id ? 'PUT' : 'POST', body: json(dados) }, 'salvarDistribuidorKit')
}
export function removerDistribuidorKit(id) {
  return enviar(`/api/projetos-fv/distribuidores/${id}`, { method: 'DELETE' }, 'removerDistribuidorKit')
}

export function listarEnviosCampo(projetoId) {
  return obterJson(`${base(projetoId)}/campo/envios`, 'listarEnviosCampo')
}
export function criarEnvioCampo(projetoId, corpo) {
  return enviar(`${base(projetoId)}/campo/envios`, { method: 'POST', body: json(corpo) }, 'criarEnvioCampo')
}
export function revogarEnvioCampo(projetoId, envioId) {
  return enviar(`${base(projetoId)}/campo/envios/${envioId}/revogar`, { method: 'POST' }, 'revogarEnvioCampo')
}

/** O que o instalador registrou em campo (série, datalogger; senha só "definida"). */
export function listarAtivosCampo(projetoId) {
  return obterJson(`${base(projetoId)}/campo/ativos`, 'listarAtivosCampo')
}

/** Fecha o alerta de etiqueta diferente: 'projeto_corrigido' | 'etiqueta_errada'. */
export function resolverDivergenciaCampo(projetoId, ativoId, solucao) {
  return enviar(`${base(projetoId)}/campo/ativos/${ativoId}/divergencia`, { method: 'POST', body: json({ solucao }) }, 'resolverDivergenciaCampo')
}

/** Senha do datalogger — exige Engenharia; cada exibição fica registrada. */
export function revelarSenhaCampo(projetoId, ativoId) {
  return enviar(`${base(projetoId)}/campo/ativos/${ativoId}/senha`, { method: 'POST' }, 'revelarSenhaCampo')
}

/** Emite o Projeto Executivo: congela unifilar + memorial (Rev 00, 01…). */
export function emitirProjetoExecutivo(projetoId) {
  return enviar(`${base(projetoId)}/executivo/emitir`, { method: 'POST' }, 'emitirProjetoExecutivo')
}

/** Entrega (2026-12-08): execução da obra, comissionamento e As-Built. */
export function obterEntrega(projetoId) {
  return obterJson(`${base(projetoId)}/entrega`, 'obterEntrega')
}
export function salvarExecucaoObra(projetoId, corpo) {
  return enviar(`${base(projetoId)}/entrega/execucao`, { method: 'PUT', body: json(corpo) }, 'salvarExecucaoObra')
}
export function comissionarAtivoObra(projetoId, ativoId, corpo) {
  return enviar(`${base(projetoId)}/entrega/ativos/${ativoId}/comissionar`, { method: 'POST', body: json(corpo) }, 'comissionarAtivoObra')
}
export function reabrirListaObra(projetoId, motivo) {
  return enviar(`${base(projetoId)}/entrega/lista-obra/reabrir`, { method: 'POST', body: json({ motivo }) }, 'reabrirListaObra')
}
export function emitirAsBuilt(projetoId) {
  return enviar(`${base(projetoId)}/asbuilt/emitir`, { method: 'POST' }, 'emitirAsBuilt')
}

/** Estado das fases paralelas Engenharia ∥ Homologação. */
export function listarFases(projetoId) {
  return obterJson(`${base(projetoId)}/fases`, 'listarFases')
}

// ── Beneficiárias — FV-UX-015 ───────────────────────────────────────────────
// Agregado `UnidadeBeneficiaria` com API pronta desde a S8.7. A regra de rateio
// (soma <= 100%, modalidades GD) é do servidor — nada é validado aqui.

/** Beneficiárias + rateio consolidado + modalidades aceitas. */
export function obterResumoBeneficiarias(projetoId) {
  return obterJson(`${base(projetoId)}/beneficiarias/resumo`, 'obterResumoBeneficiarias')
}

export function criarBeneficiaria(projetoId, dados) {
  return enviar(`${base(projetoId)}/beneficiarias`, { method: 'POST', body: json(dados) }, 'criarBeneficiaria')
}

export function atualizarBeneficiaria(projetoId, beneficiariaId, dados) {
  return enviar(`${base(projetoId)}/beneficiarias/${beneficiariaId}`, { method: 'PUT', body: json(dados) }, 'atualizarBeneficiaria')
}

export function removerBeneficiaria(projetoId, beneficiariaId) {
  return enviar(`${base(projetoId)}/beneficiarias/${beneficiariaId}`, { method: 'DELETE' }, 'removerBeneficiaria')
}

/** Importa em lote. `substituir` zera as existentes antes de inserir. */
export function importarBeneficiariasLote(projetoId, beneficiarias, substituir = false) {
  return enviar(`${base(projetoId)}/beneficiarias/lote`,
    { method: 'POST', body: json({ beneficiarias, substituir }) }, 'importarBeneficiariasLote')
}

/** Preview da validação de rateio — não persiste nada. */
export function validarRateioBeneficiarias(projetoId, beneficiarias) {
  return enviar(`${base(projetoId)}/beneficiarias/validar-rateio`,
    { method: 'POST', body: json({ beneficiarias }) }, 'validarRateioBeneficiarias')
}

// ── Unifilar — FV-UX-016 ────────────────────────────────────────────────────
// Endpoint canônico da FV-DOM-007B. Nenhum endpoint novo foi criado aqui.

/**
 * Gera o unifilar do projeto pelo motor canônico.
 *
 * É POST porque a rota é POST, não porque grava algo: o domínio não persiste
 * (INV-58) — o SVG é derivado dos dados do projeto a cada chamada. Por isso
 * chamar ao abrir a etapa é seguro e não produz efeito colateral.
 *
 * Devolve `{ svg, origem, proveniencia, lacunas, especificacoes }`. O cliente
 * usa esses campos como vieram: não recalcula nem reinterpreta nenhum deles.
 */
export function gerarUnifilar(projetoId, opcoes = null) {
  // Corpo só para trocar a proteção CC (grava a opção no projeto e desenha com ela).
  // Corpo só com as opções pedidas: proteção CC e/ou distância CA (null apaga).
  const corpo = {}
  if (opcoes?.protecao_cc) corpo.protecao_cc = opcoes.protecao_cc
  if (opcoes && Object.prototype.hasOwnProperty.call(opcoes, 'distancia_ca_m')) corpo.distancia_ca_m = opcoes.distancia_ca_m
  const init = Object.keys(corpo).length ? { method: 'POST', body: json(corpo) } : { method: 'POST' }
  return enviar(`${base(projetoId)}/unifilar/gerar`, init, 'gerarUnifilar')
}

// ── Financeiro — FV-UX-017 ──────────────────────────────────────────────────
// Endpoint canônico do contrato V1 (FV-DOM-012). Nenhum endpoint novo.

/**
 * Executa o contrato financeiro V1 para o projeto.
 *
 * POST porque a rota é POST — o domínio NÃO persiste (INV-58): o resultado é
 * derivado do projeto e do orçamento vigente a cada chamada. O servidor ignora
 * o corpo por completo: totais, payback ou VPL enviados pelo cliente não entram
 * no cálculo.
 *
 * Devolve `{ payback, payback_descontado, vpl, tir, economia, premissas,
 * proveniencia, lacunas, contrato_versao, premissas_versao }`. O cliente
 * apresenta esses campos como vieram — nenhum é recalculado aqui.
 */
export function calcularFinanceiro(projetoId) {
  return enviar(`${base(projetoId)}/financeiro/calcular`,
    { method: 'POST', body: json({}) }, 'calcularFinanceiro')
}

/** Topologia, quando `instalacao_ref` está preenchido. */
export function buscarInstalacao(instalacaoId) {
  return obterJson(`/api/instalacoes/${instalacaoId}`, 'buscarInstalacao')
}

// ── Escrita — FV-API-002 ────────────────────────────────────────────────────
// Cada função corresponde a UMA operação do domínio. Nenhuma decide nada: a
// validação de estado, unicidade e congelamento acontece no servidor.

/** Cria uma cotação. O domínio permite N por projeto. */
export function criarCotacao(projetoId, dados) {
  return enviar(`${base(projetoId)}/cotacoes`, { method: 'POST', body: json(dados) }, 'criarCotacao')
}

export function obterCotacao(projetoId, cotacaoId) {
  return obterJson(`${base(projetoId)}/cotacoes/${cotacaoId}`, 'obterCotacao')
}

/** Cria um orçamento a partir de uma cotação — é aqui que a cotação é "escolhida". */
export function criarOrcamento(projetoId, dados) {
  return enviar(`${base(projetoId)}/orcamentos`, { method: 'POST', body: json(dados) }, 'criarOrcamento')
}

export function obterOrcamento(projetoId, orcamentoId) {
  return obterJson(`${base(projetoId)}/orcamentos/${orcamentoId}`, 'obterOrcamento')
}

/** Edita o conteúdo. O servidor recusa a partir de EMITIDO (409). */
export function atualizarOrcamento(projetoId, orcamentoId, dados) {
  return enviar(`${base(projetoId)}/orcamentos/${orcamentoId}`, { method: 'PUT', body: json(dados) }, 'atualizarOrcamento')
}

const acao = (nome) => (projetoId, orcamentoId, corpo = {}) =>
  enviar(`${base(projetoId)}/orcamentos/${orcamentoId}/${nome}`, { method: 'POST', body: json(corpo) }, nome)

export const emitirOrcamento   = acao('emitir')
/** Aprovar congela o orçamento e gera a Baseline — tudo no servidor. */
export const aprovarOrcamento  = acao('aprovar')
export const rejeitarOrcamento = acao('rejeitar')
export const cancelarOrcamento = acao('cancelar')

// ─── FV-DOM-032 · Opções concorrentes da mesma proposta ──────────────────────
//
// Cada opção é um ProjetoFV completo; o vínculo é `proposta_grupo_id`. O cliente
// só transporta — quem decide numeração, herança e aceite é o servidor.

/** Opções irmãs do grupo de proposta, na ordem. Sem grupo → lista vazia. */
// 2026-12-05: cabeçalho, Situação e Proposta pedem as opções ao mesmo tempo;
// a rota é lenta (~2 s) e, em rajada, voltava 502. Chamadas simultâneas do
// mesmo projeto compartilham UMA requisição (nada fica em cache depois dela).
const opcoesEmVoo = new Map()
export function listarOpcoes(projetoId) {
  const chave = String(projetoId)
  if (opcoesEmVoo.has(chave)) return opcoesEmVoo.get(chave)
  const p = enviar(`${base(projetoId)}/opcoes`, {}, 'listarOpcoes')
    .finally(() => opcoesEmVoo.delete(chave))
  opcoesEmVoo.set(chave, p)
  return p
}

/**
 * Detalhe (orçamento, Baseline, Gate, kit) de VÁRIAS propostas numa chamada:
 * `{ grupos: { [proposta_grupo_id]: <mesmo formato de listarOpcoes> } }`.
 */
export function listarOpcoesLote(grupos) {
  const ids = [...new Set((grupos ?? []).map(String))]
  if (ids.length === 0) return Promise.resolve({ grupos: {} })
  return obterJson(`/api/projetos-fv/opcoes-lote?grupos=${ids.map(encodeURIComponent).join(',')}`, 'listarOpcoesLote')
}

/**
 * Projeto de opção única com orçamento → "Opção 01" de um grupo, sem criar
 * irmã (2026-12-05). Idempotente; 409 SEM_ORCAMENTO se não há orçamento.
 */
export function garantirGrupoDaOpcao(projetoId) {
  return enviar(`${base(projetoId)}/opcoes/grupo`, { method: 'POST', body: json({}) }, 'garantirGrupoDaOpcao')
}

/** Cria uma opção irmã. A primeira chamada converte a origem em "Opção 01". */
export function criarOpcao(projetoId, rotulo = null) {
  return enviar(`${base(projetoId)}/opcoes`,
    { method: 'POST', body: json(rotulo ? { rotulo } : {}) }, 'criarOpcao')
}

/**
 * Aceita ESTA opção da proposta — ato separado da aprovação do orçamento.
 * Recusa com 409 `PROPOSTA_JA_ACEITA` se o grupo já tiver uma aceita.
 */
export function aceitarOpcao(projetoId, motivo = null) {
  return enviar(`${base(projetoId)}/proposta/aceitar`,
    { method: 'POST', body: json(motivo ? { motivo } : {}) }, 'aceitarOpcao')
}

/** Desfaz o aceite: o anterior vai para o histórico e outra opção pode ser aceita. */
export function cancelarAceite(projetoId, motivo = null) {
  return enviar(`${base(projetoId)}/proposta/cancelar-aceite`,
    { method: 'POST', body: json(motivo ? { motivo } : {}) }, 'cancelarAceite')
}

// ─── FV-UX-034 · Homologação da opção aceita ─────────────────────────────────
//
// A API de homologação já existia inteira; a nova UX não expunha nada dela —
// a tela mostrava só o estado do Gate. O cliente aqui só transporta: quem
// decide se a fase está liberada é `BaselineService.exigirGate` no servidor,
// que responde 409 com o motivo (`SEM_BASELINE`, `PROPOSTA_SEM_ACEITE`,
// `OPCAO_NAO_ESCOLHIDA`).

/** Estado da homologação do projeto — consulta, liberada mesmo para a não escolhida. */
export function obterStatusHomologacao(projetoId) {
  return enviar(`${base(projetoId)}/homologacao/status`, {}, 'statusHomologacao')
}

/** Checklist de documentos — consulta. */
export function obterChecklistHomologacao(projetoId) {
  return enviar(`${base(projetoId)}/homologacao/checklist`, {}, 'checklistHomologacao')
}

/** Avança o estado da homologação. Passa pelo Gate no servidor. */
export function atualizarStatusHomologacao(projetoId, status) {
  return enviar(`${base(projetoId)}/homologacao/status`,
    { method: 'PATCH', body: json({ status }) }, 'atualizarStatusHomologacao')
}

/** Marca documentos do checklist. Passa pelo Gate no servidor. */
export function atualizarChecklistHomologacao(projetoId, documentos) {
  return enviar(`${base(projetoId)}/homologacao/checklist`,
    { method: 'PATCH', body: json({ documentos }) }, 'atualizarChecklistHomologacao')
}

/**
 * Gera um documento de homologação (`memorial` | `carta` | `art`).
 * O corpo é montado por quem chama a partir do projeto já carregado — nenhum
 * dado é derivado aqui.
 */
export function gerarDocumentoHomologacao(projetoId, tipo, corpo) {
  return enviar(`${base(projetoId)}/homologacao/${tipo}`,
    { method: 'POST', body: json(corpo) }, `documentoHomologacao:${tipo}`)
}

// ─── FV-UX-035 · Envio da proposta ao cliente ────────────────────────────────
//
// O envio é do GRUPO: um link com todas as opções. Depois dele — e só depois —
// o aceite é possível, tanto pelo cliente na página pública quanto pelo
// operador aqui dentro. Quem decide é o domínio no servidor; estas funções
// apenas transportam.

/** Disponibiliza a proposta ao cliente e devolve o link público. */
export function enviarProposta(projetoId, dados = {}) {
  return enviar(`${base(projetoId)}/proposta/enviar`,
    { method: 'POST', body: json(dados) }, 'enviarProposta')
}

/** Registra por onde o link chegou ao cliente: whatsapp|email|link|impresso|pessoalmente. */
export function registrarCanalDaProposta(projetoId, canal, observacao = null) {
  return enviar(`${base(projetoId)}/proposta/canal`,
    { method: 'POST', body: json({ canal, ...(observacao ? { observacao } : {}) }) }, 'registrarCanalDaProposta')
}

/** Estado do envio: se já foi, se está vigente, o link e o tracking de acesso. */
export function obterEnvioDaProposta(projetoId) {
  return enviar(`${base(projetoId)}/proposta/envio`, {}, 'envioDaProposta')
}

// ─── 2026-12-01 · Trilhas depois do aceite ───────────────────────────────────
/** `{ liberado, motivo, trilhas: [{ chave, rotulo, bloco, passos: [...] }] }`. */
export function obterTrilhas(projetoId) {
  return enviar(`${base(projetoId)}/trilhas`, {}, 'obterTrilhas')
}

// ─── 2026-12-02 · Livro caixa da opção aceita ────────────────────────────────
const postCaixa = (projetoId, caminho, corpo, nome) => enviar(`${base(projetoId)}/caixa${caminho}`,
  { method: 'POST', body: json(corpo ?? {}) }, nome)
/** `{ liberado, lancamentos[], resumo, quitacoes[], tem_previsto, categorias }`. */
export const obterCaixa = (projetoId) => enviar(`${base(projetoId)}/caixa`, {}, 'obterCaixa')
export const gerarPrevistoCaixa = (projetoId) => postCaixa(projetoId, '/gerar-previsto', {}, 'gerarPrevistoCaixa')
export const criarLancamentoCaixa = (projetoId, dados) => postCaixa(projetoId, '', dados, 'criarLancamentoCaixa')
export const realizarLancamentoCaixa = (projetoId, lid, dados) => postCaixa(projetoId, `/${lid}/realizar`, dados, 'realizarLancamentoCaixa')
export const estornarLancamentoCaixa = (projetoId, lid, motivo) => postCaixa(projetoId, `/${lid}/estornar`, { motivo }, 'estornarLancamentoCaixa')
export const pedirQuitacaoCaixa = (projetoId, dados) => postCaixa(projetoId, '/quitacao', dados, 'pedirQuitacaoCaixa')
export const decidirQuitacaoCaixa = (projetoId, qid, aprovar, motivo = null) =>
  postCaixa(projetoId, `/quitacao/${qid}/${aprovar ? 'aprovar' : 'rejeitar'}`, motivo ? { motivo } : {}, 'decidirQuitacaoCaixa')

// ─── 2026-12-05 · Folha de homologação (campos na ordem do portal) ──────────
/** `{ motivo, motivo_sugerido, blocos[], faltando[], dados, motivos, modalidades, ramal_tipos, ramal_isolacoes }`. */
export const obterFolhaHomologacao = (projetoId) => enviar(`${base(projetoId)}/homologacao/folha`, {}, 'obterFolhaHomologacao')
/** Mescla `dados` ({ campo: valor | null }) e devolve a folha refeita. */
export const salvarFolhaHomologacao = (projetoId, dados) =>
  enviar(`${base(projetoId)}/homologacao/folha`, { method: 'PUT', body: json({ dados }) }, 'salvarFolhaHomologacao')

/** Plano de pastas do cliente no OneDrive: `{ ok, faltando[], ano, cliente, concessionaria, solicitacao, caminho_cliente, caminho_solicitacao, gravado, link_existente }`. */
export const obterPastaClienteHomologacao = (projetoId) => enviar(`${base(projetoId)}/homologacao/pasta`, {}, 'obterPastaClienteHomologacao')

/** Grava no projeto o caminho da pasta do cliente (o servidor calcula). 409 se `pasta_principal` já guarda um link. */
export const registrarPastaClienteHomologacao = (projetoId) => enviar(`${base(projetoId)}/homologacao/pasta`, { method: 'PUT' }, 'registrarPastaClienteHomologacao')

/** Envia por e-mail os arquivos escolhidos (`[{ nome, base64 }]`). O servidor não guarda nada. */
export const enviarDocumentosPorEmail = (projetoId, { para, mensagem = null, arquivos }) =>
  enviar(`${base(projetoId)}/homologacao/documentos/enviar`, { method: 'POST', body: json({ para, mensagem, arquivos }) }, 'enviarDocumentosPorEmail')

/** Pede ao comercial o que bloqueia a homologação (vira alerta até ser atendido). */
export const pedirAoComercialHomologacao = (projetoId, observacao = null) =>
  enviar(`${base(projetoId)}/homologacao/folha/pedido-comercial`, { method: 'POST', body: json({ observacao }) }, 'pedirAoComercialHomologacao')

// ─── 2026-12-05 · Contrato a partir de template (Formalização) ───────────────
// corpo = { template_id, manuais: { 'manual.x': '...' }, anexos: ['anx_...'] }
/** `{ liberado, motivo, templates[], documentos[] }`. */
export const obterContrato = (projetoId) => enviar(`${base(projetoId)}/contrato`, {}, 'obterContrato')
/** `{ pendencias[], manuais, anexos, hash }` — não grava. */
export const previaContrato = (projetoId, corpo) =>
  enviar(`${base(projetoId)}/contrato/previa`, { method: 'POST', body: json(corpo) }, 'previaContrato')
/** Grava o contrato nº N. 422 CONTRATO_COM_PENDENCIAS traz `erro.pendencias`. */
export const gerarContrato = (projetoId, corpo) =>
  enviar(`${base(projetoId)}/contrato/gerar`, { method: 'POST', body: json(corpo) }, 'gerarContrato')

async function blobOuErro(r, contexto) {
  if (r.ok) return r.blob()
  const corpo = await r.json().catch(() => null)
  const erro = new Error(corpo?.erro || corpo?.mensagem || `${contexto}: ${r.status}`)
  erro.status = r.status
  erro.codigo = corpo?.codigo ?? null
  throw erro
}
/** PDF com marca RASCUNHO (aceita pendências; não grava). */
export async function rascunhoContratoPdf(projetoId, corpo) {
  const r = await apiFetch(`${base(projetoId)}/contrato/rascunho`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: json(corpo),
  })
  return blobOuErro(r, 'rascunhoContratoPdf')
}
/** PDF de um contrato gravado (redesenhado do registro). */
// 2026-12-06 — pacote para assinatura: envio, assinatura, itens, desfazer.
export const registrarEnvioContrato = (projetoId, docId, dados) =>
  enviar(`${base(projetoId)}/contrato/${docId}/envio`, { method: 'POST', body: json(dados) }, 'registrarEnvioContrato')
export const registrarAssinaturaContrato = (projetoId, docId, dados) =>
  enviar(`${base(projetoId)}/contrato/${docId}/assinatura`, { method: 'POST', body: json(dados) }, 'registrarAssinaturaContrato')
export const desfazerPassoContrato = (projetoId, docId, motivo) =>
  enviar(`${base(projetoId)}/contrato/${docId}/desfazer`, { method: 'POST', body: json({ motivo }) }, 'desfazerPassoContrato')
export const salvarItensPacote = (projetoId, docId, itens) =>
  enviar(`${base(projetoId)}/contrato/${docId}/itens`, { method: 'PUT', body: json({ itens }) }, 'salvarItensPacote')

/** PDF do As-Built já emitido (só equipamentos comissionados). */
export async function pdfDoAsBuilt(projetoId) {
  return blobOuErro(await apiFetch(`${base(projetoId)}/asbuilt/pdf`, { method: 'GET' }), 'pdfDoAsBuilt')
}

export async function pdfDoContrato(projetoId, docId) {
  return blobOuErro(await apiFetch(`${base(projetoId)}/contrato/${docId}/pdf`, { method: 'GET' }), 'pdfDoContrato')
}

/** Marca (feito=true, data opcional 'AAAA-MM-DD') ou desmarca um passo. */
export function marcarPassoDaTrilha(projetoId, trilha, passo, { feito, data = null, observacao = null } = {}) {
  return enviar(`${base(projetoId)}/trilhas/${trilha}/${passo}`,
    { method: 'PUT', body: json({ feito, ...(data ? { data } : {}), ...(observacao ? { observacao } : {}) }) },
    'marcarPassoDaTrilha')
}

// ─── FV-UX-036 · PDF da proposta ─────────────────────────────────────────────
//
// O documento é POR OPÇÃO — cada `ProjetoFV` do grupo gera o seu, identificado
// na capa pelo `opcao_rotulo`. O frontend não monta nem recalcula nada: pede o
// PDF pronto ao backend, que é a autoridade sobre o conteúdo.
//
// `gerar` devolve bytes (download direto); `visualizar` devolve base64 mais as
// lacunas que o documento não pôde afirmar.

/**
 * Baixa o PDF da proposta desta opção. Devolve um Blob.
 *
 * Não passa por `enviar`: aquele helper faz `r.json()`, e a resposta aqui é
 * binária. O tratamento de erro segue a MESMA convenção — `erro`/`mensagem` e
 * `codigo` do servidor, nunca reinterpretados no cliente.
 */
export async function baixarPdfDaProposta(projetoId) {
  const r = await apiFetch(`${base(projetoId)}/proposta/gerar`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: json({}),
  })
  if (!r.ok) {
    const corpo = await r.json().catch(() => null)
    const erro = new Error(corpo?.erro || corpo?.mensagem || `baixarPdfDaProposta: ${r.status}`)
    erro.status = r.status
    erro.codigo = corpo?.codigo ?? null
    throw erro
  }
  return r.blob()
}

/**
 * FV-ORC-001 — PDF da proposta de GRUPO (todas as opções irmãs). Só leitura:
 * gerar não altera estado nem conta como envio.
 */
export async function baixarPdfDoGrupo(projetoId, opcoes = null) {
  // 2026-12-01: `opcoes` restringe o documento (PDF desta opção / envio de uma só).
  const q = Array.isArray(opcoes) && opcoes.length ? `?opcoes=${opcoes.map(encodeURIComponent).join(',')}` : ''
  const r = await apiFetch(`${base(projetoId)}/proposta/grupo${q}`, { method: 'GET' })
  if (!r.ok) {
    const corpo = await r.json().catch(() => null)
    const erro = new Error(corpo?.erro || corpo?.mensagem || `baixarPdfDoGrupo: ${r.status}`)
    erro.status = r.status
    erro.codigo = corpo?.codigo ?? null
    throw erro
  }
  const blob = await r.blob()
  // Por que a foto aérea saiu, ou não (ok|sem_ponto|sem_chave|recusada|sem_resposta).
  blob.fotoLocal = r.headers?.get?.('X-Proposta-Foto') ?? null
  return blob
}

/** Gera o PDF para exibição, com as lacunas declaradas pelo servidor. */
export function visualizarPdfDaProposta(projetoId) {
  return enviar(`${base(projetoId)}/proposta/visualizar`,
    { method: 'POST', body: json({}) }, 'visualizarPdfDaProposta')
}

// ─── FV-UX-040 · Protocolo na concessionária ─────────────────────────────────
//
// O número que a concessionária devolve ao receber o pedido de acesso. É o
// único nó do trecho "Concessionária" com regra e persistência já definidas
// (campo, histórico e auditoria existem desde P1-CENTRAL-HOMOLOGACAO-MVP); o
// que faltava era a UX alcançá-lo.

/** Registra (ou limpa, com string vazia) o protocolo. Passa pelo Gate. */
export function registrarProtocoloHomologacao(projetoId, numero_protocolo) {
  return enviar(`${base(projetoId)}/homologacao/protocolo`,
    { method: 'PATCH', body: json({ numero_protocolo }) }, 'protocoloHomologacao')
}

// ─── FV-UX-043 · Parecer de Acesso ───────────────────────────────────────────
//
// Transporte apenas. A regra é da FV-DOM-042: normalização, validação em três
// níveis e comparação de conflito acontecem no servidor, e a tela renderiza o
// que ele respondeu. Nada é revalidado nem reinterpretado aqui.

/** Registra uma extração de parecer no projeto. `metodo` é declarado. */
export function registrarParecer(projetoId, corpo) {
  return enviar(`${base(projetoId)}/parecer`,
    { method: 'POST', body: json(corpo) }, 'registrarParecer')
}

/** Envelope do parecer: estado, dados, validação. */
export function obterParecer(projetoId) {
  return enviar(`${base(projetoId)}/parecer`, {}, 'obterParecer')
}

/** O portão humano. Só passa quando o servidor considera confirmável. */
export function confirmarParecer(projetoId) {
  return enviar(`${base(projetoId)}/parecer/confirmar`,
    { method: 'POST', body: json({}) }, 'confirmarParecer')
}

/**
 * Inversores compatíveis com a configuração preliminar — Sprint D2.
 *
 * `POST /api/engenharia/inversores-compativeis` (D1) orquestra o motor canônico
 * `analisarCompatibilidade` sobre o catálogo do SSOT. O cliente NÃO conhece
 * nenhuma regra elétrica: manda a configuração e o `modulo_id`, recebe a lista.
 *
 * Respostas: 200 com `{ok:true, compativeis[], incompativeis[], criterio}`;
 * 422 quando falta dado para avaliar (`CONFIG_INCOMPLETA`, `MODULO_SEM_DADOS`);
 * 404 quando o módulo não existe. Os três chegam aqui como `ErroHttp` com
 * `codigo`, e a tela distingue "nenhum compatível" de "não deu para avaliar".
 */
export function consultarInversoresCompativeis({ modulo_id, configuracao, clima }) {
  return enviar('/api/engenharia/inversores-compativeis',
    { method: 'POST', body: json({ modulo_id, configuracao, clima }) },
    'consultarInversoresCompativeis')
}
