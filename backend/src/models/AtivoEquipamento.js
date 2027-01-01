import { protegerSenhaWifi } from '../services/ativoSeguranca.js'
import mongoose from 'mongoose'

/**
 * AtivoEquipamento — P1-ASSET-CORE-01 (FASE 1)
 *
 * O "Gêmeo Digital": registra O QUE FOI EFETIVAMENTE INSTALADO (as-built), distinto do
 * catálogo (Atlas = as-specified). Coleção própria, ligada por referência ao projeto/arranjo
 * e ao item de catálogo — NÃO altera ProjetoFV nem Atlas.
 *
 * Conforme ASSET_MODEL_ENTITY_DIAGRAM.md. Modo inicial: MÓDULOS agregados por arranjo
 * (1 ativo, quantidade=N) para evitar explosão de registros; individualização por unidade
 * fica para a sprint avançada de O&M.
 */

// P5-ATIVO-MEDICOES-01 — medições elétricas de campo (embutidas; links externos, nunca upload)
const MedicaoSchema = new mongoose.Schema({
  data:      { type: Date,   default: () => new Date() },
  tipo: {
    type: String,
    enum: ['COMISSIONAMENTO', 'GARANTIA', 'SUPORTE', 'AMPLIACAO', 'INSPECAO', 'OUTRO'],
    default: 'OUTRO',
  },
  observacao: { type: String, default: null },
  voc:        { type: Number, default: null },   // tensão em circuito aberto (V)
  isc:        { type: Number, default: null },   // corrente de curto-circuito (A)
  vac:        { type: Number, default: null },   // tensão AC (V)
  iac:        { type: Number, default: null },   // corrente AC (A)
  potencia:   { type: Number, default: null },   // potência (W)
  link_foto:  { type: String, default: null },   // link externo (OneDrive, Drive…) — nunca upload
  usuario:    { type: String, default: null },
})

const HistoricoSchema = new mongoose.Schema({
  tipo: {
    type: String,
    enum: ['criacao', 'instalacao', 'troca', 'garantia', 'manutencao', 'comissionamento', 'monitoramento', 'falha', 'inspecao', 'mudanca_status', 'medicao'],
  },
  data:        { type: Date,   default: () => new Date() },
  usuario:     { type: String, default: null },
  descricao:   { type: String, default: null },
  status_de:   { type: String, default: null },
  status_para: { type: String, default: null },
  // P1-ASSET-COMMISSIONING-01 — diffs por campo (valor anterior/novo) na trilha
  alteracoes:  { type: [{ campo: String, de: mongoose.Schema.Types.Mixed, para: mongoose.Schema.Types.Mixed }], default: undefined, _id: false },
}, { _id: false })

/** Equipamento que já existia no fabricante (EI360) e foi ligado ao cliente, sem projeto aqui. */
export const PREFIXO_VINCULO = 'ei360:'
const ehVinculo = (doc) => String(doc?.chave_origem ?? '').startsWith(PREFIXO_VINCULO)

const AtivoEquipamentoSchema = new mongoose.Schema({
  // IMPL-000 (Fase 0.5) — M-4: isolamento organizacional. Aditivo, default null.
  empresa_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Empresa', default: null, index: true },
  // ── Vínculos ────────────────────────────────────────────────────────────────
  projeto_id:     { type: mongoose.Schema.Types.ObjectId, ref: 'ProjetoFV', required() { return !ehVinculo(this) }, index: true },
  arranjo_id:     { type: String, default: null, index: true },                 // = ProjetoFV.arranjos[].id
  equipamento_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Equipamento',  default: null },
  cliente_id:     { type: mongoose.Schema.Types.ObjectId, ref: 'Cliente', default: null, required() { return ehVinculo(this) }, index: true },

  // ── Identidade física (as-built) ──────────────────────────────────────────────
  tipo: {
    type: String,
    enum: ['modulo', 'inversor', 'microinversor', 'otimizador', 'bess', 'carregador', 'medidor'],
    required: true,
    index: true,
  },
  fabricante:   { type: String, default: null },
  modelo:       { type: String, default: null },
  numero_serie: { type: String, default: null },
  qr_code:      { type: String, default: null },   // FORTE-<TIPO3>-<SEQ6> (único; imutável)
  // Modelo da etiqueta × modelo do projeto, conferido na instalação (2027-01-01).
  // { situacao, previsto, lido, em, por, resolvida_em, resolvida_por, solucao }
  conferencia_modelo: { type: mongoose.Schema.Types.Mixed, default: null },
  quantidade:   { type: Number, default: 1 },      // agregado (módulos por arranjo); 1 p/ inversor/bess

  // ── Ciclo de vida ─────────────────────────────────────────────────────────────
  status: {
    type: String,
    enum: ['planejado', 'instalado', 'operacional', 'manutencao', 'substituido', 'desativado'],
    default: 'planejado',
    index: true,
  },
  data_instalacao:      { type: Date, default: null },
  data_comissionamento: { type: Date, default: null },
  comissionado_por:     { type: String, default: null },   // P1-ASSET-COMMISSIONING-01

  // ── Garantia ────────────────────────────────────────────────────────────────
  garantia_inicio:  { type: Date, default: null },
  garantia_fim:     { type: Date, default: null },
  origem_garantia:  { type: String, default: null },   // 'manual' | 'auto_catalogo'

  // ── Conectividade (reservado; preenchido em fases futuras) ────────────────────
  conectividade: {
    mac_wifi:    { type: String, default: null },
    wifi_ssid:   { type: String, default: null },   // P1-ASSET-COMMISSIONING-01
    senha_wifi:  { type: String, default: null },   // sensível — NÃO exposto em consulta pública
    firmware:    { type: String, default: null },
    endereco_ip: { type: String, default: null },
  },

  // ── Monitoramento (P1-ASSET-MONITORING-REGISTRY-01) — repositório permanente ────
  // ADITIVO. usuario/senha são criptografados em repouso (AES-256-GCM) e NUNCA expostos.
  monitoramento: {
    portal:     { type: String, default: null },   // ex.: Solarman, SolisCloud, ShinePhone…
    plant_id:   { type: String, default: null },
    gateway_sn: { type: String, default: null },
    logger_id:  { type: String, default: null },
    usuario:    { type: String, default: null },   // SENSÍVEL — criptografado
    senha:      { type: String, default: null },   // SENSÍVEL — criptografado
    url:        { type: String, default: null },
    atualizado_em:  { type: Date, default: null },
    atualizado_por: { type: String, default: null },
  },

  // ── Substituição (cadeia de troca) ────────────────────────────────────────────
  substitui_ativo_id:       { type: mongoose.Schema.Types.ObjectId, ref: 'AtivoEquipamento', default: null },
  substituido_por_ativo_id: { type: mongoose.Schema.Types.ObjectId, ref: 'AtivoEquipamento', default: null },

  // ── Físico / contexto ─────────────────────────────────────────────────────────
  topologia:   { type: String, default: null },    // herdado do arranjo (string|micro|hibrido|bess|...)
  localizacao: { type: String, default: null },
  observacoes: { type: String, default: null },

  // ── Idempotência da geração (evita duplicidade na re-execução) ─────────────────
  chave_origem: { type: String, default: null, index: true },

  // ── Histórico (embutido) ──────────────────────────────────────────────────────
  historico: { type: [HistoricoSchema], default: [] },

  // ── Medições de campo (P5-ATIVO-MEDICOES-01) — valores elétricos + links externos ──
  medicoes: { type: [MedicaoSchema], default: [] },

  // ── Documentos (RESERVADO — não implementado nesta sprint) ────────────────────
  documentos: { type: [mongoose.Schema.Types.Mixed], default: [] },
}, { collection: 'ativos_equipamento', timestamps: true })

// Proteção transversal: qualquer documento salvo (inclusive serviços de campo) grava
// senha Wi-Fi em ciphertext. Registros legados em plaintext são migrados ao próximo save.
AtivoEquipamentoSchema.pre('save', function protegerSenhaWifiAntesDeSalvar() {
  const valor = this.conectividade?.senha_wifi
  if (valor == null || valor === '') return
  // Legado em claro, sem chave no ambiente e sem alteração da senha: não impede
  // salvar o resto (medição, status). Senha nova sem chave continua recusada.
  if (!process.env.ENCRYPTION_KEY && !this.isModified('conectividade.senha_wifi')) return
  const protegido = protegerSenhaWifi(valor, this._id)
  if (protegido !== valor) {
    this.conectividade.senha_wifi = protegido
    this.markModified('conectividade')
  }
})

// Índices (conforme diagrama): QR único, chave_origem única (idempotência), projeto+arranjo.
AtivoEquipamentoSchema.index({ qr_code: 1 },      { unique: true, partialFilterExpression: { qr_code: { $type: 'string' } } })
AtivoEquipamentoSchema.index({ chave_origem: 1 }, { unique: true, partialFilterExpression: { chave_origem: { $type: 'string' } } })
AtivoEquipamentoSchema.index({ projeto_id: 1, arranjo_id: 1 })

export const AtivoEquipamento = mongoose.models.AtivoEquipamento || mongoose.model('AtivoEquipamento', AtivoEquipamentoSchema)
export default AtivoEquipamento
