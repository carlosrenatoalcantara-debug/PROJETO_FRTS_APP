import mongoose from 'mongoose'

/**
 * Safira — robô que pesquisa a ficha técnica de módulos e inversores com dado
 * faltando e monta uma fila de propostas. Cadastro existente só muda com aprovação;
 * módulo usado em projeto e fora do catálogo pode nascer sozinho quando a ficha se
 * prova (`motivosParaRevisar`, 2026-12-21).
 *
 * SafiraExecucao: uma rodada (botão ou agenda semanal). Também é a trava: só
 * uma rodada por vez.
 * SafiraProposta: o que a rodada achou para um equipamento, campo a campo.
 */

export const STATUS_EXECUCAO = Object.freeze({ RODANDO: 'rodando', CONCLUIDA: 'concluida', FALHOU: 'falhou' })

export const STATUS_PROPOSTA = Object.freeze({
  PENDENTE: 'pendente',               // achou valor novo ou divergente — aguarda aprovação
  APROVADA: 'aprovada',
  REJEITADA: 'rejeitada',
  SEM_NOVIDADE: 'sem_novidade',       // a ficha só confirma o que já está no cadastro
  SEM_FICHA: 'sem_ficha',             // não achou documento na web
  ESCOLHER_MODELO: 'escolher_modelo', // a ficha traz vários modelos e nenhum casa sem dúvida
  ERRO: 'erro',
})

const ExecucaoSchema = new mongoose.Schema({
  gatilho: { type: String, enum: ['manual', 'agendada'], required: true },
  status: { type: String, enum: Object.values(STATUS_EXECUCAO), default: STATUS_EXECUCAO.RODANDO, index: true },
  iniciada_em: { type: Date, default: Date.now },
  terminada_em: { type: Date, default: null },
  disparada_por: { type: String, default: null },
  alvos: { type: Number, default: 0 },
  processados: { type: Number, default: 0 },
  resumo: { type: mongoose.Schema.Types.Mixed, default: {} },
  erro: { type: String, default: null },
}, { collection: 'safira_execucoes' })

const CampoSchema = new mongoose.Schema({
  key: String,
  label: String,
  atual: mongoose.Schema.Types.Mixed,
  proposto: mongoose.Schema.Types.Mixed,
  situacao: String,                       // novo | diverge
  // Outra versão da ficha (outro PDF do mesmo modelo) traz valor diferente.
  outra_versao_diz: { type: mongoose.Schema.Types.Mixed, default: null },
  suspeito: { type: String, default: null },   // motivo da auditoria (valor do cadastro incoerente)
}, { _id: false })

const PropostaSchema = new mongoose.Schema({
  // null em proposta de CADASTRO NOVO (ficha enviada pelo operador, modelo fora do catálogo).
  equipamento_id: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
  novo: { type: Boolean, default: false },
  // Pontos da ficha que a leitura não resolve sozinha (MPPTs com correntes diferentes…).
  alertas: { type: [String], default: [] },
  execucao_id: { type: mongoose.Schema.Types.ObjectId, default: null },
  tipo: String,
  fabricante: String,
  modelo: String,
  status: { type: String, enum: Object.values(STATUS_PROPOSTA), required: true, index: true },
  lacunas: { type: mongoose.Schema.Types.Mixed, default: {} },
  campos: { type: [CampoSchema], default: [] },
  confere: { type: Number, default: 0 },
  // Especificações lidas na ficha: a aprovação recompara com o cadastro ATUAL.
  especificacoes_ficha: { type: mongoose.Schema.Types.Mixed, default: null },
  ficha: { type: mongoose.Schema.Types.Mixed, default: null },
  fonte: { type: mongoose.Schema.Types.Mixed, default: null },
  variantes: { type: [String], default: [] },
  mensagem: { type: String, default: null },
  codigo: { type: String, default: null },   // motivo da falha (ErroFicha.codigo)
  criada_em: { type: Date, default: Date.now, index: true },
  decidida_em: { type: Date, default: null },
  decidida_por: { type: String, default: null },
  aplicados: { type: [String], default: [] },
  // Segunda fonte dos MPPTs (busca web × leitura da ficha), 2026-12-31: { situacao, diferencas, oficial, fonte, nao_conferidos, em }.
  confronto_mppt: { type: mongoose.Schema.Types.Mixed, default: null },
  // Aprovada sozinha (2027-01-01): como o cadastro estava, para poder desfazer.
  antes: { type: mongoose.Schema.Types.Mixed, default: null },
  desfeita_em: { type: Date, default: null },
}, { collection: 'safira_propostas' })

/** Um documento só: a chave que liga a aprovação automática (desligada de fábrica). */
const ConfigSchema = new mongoose.Schema({
  _id: { type: String, default: 'safira' },
  aprovar_sozinha: { type: Boolean, default: false },
  alterado_por: { type: String, default: null },
  alterado_em: { type: Date, default: null },
  // Estudo por conta própria (2027-01-01): o dono autorizou até R$ 10 por mês.
  estudo: { ligado: { type: Boolean, default: true }, limite_mes: { type: Number, default: 10 }, por: { type: String, default: null }, em: { type: Date, default: null } },
}, { collection: 'safira_config' })

export const SafiraConfig = mongoose.models.SafiraConfig || mongoose.model('SafiraConfig', ConfigSchema)
export const SafiraExecucao = mongoose.models.SafiraExecucao || mongoose.model('SafiraExecucao', ExecucaoSchema)
export const SafiraProposta = mongoose.models.SafiraProposta || mongoose.model('SafiraProposta', PropostaSchema)
