/**
 * Leitor.js — 2026-12-13 (etapa 4)
 * leitor_casos: fichas com valores aprovados por uma pessoa (o "gabarito").
 * leitor_placar: cada medição do leitor contra os casos.
 */
import mongoose from 'mongoose'

const ErroConhecidoSchema = new mongoose.Schema({
  key: String, label: String, lido: mongoose.Schema.Types.Mixed, esperado: mongoose.Schema.Types.Mixed, em: Date,
}, { _id: false })

const CasoSchema = new mongoose.Schema({
  equipamento_id: { type: mongoose.Schema.Types.ObjectId, required: true, unique: true },
  tipo: { type: String, required: true },
  fabricante: String,
  fabricante_chave: { type: String, index: true },
  modelo: String,
  potencia_wp: { type: Number, default: null },   // módulo: escolhe a coluna da ficha
  url: { type: String, required: true },
  sha256: { type: String, default: null },
  esperado: { type: mongoose.Schema.Types.Mixed, default: {} },
  origem: { type: String, default: 'ficha_guardada' },   // ficha_guardada | safira_aprovada
  erros_conhecidos: { type: [ErroConhecidoSchema], default: [] },   // do último placar sem correções
  ultimo_placar: { type: mongoose.Schema.Types.Mixed, default: null },
}, { timestamps: { createdAt: 'criado_em', updatedAt: 'atualizado_em' }, collection: 'leitor_casos' })

const PlacarSchema = new mongoose.Schema({
  em: { type: Date, default: Date.now },
  versao: String,
  com_dicas: { type: Boolean, default: false },
  resumo: mongoose.Schema.Types.Mixed,
  casos: mongoose.Schema.Types.Mixed,
  // Medição pela tela da Safira contra o gabarito (2027-01-01); null = placar antigo, por linha de comando.
  origem: { type: String, default: null, index: true },   // 'gabarito'
  status: { type: String, default: null },                // rodando | concluida | falhou
  amostra: { type: Boolean, default: false },
  total: { type: Number, default: 0 },
  feitas: { type: Number, default: 0 },
  atualizado_em: { type: Date, default: null },
  versao_leitor: { type: String, default: null },
  custo: { type: mongoose.Schema.Types.Mixed, default: null },   // { pedidos, entrada, saida, reais }
  por: { type: String, default: null },
  erro: { type: String, default: null },
}, { collection: 'leitor_placar' })

export const LeitorCaso = mongoose.models.LeitorCaso || mongoose.model('LeitorCaso', CasoSchema)
export const LeitorPlacar = mongoose.models.LeitorPlacar || mongoose.model('LeitorPlacar', PlacarSchema)
