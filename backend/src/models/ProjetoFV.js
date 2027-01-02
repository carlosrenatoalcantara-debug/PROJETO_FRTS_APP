import mongoose from 'mongoose'
// FV-UX-006 (F3.1): vocabulário de freeze_status — fonte única compartilhada.
import { governancaSemImagens } from '../dominio/empresa/arquivosReservados.js'
import { FREEZE_STATUS } from '@fortesolar/fv-shared/estados/governanca-freeze'

// ─── Subdoc schemas v3 ────────────────────────────────────────────────────────
// Todos os subdocs abaixo são NOVOS (S2.7 additive).
// Campos legados de v2 permanecem intocados imediatamente abaixo.
// Compatibilidade total: documentos v2 existentes leem estes campos como null/[].

/**
 * Localização estruturada (v3).
 * Espelha os campos flat de v2 (latitude/longitude/endereco_completo/geocoding_*)
 * mas em subdoc próprio para o Wizard v2 salvar de forma atômica.
 */
const localizacaoV3Schema = new mongoose.Schema({
  endereco_completo:    { type: String,  default: null },
  bairro:               { type: String,  default: null },   // 2026-12-05
  latitude:             { type: Number,  default: null },
  longitude:            { type: Number,  default: null },
  cep:                  { type: String,  default: null },
  cidade:               { type: String,  default: null },
  estado:               { type: String,  default: null },
  geocoding_origem: {
    type: String,
    enum: ['gemini_vision','nominatim_completo','nominatim_parcial',
           'cidade_estado','usuario_manual','nao_geocodificado', null],
    default: null,
  },
  geocoding_confianca:  { type: Number,  min: 0, max: 1, default: null },
  geocodificado_em:     { type: Date,    default: null },
  irradiancia_kwh_kwp_dia: { type: Number, default: null },
  fonte_irradiancia: {
    type: String,
    enum: ['nasa_power', 'inpe_labren', 'manual', 'padrao_regional', null],
    default: null,
  },

  // ── S2.10-prep: Fundação Climática ───────────────────────────────────────
  // Dados de temperatura histórica do local — usados pelo motor elétrico FV
  // futuro para Voc corrigido, string sizing, validação MPPT e sobretensão.
  //
  // temperatura_min_historica_c: temperatura mínima absoluta do ano (°C)
  //   → crítica para Voc_max (tensão em circuito aberto no frio)
  //   → determina o PIOR CASO de tensão no string (maior Voc = mais perigoso)
  //   → base do cálculo: Voc_corr = Voc_STC × [1 + αVoc × (Tmin − 25)]
  //
  // temperatura_max_historica_c: temperatura máxima absoluta do ano (°C)
  //   → crítica para Pmax (potência real gerada no calor)
  //   → afeta sizing de cabos e MPPT range no verão
  //
  // temperatura_media_c: temperatura média anual (°C)
  //   → usada para cálculo de geração anual corrigida por temperatura
  //
  // temperatura_referencia_c: STC (Standard Test Conditions) = 25 °C
  //   → valor fixo da norma IEC 61215; mantido aqui para rastreabilidade
  //
  // fonte_climatica: quem preencheu (manual, nasa_power, inmet, meteostat, etc.)
  // fonte_climatica_confianca: 0–1 (1 = fonte oficial verificada)
  // atualizado_clima_em: timestamp da última atualização dos dados climáticos

  temperatura_min_historica_c: { type: Number, default: null },
  temperatura_max_historica_c: { type: Number, default: null },
  temperatura_media_c:         { type: Number, default: null },
  temperatura_referencia_c:    { type: Number, default: 25   },
  fonte_climatica:             { type: String, default: 'manual' },
  fonte_climatica_confianca:   { type: Number, default: null },
  atualizado_clima_em:         { type: Date,   default: null },

  // 2026-12-20: "é aqui", confirmado no mapa. Sem isto a proposta não leva foto
  // aérea (ver dominio/projeto/pontoConfirmado.js).
  ponto_confirmado: {
    type: new mongoose.Schema({
      latitude:       { type: Number, required: true },
      longitude:      { type: Number, required: true },
      zoom:           { type: Number, default: 19 },
      // 2026-12-22: 'aproximado' = ponto na cidade (atende a regra, sem foto aérea).
      precisao:       { type: String, enum: ['exato', 'aproximado'], default: 'exato' },
      confirmado_em:  { type: Date,   default: null },
      confirmado_por: { type: String, default: null },
    }, { _id: false }),
    default: null,
  },
}, { _id: false })

/**
 * Dimensionamento estruturado (v3).
 * Substitui os campos flat potencia_kwp / geracao_mensal_kwh de v2.
 * Os campos flat são mantidos para compatibilidade.
 */
const dimensionamentoV3Schema = new mongoose.Schema({
  potencia_kwp:         { type: Number, default: null },
  geracao_mensal_kwh:   { type: Number, default: null },
  geracao_anual_kwh:    { type: Number, default: null },
  num_paineis:          { type: Number, default: null },
  num_strings:          { type: Number, default: null },
  num_inversores:       { type: Number, default: null },
  // Sem min/max no schema: documento antigo com valor fora da faixa não pode
  // passar a falhar no save. A faixa é garantida por quem calcula (eficienciaUsada).
  performance_ratio:    { type: Number, default: null },  // fator de desempenho (tipicamente 0.75-0.85)
  // De onde veio a eficiência usada: padrão da empresa (Configurações), digitada
  // pelo operador neste projeto, ou fallback do sistema. Sem origem, o número
  // não é auditável (FV-ORC-000 D1).
  performance_ratio_origem: {
    type: String,
    enum: ['configurado', 'manual', 'padrao_sistema', null],
    default: null,
  },
  fator_capacidade:    { type: Number, default: null },
  area_total_m2:        { type: Number, default: null },
  metodo: {
    type: String,
    enum: ['automatico', 'manual', null],
    default: null,
  },
  calculado_em:         { type: Date,   default: null },
}, { _id: false })

/**
 * Layout solar estruturado (v3).
 * Espelha/expande o campo flat `telhado` de v2.
 * O campo `telhado` original é mantido para compatibilidade com MapaTelhado/LayoutTelhado.
 */
const layoutSolarV3Schema = new mongoose.Schema({
  pontos:               [[Number]],       // pares [lat, lng] dos vértices do telhado
  area_util_m2:         { type: Number,  default: null },
  orientacao:           { type: String,  default: null },  // 'Norte', 'Sul', 'Leste', 'Oeste', etc.
  inclinacao_graus:     { type: Number,  default: null },
  tipo_telhado: {
    type: String,
    enum: ['ceramico', 'metalico', 'fibrocimento', 'laje', 'madeira', 'outro', null],
    default: null,
  },
  sombreamento_pct:     { type: Number,  min: 0, max: 100, default: null },
  imagem_satelite_url:  { type: String,  default: null },

  // ── S6: Geoespacial multi-pano (additive) ────────────────────────────────
  // roof_planes e obstaculos são Mixed (estrutura definida no geoEngine).
  roof_planes:          { type: mongoose.Schema.Types.Mixed, default: null },
  obstaculos:           { type: mongoose.Schema.Types.Mixed, default: null },
  area_bruta_m2:        { type: Number,  default: null },
  capacidade_max_modulos: { type: Number, default: null },
  fator_sombra_medio:   { type: Number,  default: null },
  fator_geracao_medio:  { type: Number,  default: null },
}, { _id: false })

/**
 * Proteções elétricas (v3 — novo).
 * Calculado pelo motor de dimensionamento (S2.9+).
 */
const protecoesV3Schema = new mongoose.Schema({
  dps_string: {
    tipo:        { type: String, default: null },
    corrente_a:  { type: Number, default: null },
    tensao_v:    { type: Number, default: null },
    quantidade:  { type: Number, default: null },
  },
  disjuntor_ca: {
    tipo:        { type: String, default: null },
    corrente_a:  { type: Number, default: null },
    fases:       { type: Number, default: null },
  },
  dps_ca: {
    tipo:        { type: String, default: null },
    corrente_a:  { type: Number, default: null },
    tensao_v:    { type: Number, default: null },
  },
  seccionadora: {
    corrente_a:  { type: Number, default: null },
    tensao_v:    { type: Number, default: null },
  },
  cabo_string_mm2:     { type: Number, default: null },
  cabo_ca_mm2:         { type: Number, default: null },
}, { _id: false })

/**
 * Orçamento estruturado (v3).
 * Expande e substitui o subdoc `financeiro` de v2 em novos projetos.
 * O subdoc `financeiro` legado é mantido intocado.
 */
/**
 * Item adicional do orçamento (P1-FV-COMMERCIAL-KIT-FIRST-01 — additive).
 * Ex.: ampliação, inversor adicional, módulos adicionais, estrutura, BESS,
 * adequação elétrica. Compõe Total Material ou Total Serviços conforme `tipo`.
 */
const itemOrcamentoFVSchema = new mongoose.Schema({
  descricao:  { type: String, default: null },
  quantidade: { type: Number, default: 1 },
  valor:      { type: Number, default: 0 },              // valor unitário (R$)
  tipo:       { type: String, enum: ['material', 'servico'], default: 'material' },
}, { _id: false })

/**
 * Orçamento por Kit (P1-FV-COMMERCIAL-KIT-FIRST-01 — additive).
 * Modo padrão do fluxo comercial FV: o kit fechado do fornecedor é a base.
 */
const kitOrcamentoFVSchema = new mongoose.Schema({
  fornecedor:  { type: String, default: null },
  valor_kit_r: { type: Number, default: null },          // valor do kit (material)
  frete_r:     { type: Number, default: null },          // frete (material)
  projeto_r:   { type: Number, default: null },          // projeto elétrico / ART (serviço)
  mao_obra_r:  { type: Number, default: null },          // mão de obra (serviço)
  observacoes: { type: String, default: null },
}, { _id: false })

const orcamentoV3Schema = new mongoose.Schema({
  custo_total_r:        { type: Number, default: null },
  custo_equipamentos_r: { type: Number, default: null },
  custo_mao_obra_r:     { type: Number, default: null },
  custo_outros_r:       { type: Number, default: null },
  margem_pct:           { type: Number, default: null },
  preco_venda_r:        { type: Number, default: null },
  irr_pct:              { type: Number, default: null },
  npv_r:                { type: Number, default: null },
  payback_anos:         { type: Number, default: null },
  payback_meses:        { type: Number, default: null },
  economia_mensal_r:    { type: Number, default: null },
  economia_anual_r:     { type: Number, default: null },
  economia_25anos_r:    { type: Number, default: null },
  co2_evitado_t:        { type: Number, default: null },
  tarifa_kwh:           { type: Number, default: null },
  reajuste_anual_pct:   { type: Number, default: null },
  calculado_em:         { type: Date,   default: null },

  // ── P1-FV-COMMERCIAL-KIT-FIRST-01 (additive) ────────────────────────────────
  // Modo do orçamento: 'kit' (padrão, kit fechado de fornecedor) ou 'detalhado'
  // (composição item a item — compatibilidade com módulos/inversores/estrutura).
  modo:             { type: String, enum: ['kit', 'detalhado', null], default: 'kit' },
  kit:              { type: kitOrcamentoFVSchema, default: null },
  itens_adicionais: { type: [itemOrcamentoFVSchema], default: [] },
  total_material_r: { type: Number, default: null },     // material (kit/equip + frete + itens material)
  total_servicos_r: { type: Number, default: null },     // serviços (projeto + mão de obra + itens serviço)
  total_venda_r:    { type: Number, default: null },     // material + serviços (preço de venda base)
}, { _id: false })

/**
 * Proposta comercial (v3 — novo).
 * Gerada no Wizard v2 Etapa 8.
 */
const propostaV3Schema = new mongoose.Schema({
  numero:          { type: String, default: null },
  versao:          { type: Number, default: 1 },
  status: {
    type: String,
    enum: ['rascunho', 'enviada', 'aceita', 'recusada', 'expirada', null],
    default: null,
  },
  validade_dias:   { type: Number, default: 30 },
  enviada_em:      { type: Date,   default: null },
  aceita_em:       { type: Date,   default: null },
  pdf_url:         { type: String, default: null },
  template_id:     { type: String, default: null },
  observacoes:     { type: String, default: null },
}, { _id: false })

/**
 * Workflow do wizard (v3 — novo).
 * Rastreia progresso do usuário no Wizard v2.
 * Alimentado pelo endpoint PUT /etapa.
 */
const workflowV3Schema = new mongoose.Schema({
  etapa_atual:          { type: Number, default: 1 },       // etapa corrente (1–8)
  etapas_completas:     [{ type: Number }],                  // ex: [1, 2, 3]
  iniciado_em:          { type: Date,   default: null },
  ultima_atividade:     { type: Date,   default: null },
  fluxo_origem: {
    type: String,
    enum: ['wizard_v2', 'funil_v2', 'manual', null],
    default: null,
  },
  usuario_responsavel:  { type: String, default: null },     // userId ou email
}, { _id: false })

/**
 * Unifilar (v3 — novo).
 * Gerado pelo unifilarController; persistido aqui para cache e histórico.
 */
const unifilarV3Schema = new mongoose.Schema({
  svg_data:     { type: String,  default: null },
  gerado_em:    { type: Date,    default: null },
  versao:       { type: Number,  default: null },
  configuracao: { type: mongoose.Schema.Types.Mixed, default: null },
}, { _id: false })

/**
 * Engenharia Elétrica FV (v3 — S2.11.2, additive).
 *
 * Persiste o resultado de compatibilidadeEletricaService após confirmação
 * consciente pelo usuário (botão "Salvar"). Nunca auto-gravado.
 *
 * ── Subcampos ────────────────────────────────────────────────────────────────
 *  arranjo              Configuração de strings escolhida
 *  clima_utilizado      Dados climáticos enviados na análise
 *  compatibilidade      Resultado do motor: compatível, diagnósticos, margens
 *
 * ── Retrocompatibilidade ─────────────────────────────────────────────────────
 *  default: null → documentos v2/v3 sem este campo leem como null (sem erro)
 */
const engenhariaEletricaV3Schema = new mongoose.Schema({
  // Arranjo de strings escolhido pelo engenheiro
  arranjo: {
    quantidade_modulos_por_string: { type: Number, default: null },
    quantidade_strings_paralelo:   { type: Number, default: null },
    total_modulos:                 { type: Number, default: null },
    // P0-ENGENHARIA-ELETRICA-PERSIST-FIX-01 (ADITIVO) — persiste a topologia por
    // MPPT que o ConfiguradorArranjoFV já produz e que antes era descartada pelo
    // strict-mode. NÃO implementa entradas/strings individuais (fora do escopo);
    // apenas guarda o array de contagem por MPPT. Legado sem o campo lê undefined.
    num_mppts_usados: { type: Number, default: null },
    mppts: {
      type: [new mongoose.Schema({
        mppt:               { type: Number, default: null },
        strings_paralelo:   { type: Number, default: null },
        modulos_por_string: { type: Number, default: null },
        total_modulos:      { type: Number, default: null },
        // P1-MPPT-TOPOLOGY-IMPLEMENTATION-01 (ADITIVO) — topologia REAL por entrada.
        // Cada MPPT tem N entradas físicas; cada entrada tem 0+ strings; cada string
        // tem sua própria quantidade de módulos em série. Permite entradas vazias,
        // strings independentes e MPPT parcialmente utilizado. Os campos de contagem
        // acima permanecem como RESUMO derivado (compat unifilar/validação legada).
        entradas: {
          type: [new mongoose.Schema({
            entrada: { type: Number, default: null },
            strings: {
              type: [new mongoose.Schema({
                modulos: { type: Number, default: 0 },
              }, { _id: false })],
              default: undefined,
            },
          }, { _id: false })],
          default: undefined,
        },
      }, { _id: false })],
      default: undefined,
    },
  },

  // Dados climáticos usados na análise (pode ser fallback ou dados reais)
  clima_utilizado: {
    cidade:                     { type: String,  default: null },
    uf:                         { type: String,  default: null },
    temperatura_min_historica_c:{ type: Number,  default: null },
    temperatura_max_historica_c:{ type: Number,  default: null },
    fonte:                      { type: String,  default: null },
    usou_fallback:              { type: Boolean, default: null },
  },

  // Resultado da última análise de compatibilidade salva
  compatibilidade: {
    versao_motor:   { type: String,  default: null },
    compativel:     { type: Boolean, default: null },

    // Array de objetos { codigo, severidade, mensagem, explicacao_curta, valores }
    // Mixed porque a estrutura interna varia por tipo de diagnóstico
    diagnosticos:   { type: mongoose.Schema.Types.Mixed, default: null },

    // 2026-12-19: três diagnósticos por MPPT (inversor, condutores, proteções).
    grupos:         { type: mongoose.Schema.Types.Mixed, default: null },

    // Objeto com margem_tensao_percentual, margem_mppt_max_percentual, etc.
    margens:        { type: mongoose.Schema.Types.Mixed, default: null },

    // Subset dos cálculos principais (voc_string_max, vmpp_string_frio, fator_oversizing…)
    calculos_principais: { type: mongoose.Schema.Types.Mixed, default: null },

    // Timestamp da análise — permite detectar dados desatualizados
    analisado_em:   { type: Date, default: null },
  },
}, { _id: false })

/**
 * Governança Técnica (v3 — S3.5, additive).
 *
 * Congela snapshots imutáveis do projeto no momento da proposta/homologação.
 * Após CONGELADO, o projeto NÃO depende mais do catálogo vivo nem de
 * recálculos automáticos: os snapshots são a fonte de verdade.
 *
 * ── Retrocompatibilidade ─────────────────────────────────────────────────────
 *  default: null → projetos v2/v3 antigos leem governanca como null (sem erro).
 *  Nada é recalculado ou congelado automaticamente — só via ação explícita.
 */
const snapshotUnifilarV3Schema = new mongoose.Schema({
  svg:       { type: String, default: null },
  hash:      { type: String, default: null },
  criado_em: { type: Date,   default: null },
  versao:    { type: String, default: null },
}, { _id: false })

const revisaoV3Schema = new mongoose.Schema({
  rev:                 { type: String, default: null },   // 'A', 'B', 'C'...
  timestamp:           { type: Date,   default: Date.now },
  usuario:             { type: String, default: null },
  motivo:              { type: String, default: null },
  alteracoes:          { type: String, default: null },
  engineering_version: { type: String, default: null },
  // Cópia congelada dos snapshots no momento da revisão (auditoria)
  snapshots:           { type: mongoose.Schema.Types.Mixed, default: null },
}, { _id: false })

const auditoriaV3Schema = new mongoose.Schema({
  timestamp: { type: Date,   default: Date.now },
  usuario:   { type: String, default: null },
  acao:      { type: String, default: null },   // 'congelamento' | 'revisao_criada' | 'status_alterado' | 'divergencia_detectada'
  detalhe:   { type: String, default: null },
  contexto:  { type: mongoose.Schema.Types.Mixed, default: null },
}, { _id: false })

const historicoTimelineV3Schema = new mongoose.Schema({
  timestamp: { type: Date,   default: Date.now },
  tipo:      { type: String, default: null },   // 'criado' | 'engenharia_recalculada' | 'catalogo_atualizado' | 'revisao' | 'congelado' | 'homologado'
  descricao: { type: String, default: null },
}, { _id: false })

/**
 * Comercial enterprise (S4.2 — additive dentro de governanca).
 * Workflow comercial, cenários multi-comparados, desconto/aprovação,
 * assinaturas digitais (hash+timestamp) e snapshot comercial congelável.
 */
const assinaturaV3Schema = new mongoose.Schema({
  assinatura_id: { type: String, default: null },   // S4.3: id único da assinatura
  usuario_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }, // S7.2
  papel:     { type: String, default: null },        // 'cliente' | 'vendedor' | 'tecnico'
  nome:      { type: String, default: null },
  hash:      { type: String, default: null },        // S4.3: SHA-256 (hex)
  algoritmo: { type: String, default: 'sha256' },
  hash_documento: { type: String, default: null },   // hash do PDF/proposta
  hash_snapshot:  { type: String, default: null },   // hash do snapshot técnico
  hash_cenario:   { type: String, default: null },   // S4.3.1: hash do cenário assinado
  ip:        { type: String, default: null },
  ip_real:   { type: String, default: null },        // S4.3.1: IP real do cliente (trust proxy)
  forwarded_for: { type: String, default: null },    // S4.3.1: cabeçalho X-Forwarded-For bruto
  proxy_chain:   { type: [String], default: undefined }, // S4.3.1: cadeia de proxies
  user_agent:{ type: String, default: null },
  timestamp: { type: Date,   default: Date.now },
}, { _id: false })

// S4.3: revisão comercial (clona snapshot, preserva histórico, gera diff)
const revisaoComercialV3Schema = new mongoose.Schema({
  rev:        { type: String, default: null },
  timestamp:  { type: Date,   default: Date.now },
  usuario:    { type: String, default: null },
  motivo:     { type: String, default: null },
  diff:       { type: mongoose.Schema.Types.Mixed, default: null },
  snapshot_comercial: { type: mongoose.Schema.Types.Mixed, default: null },
}, { _id: false })

const comercialV3Schema = new mongoose.Schema({
  // S4.3: máquina de estados completa (validada no controller)
  workflow_status: {
    type: String,
    enum: ['RASCUNHO', 'EM_ANALISE', 'NEGOCIACAO', 'AGUARDANDO_CLIENTE', 'APROVADO',
           'ASSINADO', 'IMPLANTACAO', 'CONCLUIDO', 'REPROVADO', 'CANCELADO', 'EXPIRADO', null],
    default: 'EM_ANALISE',
  },

  // S4.3: status jurídico (separado do operacional)
  status_juridico: {
    type: String,
    enum: ['PENDENTE_ASSINATURA', 'ASSINADO', 'EXPIRADO', 'CANCELADO', 'EM_REVISAO', null],
    default: 'PENDENTE_ASSINATURA',
  },

  // S4.3: políticas de aprovação/margem
  politicas: {
    margem_minima_pct:  { type: Number, default: 8 },
    margem_alerta_pct:  { type: Number, default: 12 },
    margem_bloqueio_pct:{ type: Number, default: 0 },
    desconto_limite_pct:{ type: Number, default: 10 },
  },

  // S4.3: congelamento por cenário { [idCenario]: { ...valores, congelado_em } }
  cenarios_congelados: { type: mongoose.Schema.Types.Mixed, default: null },

  // S4.3: revisões comerciais (clones + diff)
  revisoes_comerciais: { type: [revisaoComercialV3Schema], default: [] },
  revisao_comercial_atual: { type: String, default: 'A' },

  // S4.3.1: governança INDIVIDUAL por cenário (additive). Mixed:
  // { [scenario_id]: { scenario_id, freeze_status, workflow_status, status_juridico,
  //   snapshot_comercial, snapshot_financeiro, snapshot_regulatorio, hash,
  //   assinaturas:[], revisoes:[], timeline:[], revisao_atual, congelado_em } }
  cenarios_governanca: { type: mongoose.Schema.Types.Mixed, default: null },

  // ── S5: CRM operacional leve (separado do workflow jurídico/comercial) ──────
  crm_pipeline: {
    type: String,
    enum: ['LEAD', 'QUALIFICADO', 'PROPOSTA', 'NEGOCIACAO', 'FECHADO', 'PERDIDO', 'IMPLANTACAO', null],
    default: 'LEAD',
  },
  followup: {
    status:     { type: String, default: null },   // 'retorno_pendente' | 'aguardando_assinatura' | ...
    data:       { type: Date,   default: null },
    observacao: { type: String, default: null },
  },
  // Links públicos seguros — abrem o SNAPSHOT CONGELADO (somente leitura)
  compartilhamentos: [{
    share_id:      { type: String, default: null },
    token:         { type: String, default: null },
    // FV-UX-035 — o envio canônico da proposta grava AQUI, no mesmo array, para
    // reusar token, rota pública, página do cliente e tracking. Estas duas
    // marcas juntas o distinguem de uma entrada do wizard legado, que é por
    // cenário e não conhece grupo. Sem elas declaradas no schema o Mongoose
    // descartaria a gravação em silêncio.
    origem:             { type: String, default: null },  // 'canonico' | null (legado)
    proposta_grupo_id:  { type: mongoose.Schema.Types.ObjectId, default: null },
    cenario_id:    { type: String, default: null },
    revisao:       { type: String, default: null },
    snapshot_hash: { type: String, default: null },
    criado_em:     { type: Date,   default: Date.now },
    criado_por:    { type: String, default: null },
    validade:      { type: Date,   default: null },
    somente_leitura: { type: Boolean, default: true },
    snapshot:      { type: mongoose.Schema.Types.Mixed, default: null }, // cópia congelada exibida
    tracking: {
      visualizacoes:   { type: Number, default: 0 },
      primeiro_acesso: { type: Date,   default: null },
      ultimo_acesso:   { type: Date,   default: null },
      acessos: [{ timestamp: { type: Date }, ip: { type: String } }],
      // Último aviso "cliente abriu a proposta" — limita a 1 aviso a cada 30 min.
      ultimo_aviso_em: { type: Date, default: null },
    },
    // 2026-12-01 — por onde este link chegou ao cliente (WhatsApp, e-mail,
    // impresso…). Registro do operador; o envio em si é o link.
    canais: [{
      canal:      { type: String, default: null },
      em:         { type: Date,   default: Date.now },
      por:        { type: String, default: null },
      observacao: { type: String, default: null },
    }],
  }],

  // Cenários financeiros comparados (Mixed — estrutura vem do comercialEngine)
  cenarios:      { type: mongoose.Schema.Types.Mixed, default: null },
  comparativos:  { type: mongoose.Schema.Types.Mixed, default: null },

  // Controle de desconto/aprovação
  desconto_pct:          { type: Number, default: 0 },
  desconto_limite_pct:   { type: Number, default: 10 },
  desconto_aprovado_por: { type: String, default: null },
  desconto_excecao:      { type: Boolean, default: false },
  aprovacao: { type: mongoose.Schema.Types.Mixed, default: null }, // { tipo, aprovado_por, em, observacao }

  assinaturas: { type: [assinaturaV3Schema], default: [] },

  // Snapshot comercial congelado (cenários, descontos, aprovação, PDF, assinaturas)
  snapshot_comercial: { type: mongoose.Schema.Types.Mixed, default: null },
  congelado_em:  { type: Date,   default: null },

  // Histórico comercial (quem alterou/aprovou/assinou/revisou)
  historico: [{
    timestamp: { type: Date,   default: Date.now },
    usuario:   { type: String, default: null },
    acao:      { type: String, default: null },
    detalhe:   { type: String, default: null },
  }],
}, { _id: false })

/**
 * FV-UX-006 (F3.1): o vocabulário de `freeze_status` vem da fonte única em
 * @fortesolar/fv-shared/estados/governanca-freeze — o mesmo módulo que alimenta
 * os guards do controller e a UI. Reexportado aqui porque o enum do schema o
 * consome e os consumidores históricos importam do model.
 */
export {
  FREEZE_STATUS, FREEZE_STATUS_TRAVADOS, ehFreezeStatusValido,
} from '@fortesolar/fv-shared/estados/governanca-freeze'

const governancaV3Schema = new mongoose.Schema({
  /** Versão do motor de engenharia que gerou os snapshots (ex: 'ENG-2.0'). */
  engineering_version: { type: String, default: null },

  /**
   * Status do ciclo de vida da proposta. CONGELADO/HOMOLOGADO travam recálculo.
   * APROVADO (P1-FV-FREEZE-TO-ENGINEERING-01): aprovação comercial — habilita o
   * congelamento. Fluxo: RASCUNHO → APROVADO → CONGELADO → HOMOLOGADO.
   */
  freeze_status: {
    type: String,
    enum: [...FREEZE_STATUS, null],
    default: 'RASCUNHO',
  },

  revisao_atual: { type: String, default: 'A' },
  congelado_em:  { type: Date,   default: null },
  congelado_por: { type: String, default: null },

  // Snapshots congelados — Mixed porque a estrutura espelha o motor de engenharia
  snapshot_tecnico:    { type: mongoose.Schema.Types.Mixed, default: null },
  snapshot_geoespacial:{ type: mongoose.Schema.Types.Mixed, default: null }, // S6
  snapshot_empresa:    { type: mongoose.Schema.Types.Mixed, default: null }, // S7.1
  snapshot_tecnico_identificacao: { type: mongoose.Schema.Types.Mixed, default: null }, // S7.1
  snapshot_responsavel_tecnico:   { type: mongoose.Schema.Types.Mixed, default: null }, // S8.3.2 (RT congelado)
  snapshot_catalogo:   { type: mongoose.Schema.Types.Mixed, default: null },
  snapshot_unifilar:   { type: snapshotUnifilarV3Schema,     default: null },
  snapshot_memorial:   { type: mongoose.Schema.Types.Mixed, default: null },
  snapshot_financeiro: { type: mongoose.Schema.Types.Mixed, default: null },

  revisoes:  { type: [revisaoV3Schema],          default: [] },
  auditoria: { type: [auditoriaV3Schema],        default: [] },
  historico: { type: [historicoTimelineV3Schema], default: [] },

  /** Comercial enterprise (S4.2). */
  comercial: { type: comercialV3Schema, default: null },
}, {
  _id: false,
  // Toda resposta JSON sai sem a imagem da assinatura do RT; o banco a mantém.
  toJSON: { transform: (_doc, ret) => governancaSemImagens(ret) },
})

// ─── Schema principal ─────────────────────────────────────────────────────────

const projetoFVSchema = new mongoose.Schema({
  clienteId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Cliente',
    required: true,
  },
  // ── S7.2: organização multiempresa/equipe (additive, default null = "default") ──
  empresa_id:            { type: mongoose.Schema.Types.ObjectId, ref: 'Empresa',  default: null },
  vendedor_id:           { type: mongoose.Schema.Types.ObjectId, ref: 'Vendedor', default: null },
  tecnico_principal_id:  { type: mongoose.Schema.Types.ObjectId, ref: 'Tecnico',  default: null },
  tecnico_secundario_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Tecnico',  default: null },
  nome: {
    type: String,
    required: true,
    trim: true,
  },
  status: {
    type: String,
    // S8.4 — ciclo de vida estendido (mantém valores legados para compat):
    enum: ['rascunho', 'em_simulacao', 'em_analise', 'dimensionado', 'proposta', 'aprovado', 'em_execucao', 'concluido', 'perdido', 'cancelado', 'arquivado'],
    default: 'rascunho',
  },
  // S8.4 — soft delete + arquivamento + flags de saúde
  excluido:               { type: Boolean, default: false, index: true },
  excluido_em:            { type: Date,    default: null },
  excluido_por:           { type: String,  default: null },
  arquivado_em:           { type: Date,    default: null },
  arquivado_por:          { type: String,  default: null },
  motivo_arquivamento:    { type: String,  default: null },
  legacy:                 { type: Boolean, default: false },
  necessita_revisao:      { type: Boolean, default: false },

  // P1-UX-CORE-EVOLUTION-01 (FASE 4): Ampliação de Usina.
  // 'novo' = projeto original; 'ampliacao' = clonado de um projeto existente,
  // herdando fatura/consumo/concessionária/localização e congelando o arranjo executado.
  tipo_projeto: {
    type: String,
    // FV-DOM-032: `opcao` é ADITIVO — uma alternativa técnica concorrente dentro
    // da mesma proposta comercial. Não confundir com `ampliacao`, que é
    // derivação de um projeto executado.
    enum: ['novo', 'ampliacao', 'opcao'],
    default: 'novo',
    index: true,
  },
  projeto_origem_id: {                                  // aponta para o projeto-pai (se ampliação)
    type: mongoose.Schema.Types.ObjectId,
    ref: 'ProjetoFV',
    default: null,
    index: true,
  },

  // ── FV-DOM-032 · opções concorrentes da MESMA proposta ─────────────────────
  //
  // A auditoria da sprint provou que duas opções não cabem num `ProjetoFV` só:
  // oito campos são únicos no documento (dimensionamento, engenharia_eletrica,
  // unifilar, homologacao…) e os agregados travam por projeto —
  // `unico_aprovado_por_projeto` no Orçamento e `unico_baseline_por_projeto` na
  // Baseline. Cada opção é, portanto, um ProjetoFV COMPLETO.
  //
  // O vínculo é de PARES, não de pai e filho: `proposta_grupo_id` carrega o
  // mesmo valor em todas as irmãs. `projeto_origem_id` NÃO é reusado aqui — ele
  // significa "ampliação de", e sobrecarregá-lo criaria um campo com dois
  // sentidos. Como o grupo não aponta para nenhuma das opções, excluir uma não
  // desfaz o agrupamento das outras.
  proposta_grupo_id: {
    type: mongoose.Schema.Types.ObjectId,
    default: null,
    index: true,
  },
  opcao_numero: { type: Number, default: null },   // 1, 2, 3…
  opcao_rotulo: { type: String, default: null },   // "Opção 01"
  // P1-COT-RESP-01: esta opção nasceu de um kit cotado e aprovado. Sem default: só existe em quem tem.
  kit_cotado: {
    type: new mongoose.Schema({
      resposta_id: { type: mongoose.Schema.Types.ObjectId, ref: 'RespostaKit', required: true },
      cotacao_id:  { type: mongoose.Schema.Types.ObjectId, ref: 'CotacaoMaterial', required: true },
      codigo: String, distribuidor: String,
      valor_r: Number,                                       // o que se paga, com frete quando informado
      valor_prazo_r: { type: Number, default: null },        // cartão, boleto
      valor_avista_r: { type: Number, default: null },       // Pix, depósito
      retencao_pct: { type: Number, default: null },         // imposto que o distribuidor desconta da margem
      frete_informado: { type: Boolean, default: false },
      validade_em: { type: String, default: null },          // AAAA-MM-DD
      aplicado_em: { type: Date, default: null },
    }, { _id: false }),
    default: undefined,
  },

  /**
   * Aceite da proposta — ato SEPARADO da aprovação do orçamento (regra 3).
   *
   * Aprovar orçamento congela a Baseline daquela opção; aceitar a proposta
   * escolhe UMA opção do grupo. As duas coisas coexistem: várias opções podem
   * ter Baseline íntegra e imutável (regra 7), e só a aceita ultrapassa o Gate
   * de execução/homologação (regra 5).
   */
  proposta_aceite: {
    aceita:    { type: Boolean, default: false },
    aceita_em: { type: Date,   default: null },
    aceita_por:{ type: String, default: null },
    motivo:    { type: String, default: null },
    // FV-UX-035 — evidência do aceite. A decisão de negócio pediu registro de
    // qual opção, quando, por qual canal, quem (interno) ou qual token
    // (público), e QUAL proposta estava à vista. `share_id`/`snapshot_hash`
    // apontam para o envio congelado, então a evidência não depende de nada
    // que possa mudar depois.
    origem:        { type: String, default: null },  // 'cliente' | 'interno'
    token_envio:   { type: String, default: null },  // só no aceite público
    ip:            { type: String, default: null },
    share_id:      { type: String, default: null },
    snapshot_hash: { type: String, default: null },
  },

  // Aceites cancelados (2026-12-01): nada se apaga, o anterior vira histórico.
  proposta_aceite_historico: {
    type: [{
      _id: false,
      aceita:        { type: Boolean, default: true },
      aceita_em:     { type: Date,   default: null },
      aceita_por:    { type: String, default: null },
      motivo:        { type: String, default: null },
      origem:        { type: String, default: null },
      token_envio:   { type: String, default: null },
      ip:            { type: String, default: null },
      share_id:      { type: String, default: null },
      snapshot_hash: { type: String, default: null },
      cancelado_em:  { type: Date,   default: null },
      cancelado_por: { type: String, default: null },
      motivo_cancelamento: { type: String, default: null },
    }],
    default: [],
  },

  // 2026-12-01 — trilhas paralelas depois do aceite (Financeiro, Homologação,
  // Engenharia e operação). Estado `{ trilha: { passo: { feito_em, por, por_nome } } }`
  // e histórico de toda marcação/desmarcação. Ver dominio/trilhas/trilhasExecucao.js.
  trilhas_execucao: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
  trilhas_historico: { type: [mongoose.Schema.Types.Mixed], default: [] },
  // 2026-12-02 — pedidos de quitação à vista (livro caixa): PENDENTE até o
  // Financeiro aprovar ou rejeitar. Nada se apaga.
  caixa_quitacoes: { type: [mongoose.Schema.Types.Mixed], default: [] },

  endereco_completo: {
    type: String,
    default: '',
  },
  latitude: {
    type: Number,
    default: null,
  },
  longitude: {
    type: Number,
    default: null,
  },
  geocoding_origem: {
    type: String,
    default: null,
  },
  geocoding_confianca: {
    type: Number,
    default: null,
  },
  geocodificado_em: {
    type: Date,
    default: null,
  },
  unidades_consumidoras: [{
    regra: {
      type: String,
      enum: ['GD II', 'GD III'],
      default: 'GD II',
    },
    grupo: {
      type: String,
      enum: ['A', 'B'],
      default: 'B',
    },
    subgrupo: String,
    consumo_mensal_kwh: Number,
    fator_geracao: Number,
    fase_tensao: {
      type: String,
      enum: ['Monofásico', 'Bifásico', 'Trifásico'],
      default: 'Monofásico',
    },
    tarifa_media: Number,
  }],
  consumo_anual_kwh: {
    type: Number,
    default: 0,
  },
  irradiancia_local: {
    type: Number,
    default: 131.44,
    comment: 'kWh/kWp/dia',
  },
  telhado: {
    pontos: [[Number]],
    area_m2: Number,
    orientacao: String,
    inclinacao: Number,
  },
  potencia_kwp: {
    type: Number,
    default: 0,
  },
  geracao_mensal_kwh: {
    type: Number,
    default: 0,
  },
  equipamentos: {
    paineis: [{
      id: String,
      marca: String,
      fabricante: String,
      modelo: String,
      tipo: String,
      potencia_w: Number,
      quantidade: Number,
      origem_bind: { type: String, default: null },
      // S2.7: referência opcional ao CatalogoEquipamento (preenchida a partir de S2.9)
      equipamento_id: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Equipamento',
        default: null,
      },
    }],
    inversor: {
      id: String,
      marca: String,
      fabricante: String,
      modelo: String,
      potencia_kw: Number,
      tipo: String,
      fases: Number,
      origem_bind: { type: String, default: null },
      // P1-PARECER-ATLAS-LINK-01: referência opcional ao Equipamento do catálogo (Atlas)
      equipamento_id: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Equipamento',
        default: null,
      },
    },
    estrutura: {
      tipo: String,
      descricao: String,
    },
  },

  // P1-FV-LOCAL-01 — telhado da instalação, do GRUPO de opções. Fonte; o campo
  // `estrutura` de cada opção vira espelho do tipo. Ausente = projeto que ainda
  // não informou pela Necessidade (fv-shared/telhado lê o valor antigo).
  local_instalacao: {
    type: new mongoose.Schema({
      tipo:      { type: String, default: '' },
      descricao: { type: String, default: '' },
      apoio:     { type: String, enum: ['madeira', 'perfil_metalico', 'concreto', null], default: null },
    }, { _id: false }),
    default: undefined,
  },

  // P1-UX-CORE-EVOLUTION-01 (FASE 3): múltiplos arranjos de componentes.
  // ADITIVO e retrocompatível — `equipamentos.paineis/inversor` (arranjo único legado)
  // continua válido. Quando `arranjos` está vazio, o sistema trata `equipamentos`
  // como o arranjo principal implícito (ver normalizarArranjos no service).
  //
  // Cada arranjo é um bloco independente de geração: seu próprio conjunto de painéis
  // (1+ modelos) + inversor. Usado para projetos heterogêneos e para Ampliação de Usina,
  // onde o arranjo "existente/executado" fica congelado (somente_leitura) e um novo
  // arranjo "ampliacao" é aberto para edição.
  arranjos: [{
    id:            { type: String, default: null },
    rotulo:        { type: String, default: null },     // ex.: "Arranjo A", "Existente", "Ampliação"
    tipo: {                                              // papel do arranjo no projeto
      type: String,
      enum: ['principal', 'existente', 'ampliacao', 'secundario'],
      default: 'principal',
    },
    somente_leitura: { type: Boolean, default: false }, // arranjo congelado (ex.: usina executada)
    // P0-FV-ENGINEERING-WORKFLOW-CONSOLIDATION-01 (ADITIVO) — fornecedor/distribuidor
    // por arranjo (Fase 3) + orçamento original do distribuidor (Fase 4, apenas
    // armazenamento, SEM OCR). Projetos legados lêem null sem erro.
    fornecedor: {
      nome:        { type: String, default: null },   // Aldo, Genyx, Canal Solar, SolarZ, Sou Energy, ...
      contato:     { type: String, default: null },
      observacoes: { type: String, default: null },
    },
    orcamento_distribuidor: {
      nome:            { type: String, default: null },   // nome do arquivo
      tipo:            { type: String, default: null },   // pdf | xlsx | imagem
      tamanho:         { type: Number, default: null },
      data_upload:     { type: Date,   default: null },
      conteudo_base64: { type: String, default: null },   // dataURL (armazenamento, sem OCR)
    },
    paineis: [{
      id: String, marca: String, fabricante: String, modelo: String, tipo: String,
      potencia_w: Number, quantidade: Number,
      origem_bind: { type: String, default: null },
      // Só no sistema EXISTENTE (14/12/2026): 'mantido' continua instalado; 'desinstalado' sai (retirado ou
      // substituído). null = mantido (legado). Desinstalado não soma na instalação final.
      situacao: { type: String, enum: ['mantido', 'desinstalado', null], default: null },
      equipamento_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Equipamento', default: null },
    }],
    inversores: [{                                       // múltiplos inversores por arranjo
      id: String, marca: String, fabricante: String, modelo: String, tipo: String,
      potencia_kw: Number, fases: Number, quantidade: { type: Number, default: 1 },
      origem_bind: { type: String, default: null },
      // Só no sistema EXISTENTE (14/12/2026): 'mantido' continua instalado; 'desinstalado' sai (retirado ou
      // substituído). null = mantido (legado). Desinstalado não soma na instalação final.
      situacao: { type: String, enum: ['mantido', 'desinstalado', null], default: null },
      equipamento_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Equipamento', default: null },
    }],
    // Otimizadores de potência (2026-12-21, topologia 'otimizador'). Legado lê undefined.
    // `quantidade` = placas ÷ `modulos_por_otimizador` (1 = 1/1, 2 = 2/1), gravada com a composição.
    otimizadores: {
      type: [new mongoose.Schema({
        id: String, marca: String, modelo: String,
        potencia_w: { type: Number, default: null },
        quantidade: { type: Number, default: null },
        modulos_por_otimizador: { type: Number, enum: [1, 2], default: 1 },
        equipamento_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Equipamento', default: null },
      }, { _id: false })],
      default: undefined,
    },
    // P1-PROJETO-AMPLIACAO-MULTIINVERSOR-IMPLEMENT-01 — BESS por arranjo (FV+BESS)
    baterias: [{
      id: String, marca: String, fabricante: String, modelo: String,
      capacidade_kwh: Number, quantidade: { type: Number, default: 1 },
      equipamento_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Equipamento', default: null },
    }],
    // origem: como o arranjo surgiu (original do projeto ou de uma ampliação)
    origem: { type: String, enum: ['original', 'ampliacao'], default: 'original' },
    // topologia elétrica do arranjo (inferida ou definida)
    topologia: {
      type: String,
      enum: ['string', 'micro', 'hibrido', 'off-grid', 'otimizador', 'bess', null],
      default: null,
    },
    // FASE 3 — configuração elétrica POR ARRANJO (string e/ou micro)
    configuracao_eletrica: {
      n_mppts:           { type: Number, default: null },  // string
      strings_por_mppt:  { type: Number, default: null },  // string
      tensao_string_v:   { type: Number, default: null },  // string
      n_microinversores: { type: Number, default: null },  // micro (legado: UM modelo)
      entradas_por_micro:{ type: Number, default: null },  // micro (legado: UM modelo)
      // FV-DOM-031 (decisão 1) — topologia de MICROINVERSOR por MODELO.
      // Os dois campos acima são escalares por arranjo e só descrevem uma
      // composição de um modelo só. `micros[]` é ADITIVO: cada modelo tem sua
      // quantidade, seu envelope de entradas e sua distribuição de módulos.
      //
      // Modelo A: 4 un. × 4 entradas × 1 módulo/entrada → distribuicao [4,4,4,4]
      // Modelo B: 2 un. × 2 entradas × 1 módulo/entrada → distribuicao [2,2]
      //
      // NÃO usa MPPT/strings (decisão 5): a topologia do micro é
      // `microinversor → entradas → módulos`. Projetos legados leem undefined.
      micros: {
        type: [new mongoose.Schema({
          equipamento_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Equipamento', default: null },
          marca:          { type: String, default: null },
          modelo:         { type: String, default: null },
          quantidade:          { type: Number, default: null },
          entradas_por_micro:  { type: Number, default: null },
          modulos_por_entrada: { type: Number, default: null },
          // Módulos em CADA micro, na ordem. Comprimento = `quantidade`.
          distribuicao: { type: [Number], default: undefined },
          // Sprint E — AGRUPAMENTO dos micros em ramais CA e a fase de cada um.
          //
          // Por que persiste, se INV-58 proíbe derivado em campo paralelo: isto
          // NÃO é derivado de outro campo do projeto — é a configuração que o
          // sistema propõe e o operador VALIDA, e a fase de cada ramal é uma
          // decisão de instalação que nenhuma fórmula recupera depois. Mesmo
          // estatuto de `distribuicao`, que já persistia pelo mesmo motivo.
          //
          // `micros` guarda ÍNDICES (1..N) dentro de `distribuicao`, não cópia
          // dos dados do micro: duplicar ficha técnica criaria segunda fonte.
          // Obsolescência é detectada na leitura (`planoObsoleto`), não escondida.
          arranjos: {
            type: [new mongoose.Schema({
              micros: { type: [Number], default: undefined },
              fase:   { type: String, enum: ['L1', 'L2', 'L3', null], default: null },
            }, { _id: false })],
            default: undefined,
          },
        }, { _id: false })],
        default: undefined,
      },
      /**
       * ── LEGACY · F-04 ──────────────────────────────────────────────────────
       *
       * Topologia STRING por arranjo. Nasceu na P0-ARRANJO-ELECTRICAL-ISOLATION-01
       * para superar a limitação de `engenharia_eletrica.arranjo` ser único por
       * projeto, e tem a mesma forma dele.
       *
       * NÃO É FONTE DE VERDADE DE ENGENHARIA. Não participa de dimensionamento,
       * compatibilidade, unifilar nem orçamento. A auditoria da F-04 mediu:
       * escrita e leitura acontecem SÓ na tela `GerenciadorArranjos`, num
       * circuito fechado, e os 589 projetos do acervo têm estes campos vazios.
       * O Core lê topologia string de `engenharia_eletrica.arranjo`, e apenas
       * de lá — `dominio/potencia`, `dominio/unifilar` e o portão de
       * integridade dizem isso por extenso.
       *
       * `micros[]` acima é OUTRA COISA: é a fonte canônica da topologia de
       * MICROINVERSOR, consumida pelo domínio inteiro. Não confundir os dois
       * blocos só porque moram no mesmo subdocumento.
       *
       * ── Direção arquitetural ───────────────────────────────────────────────
       * Topologia PERTENCE ao arranjo, e o destino é justamente este campo. A
       * migração dos consumidores do Core (potência, unifilar, integridade,
       * EtapaMppt, ConfiguradorArranjoFV) é sprint própria, com testes de
       * equivalência, e só então a escrita LEGACY para. Até lá, esta estrutura
       * fica ISOLADA: a UX que já a usa continua funcionando, e nenhum
       * consumidor novo do Core pode lê-la — há guard para isso.
       *
       * ── F10 · Evidência do requisito, medida no acervo ─────────────────────
       * A F-04 registrou que os 589 projetos têm estes campos vazios, e isso
       * continua verdade: `arranjos[].configuracao_eletrica.mppts` segue em
       * 0/589. Mas a F10 mediu o que faltava — se o CASO DE USO existe:
       *
       *   projetos com mais de um arranjo .................... 5
       *   destes, com modelos de inversor DIFERENTES por arranjo  4
       *   destes, já persistindo `compatibilidade` por arranjo ... 0
       *
       * CORREÇÃO (F11-AUDIT): a F10 registrou "2" nesta última linha. Estava
       * errado. O que a F10 mediu foi a lista de CHAVES de `configuracao_eletrica`,
       * e o Mongoose materializa os defaults — a chave `compatibilidade` existe
       * em todos, com valor `null`. Inspecionado o VALOR, nenhum dos 5 projetos
       * persiste compatibilidade por arranjo.
       *
       * São propostas reais, não fixtures: "Mercado Avelino" (Huawei
       * SUN2000-60KTL-M0 + Solplanet ASW50K-LT-G2), "Sistema FV 131.29 kWp"
       * (Huawei 60K + 50K), "Sistema FV novo kWp" (3 arranjos), "Ampliação" e
       * "Wagner Hoymiles + tcl".
       *
       * Leitura honesta disso: o requisito funcional de multiarranjo está
       * COMPROVADO — o negócio já vende sistemas assim. O que NÃO está
       * comprovado é que o domínio o suporta ponta a ponta. Por isso a F10
       * decidiu manter esta estrutura como LEGACY isolado e não preparar
       * adapter dormente: migrar agora misturaria arquitetura de persistência
       * com implementação de multiarranjo, que é outro problema.
       *
       * `MULTIPLOS_INVERSORES` (dominio/unifilar/integridade.js) permanece —
       * é proteção válida enquanto o desenho representar um inversor só, e
       * removê-lo não "habilita" multiarranjo, apenas cala o aviso.
       *
       * O sprint de migração deve começar por uma auditoria de capacidade
       * nesta ordem, não pela persistência:
       *   persistência → engenharia → compatibilidade → potência → unifilar
       *   → orçamento → homologação
       */
      num_mppts_usados:              { type: Number, default: null },
      total_modulos:                 { type: Number, default: null },
      quantidade_modulos_por_string: { type: Number, default: null },
      quantidade_strings_paralelo:   { type: Number, default: null },
      mppts: {
        type: [new mongoose.Schema({
          mppt:               { type: Number, default: null },
          strings_paralelo:   { type: Number, default: null },
          modulos_por_string: { type: Number, default: null },
          total_modulos:      { type: Number, default: null },
          entradas: {
            type: [new mongoose.Schema({
              entrada: { type: Number, default: null },
              strings: {
                type: [new mongoose.Schema({ modulos: { type: Number, default: 0 } }, { _id: false })],
                default: undefined,
              },
            }, { _id: false })],
            default: undefined,
          },
        }, { _id: false })],
        default: undefined,
      },
      // engenharia por arranjo (clima + resultado de compatibilidade) — flexível
      clima_utilizado: { type: mongoose.Schema.Types.Mixed, default: null },
      compatibilidade: { type: mongoose.Schema.Types.Mixed, default: null },
    },
    // FASE 4 — dimensionamento POR ARRANJO (cache; recalculado pelo service)
    dimensionamento: {
      potencia_kwp:       { type: Number, default: null },
      geracao_mensal_kwh: { type: Number, default: null },
      n_modulos:          { type: Number, default: null },
      n_inversores:       { type: Number, default: null },
    },
    potencia_kwp:        { type: Number, default: null }, // potência DC do arranjo
    potencia_inversor_kw:{ type: Number, default: null }, // potência AC do arranjo
    observacao:          { type: String, default: null },
  }],

  strings: [{
    id: String,
    numero: Number,
    paineis: Number,
    potencia_total_w: Number,
    tensao_voc: Number,
  }],
  bess: {
    presente: { type: Boolean, default: false },
    capacidade_kwh: Number,
    tipo: String,
    marca: String,
  },
  financeiro: {
    custo_total_r: Number,
    custo_painel_r: Number,
    custo_inversor_r: Number,
    custo_estrutura_r: Number,
    custo_mao_obra_r: Number,
    custo_bess_r: Number,
    irr_pct: Number,
    npv_r: Number,
    payback_anos: Number,
    geracao_25anos_kwh: Number,
    economia_25anos_r: Number,
  },
  homologacao: {
    status: {
      type: String,
      enum: ['rascunho', 'enviado', 'analise', 'aprovado', 'conectado'],
      default: 'rascunho',
    },
    data_envio: Date,
    concessionaria: String,
    documento_memorial: String,
    documento_carta: String,
    documento_art: String,
    checklist_documentos: {
      memoria_descritivo: Boolean,
      carta_concessionaria: Boolean,
      art: Boolean,
      projeto_execucao: Boolean,
      anotacao_responsavel: Boolean,
      laudo_conformidade: Boolean,
    },
    // S9.0 — Homologação Assistida (aditivo, não substitui o `status` legado)
    status_homologacao: {
      type: String,
      enum: ['nao_iniciado', 'em_preparacao', 'pendente_documentacao', 'pendente_engenharia', 'pendente_concessionaria', 'homologado', 'reprovado', null],
      default: null,
    },
    historico_status: [{
      em: { type: Date, default: Date.now },
      de: String, para: String, por: String, motivo: String,
    }],
    iniciada_em: Date,
    iniciada_por: String,
    concluida_em: Date,
    concluida_por: String,
    // P1-CENTRAL-HOMOLOGACAO-MVP — protocolo da concessionária (aditivo, opcional)
    numero_protocolo: { type: String, default: null },
    protocolo_atualizado_em: { type: Date, default: null },
    protocolo_historico: [{
      em: { type: Date, default: Date.now },
      valor: String,
      por: String,
    }],
    // P1-NEW01-HOMOLOGACAO-PERSISTENCE-FIX-01 (ADITIVO) — elimina o Map() legado.
    // Checklist de documentos da homologação agora PERSISTE no Mongo (antes ficava
    // em memória de processo, write-only). Mixed: { documentos:[{nome,concluido,...}],
    // observacoes, status, atualizado_em }. Legado lê null → GET gera template.
    checklist: { type: mongoose.Schema.Types.Mixed, default: null },
    // Campos do status legado (rota /status, sem uso na UI) — migrados p/ Mongo:
    art_numero:     { type: String, default: null },
    data_aprovacao: { type: Date,   default: null },
    // 2026-12-05 — folha de homologação: motivo da solicitação e dados que o
    // sistema não tem em outro lugar (padrão de entrada, endereço em partes…).
    // Validada em dominio/homologacao/folhaHomologacao.js (CAMPOS_FOLHA).
    folha: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  observacoes: String,

  // ─── FV-DOM-047 · Conexão física da usina ──────────────────────────────────
  //
  // O FATO de a usina estar ligada à rede. Não é máquina de estado, e não é
  // homologação: homologação é a resposta da concessionária ao pedido de acesso;
  // conexão é evento posterior, que depende de obra, vistoria e troca de medidor
  // (FV-DOM-044 §3, FV-DOM-041 §2.1).
  //
  // `conectada_em` É a máquina inteira: `null` = não conectada, data = conectada.
  // Sem enum, sem transição, sem estado intermediário — conexão não tem "em
  // andamento".
  //
  // O que NÃO existe aqui, por decisão medida:
  //   • `registrada_por` — o autor vive no AuditLog; o endpoint audita (FV-DOM-046);
  //   • `sem_homologacao` — é DERIVÁVEL (conectada_em × status_homologacao), e
  //     INV-58 proíbe persistir derivado. A divergência é calculada na leitura;
  //   • estado/enum — conexão é fato, não processo.
  //
  // Aditivo: `null` em todo documento existente. Nenhum projeto muda de
  // comportamento, e `homologacao.status = 'conectado'` permanece intocado como
  // registro histórico (FV-DOM-045/D6) — não há backfill, porque a data daquele
  // valor nunca foi gravada.
  conexao: {
    conectada_em:   { type: Date,   default: null },
    numero_medidor: { type: String, default: null },
    observacoes:    { type: String, default: null },
  },

  // P5-PROJETO-DOCUMENTOS-EXTERNOS-01 (additive) — índice de pastas externas.
  // NÃO armazena arquivos. Apenas links (OneDrive, Google Drive, SharePoint, Dropbox...).
  // Projetos legados lêem null sem nenhum erro.
  documentacao_externa: {
    pasta_principal:   { type: String, default: null },
    pasta_fotos:       { type: String, default: null },
    pasta_homologacao: { type: String, default: null },
    pasta_garantia:    { type: String, default: null },
    pasta_medicoes:    { type: String, default: null },
    observacoes:       { type: String, default: null },
  },

  // ─── S2.7: Campos v3 (additive — não alteram documentos existentes) ─────────
  // Todos opcionais/null por padrão. Documentos v2 continuam válidos.

  /** Versão do schema. v2 = legado (sem este campo). v3 = migrado/criado via wizard v2. */
  schema_version: {
    type: Number,
    default: 2,
  },

  /**
   * S1-FV-DOMAIN-MIGRATION-01 — referência ao agregado Local [AR-2].
   * ADITIVO: default null. Os subdocs `localizacao`/`telhado`/`area` permanecem
   * intocados como ESPELHO durante a migração (regra 4 — compatibilidade total).
   * Preenchido pelo backfill (projetos em edição) ou na criação (projetos novos).
   * Projetos congelados/homologados/com ART permanecem com local_ref = null
   * (permanecem no modelo legado — política de legado S1).
   */
  local_ref: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Local',
    default: null,
    index: true,
  },

  /**
   * S4A-FV-INSTALACAO-WRITE-PATH-01 — referência OPCIONAL ao Aggregate Root
   * Instalacao (nova topologia). ADITIVO: default null. Instalacao NÃO referencia
   * ProjetoFV (sem ciclo). Projetos existentes leem null e seguem 100% em Arranjo.
   * Preenchido apenas quando o frontend passar a criar Instalação (sprint futura).
   */
  instalacao_ref: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Instalacao',
    default: null,
    index: true,
  },

  /** Localização estruturada. Espelha/substitui latitude/longitude/geocoding_* flat de v2. */
  localizacao: {
    type: localizacaoV3Schema,
    default: null,
  },

  /** Dimensionamento estruturado. Espelha/expande potencia_kwp / geracao_mensal_kwh de v2. */
  dimensionamento: {
    type: dimensionamentoV3Schema,
    default: null,
  },

  /** Layout solar estruturado. Espelha/expande `telhado` de v2. */
  layout_solar: {
    type: layoutSolarV3Schema,
    default: null,
  },

  /** Proteções elétricas (DPS, disjuntores, cabos). */
  protecoes: {
    type: protecoesV3Schema,
    default: null,
  },

  /** Orçamento estruturado. Expande o subdoc `financeiro` de v2. */
  orcamento: {
    type: orcamentoV3Schema,
    default: null,
  },

  /** Proposta comercial gerada no Wizard v2 Etapa 8. */
  proposta: {
    type: propostaV3Schema,
    default: null,
  },

  /** Rastreamento de progresso no Wizard v2. */
  workflow: {
    type: workflowV3Schema,
    default: null,
  },

  /** SVG do diagrama unifilar persistido. */
  unifilar: {
    type: unifilarV3Schema,
    default: null,
  },

  /**
   * Engenharia elétrica FV (S2.11.2 — additive).
   * Persiste arranjo, clima e resultado de compatibilidade confirmados pelo usuário.
   * Projetos v2/v3 sem este campo leem null sem nenhum erro.
   */
  engenharia_eletrica: {
    type: engenhariaEletricaV3Schema,
    default: null,
  },

  /**
   * Opções de desenho do unifilar (2026-12-05). `protecao_cc`: null/'integrada'
   * = DPS e seccionadora do inversor; 'string_box' = caixa de strings no lado CC.
   */
  unifilar_opcoes: {
    protecao_cc: { type: String, enum: ['integrada', 'string_box', null], default: null },
    // Distância CA (m) inversor/junção → quadro: queda de tensão CA (2026-12-15).
    distancia_ca_m: { type: Number, min: 0, max: 1000, default: null },
  },

  /**
   * Governança técnica (S3.5 — additive).
   * Snapshots congelados, versionamento de engenharia, revisões e auditoria.
   * Projetos antigos sem este campo leem null — nada é congelado automaticamente.
   */
  governanca: {
    type: governancaV3Schema,
    default: null,
  },

  // ─── S2: Extração da conta de energia ──────────────────────────────────────
  // Schema ESTRITO no nível superior. Mixed APENAS nos campos que
  // legitimamente precisam ser heterogêneos (dados_brutos do parser).
  fatura_extracao: {
    arquivo_original_nome: { type: String, default: null },
    extraido_em: { type: Date, default: null },
    metodo: {
      type: String,
      enum: ['gemini_vision', 'pdf_parse', 'manual', null],
      default: null,
    },
    confianca: { type: Number, min: 0, max: 1, default: null },
    confirmado_pelo_usuario: { type: Boolean, default: false },

    // Campos extraídos — todos opcionais, tipos estritos
    nome: { type: String, default: null },
    cpf_cnpj: { type: String, default: null },
    telefone: { type: String, default: null },
    numero_cliente: { type: String, default: null },
    codigo_instalacao: { type: String, default: null },
    endereco: { type: String, default: null },
    bairro: { type: String, default: null },
    cep: { type: String, default: null },
    cidade: { type: String, default: null },
    estado: { type: String, default: null },
    latitude: { type: Number, default: null },
    longitude: { type: Number, default: null },

    // S2.5 — Metadados do geocoding (frontend faz, backend persiste)
    geocoding_origem: {
      type: String,
      enum: [
        'gemini_vision',        // Gemini retornou coords direto
        'nominatim_completo',   // OSM bateu com endereço completo
        'nominatim_parcial',    // OSM bateu só com rua / fragmento
        'cidade_estado',        // fallback: centróide da cidade/estado
        'usuario_manual',       // ajuste manual no mapa
        'nao_geocodificado',    // falha — coords null
        null,
      ],
      default: null,
    },
    geocoding_confianca: { type: Number, min: 0, max: 1, default: null },
    geocodificado_em: { type: Date, default: null },

    concessionaria: { type: String, default: null },
    grupo_tarifario: { type: String, default: null },     // "A" / "B"
    classificacao: { type: String, default: null },       // B1, A4, etc.
    subgrupo: { type: String, default: null },            // Residencial / Comercial...
    tipo_ligacao: { type: String, default: null },        // Monofásico / Bifásico / Trifásico
    tensao_v: { type: Number, default: null },
    demanda_contratada_kw: { type: Number, default: null },
    // Grupo A (A1–A4/AS): lido da fatura; null em Grupo B. Consumo ativo = MEDIDO (sem perda de transformação).
    modalidade_tarifaria: { type: String, enum: ['verde', 'azul', 'convencional', null], default: null },
    consumo_origem: { type: String, enum: ['historico', 'ciclo_fatura', null], default: null },
    grupo_a: {
      referencia: { type: String, default: null },
      medidor: { type: String, default: null },
      demanda_real_kw: { type: Number, default: null },
      demanda_medida_ponta_kw: { type: Number, default: null },
      demanda_medida_fora_ponta_kw: { type: Number, default: null },
      demanda_corrigida_ponta_kw: { type: Number, default: null },
      demanda_corrigida_fora_ponta_kw: { type: Number, default: null },
      demanda_faturada_kw: { type: Number, default: null },
      ultrapassagem_kw: { type: Number, default: null },
      consumo_ativo_ponta_kwh: { type: Number, default: null },
      consumo_ativo_fora_ponta_kwh: { type: Number, default: null },
      perda_transformacao_pct: { type: Number, default: null },
      reativo_ponta_kvarh: { type: Number, default: null },
      reativo_fora_ponta_kvarh: { type: Number, default: null },
      reativo_excedente_ponta_kvarh: { type: Number, default: null },
      reativo_excedente_fora_ponta_kvarh: { type: Number, default: null },
      fator_potencia_medido: { type: Number, default: null },
      tarifa_ponta_kwh: { type: Number, default: null },
      tarifa_fora_ponta_kwh: { type: Number, default: null },
      tarifa_demanda_kw: { type: Number, default: null },
      dias_ciclo: { type: Number, default: null },
    },

    consumo_mensal_kwh: { type: Number, default: null },
    media_anual_kwh: { type: Number, default: null },
    historico_12meses: [{
      mes: { type: String },
      consumo: { type: Number },
    }],
    periodo_meses: { type: Number, default: null },

    valor_total_r: { type: Number, default: null },
    valor_kwh: { type: Number, default: null },
    irradiancia_local: { type: Number, default: null },

    // Heterogêneo (snapshot do que o parser retornou — para auditoria/reprocessamento)
    dados_brutos: { type: mongoose.Schema.Types.Mixed, default: null },
  },

  // ─── FV-DOM-042 · Extração do Parecer de Acesso ────────────────────────────
  //
  // Envelope PRÓPRIO, irmão de `fatura_extracao` e nunca o mesmo campo (D7).
  // Os dois documentos afirmam sobre os mesmos assuntos — nome, CPF, número de
  // cliente, concessionária, ligação, tensão — e misturá-los apagaria a ORIGEM
  // de cada afirmação, que é justamente o que a decisão D4 exige preservar:
  // nada é sobrescrito em silêncio, e divergência vira conflito declarado.
  //
  // `confirmado_pelo_usuario` é o portão: até ser `true`, o conteúdo de `dados`
  // é CANDIDATO e não alimenta o fluxo. Extração de LLM não é determinística
  // (FV-UX-041), e por isso não entra no domínio sem um humano no meio.
  //
  // Nenhum campo aqui é escrito automaticamente a partir de um documento: o
  // parecer pertence a um ProjetoFV que já existe (D2).
  parecer_extracao: {
    arquivo_original_nome: { type: String, default: null },
    extraido_em:           { type: Date,   default: null },
    metodo: {
      type: String,
      // `llm_externo` só é aceito com provedor explicitamente configurado (D5).
      enum: ['manual', 'pdf_parse', 'llm_externo', null],
      default: null,
    },
    confianca: { type: Number, min: 0, max: 1, default: null },

    confirmado_pelo_usuario: { type: Boolean, default: false },
    confirmado_em:           { type: Date,   default: null },
    confirmado_por:          { type: String, default: null },

    /** `extraido` = candidato · `confirmado` = conferido por humano (D1). */
    estado: {
      type: String,
      enum: ['extraido', 'confirmado', null],
      default: null,
    },

    // Identidade do documento (D1) — promovida do payload para consulta direta.
    numero_parecer: { type: String, default: null, index: true },
    emitido_em:     { type: Date,   default: null },

    // Forma canônica de `dominio/parecer`. Mixed porque é o payload inteiro do
    // contrato (documento/cliente/uc/geracao), com listas de tamanho variável.
    dados:     { type: mongoose.Schema.Types.Mixed, default: null },
    validacao: { type: mongoose.Schema.Types.Mixed, default: null },
  },

  // ── Execução da obra (2026-12-08) ────────────────────────────────────────────
  // Datas que só a obra conhece; o resto (o que foi instalado) mora nos ativos.
  execucao: {
    inicio_em:      { type: Date,   default: null },
    conclusao_em:   { type: Date,   default: null },
    observacoes:    { type: String, default: null },
    atualizado_em:  { type: Date,   default: null },
    atualizado_por: { type: String, default: null },
  },
  // Lista de material DA OBRA (2026-12-08): o instalador ajusta pelo link e fecha.
  // Regras em dominio/obra/listaObra.js. Texto puro, sem foto.
  lista_obra: { type: mongoose.Schema.Types.Mixed, default: null },

  // ── Importação SolarMarket ───────────────────────────────────────────────────
  // Campos escritos pelo pipeline de migração SM via raw driver.
  // Declarados aqui para que o Mongoose strict mode não os stripe nas leituras.

  /** Rastreabilidade: de onde veio o documento (import_solarmarket, manual, etc.). */
  origem: {
    tipo: {
      type: String,
      enum: ['import_solarmarket', 'manual', 'import_planilha', null],
      default: null,
    },
    id_externo:       { type: String, default: null },  // UUID do projeto no SM
    data:             { type: Date,   default: null },
    lote:             { type: String, default: null },
    cliente_id_externo: { type: String, default: null },
  },

  /** Controle de fluxo da migração SM (idempotência e progresso). */
  status_migracao: {
    type: String,
    enum: ['shell_importado', 'proposta_importada', 'binding_completo', null],
    default: null,
  },

  /**
   * Snapshot completo da proposta SM migrada.
   * Contém: consumo_mensal_kwh, tarifa_kwh_r, distribuidora, potencia_kwp,
   * geracao_anual_kwh, geracao_mensal_kwh, num_modulos, num_inversores,
   * economia_anual_r, investimento_r, equipamentos[] (categoria, item, qnt, valor).
   * Raw/Mixed — estrutura vem da API SolarMarket v2.
   */
  proposta_sm: { type: mongoose.Schema.Types.Mixed, default: null },

  /** Consumo mensal médio (kWh) importado da proposta SM. */
  consumo_kwh_mes:  { type: Number, default: null },

  /** Distribuidora/concessionária importada da proposta SM. */
  distribuidora:    { type: String, default: null },

  /** Tarifa de energia (R$/kWh) importada da proposta SM. */
  valor_kwh:        { type: Number, default: null },

}, {
  timestamps: true,
  // strict permanece TRUE (default). Apenas dados_brutos e proposta_sm são Mixed.
})

/**
 * FV-DOM-032 (regra 8) — no máximo UMA opção aceita por grupo de proposta.
 *
 * Índice PARCIAL: só indexa documentos que já foram aceitos, então as opções
 * não escolhidas convivem sem colidir — exatamente o padrão que o `Orcamento`
 * usa em `unico_aprovado_por_projeto`.
 *
 * A regra vive no BANCO, não só no serviço: duas requisições simultâneas de
 * aceite em opções irmãs seriam ambas válidas na leitura e o índice é o que
 * garante que só uma vence.
 */
projetoFVSchema.index(
  { proposta_grupo_id: 1 },
  {
    unique: true,
    name: 'unica_opcao_aceita_por_proposta',
    partialFilterExpression: { 'proposta_aceite.aceita': true },
  },
)

/** Listar as irmãs de um grupo, na ordem em que devem aparecer. */
projetoFVSchema.index({ proposta_grupo_id: 1, opcao_numero: 1 })

export const ProjetoFV = mongoose.model('ProjetoFV', projetoFVSchema)
