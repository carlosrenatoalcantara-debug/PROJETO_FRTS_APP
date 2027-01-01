/**
 * FichaDistribuidor.js — 2027-01-01
 * fichas_distribuidor: o que já foi feito com a ficha de cada produto do distribuidor.
 * leituras_distribuidor: cada leva de leitura (andamento e custo).
 */
import mongoose from 'mongoose'

const FichaSchema = new mongoose.Schema({
  origem: { type: String, default: 'belenus' },
  sku: { type: String, required: true },
  descricao: String,
  tipo: String,
  // lida | ja_tenho | sem_ficha | nao_bateu (a ficha não traz a potência do produto) | erro
  estado: { type: String, required: true },
  url: { type: String, default: null },
  modelos: { type: [String], default: [] },
  propostas: { type: Number, default: 0 },
  cadastrados: { type: Number, default: 0 },   // entraram no catálogo sozinhos (ficha provada)
  motivo: { type: String, default: null },
  em: { type: Date, default: Date.now },
}, { collection: 'fichas_distribuidor' })
FichaSchema.index({ origem: 1, sku: 1 }, { unique: true })

const LeituraSchema = new mongoose.Schema({
  origem: { type: String, default: 'belenus' },
  status: { type: String, default: 'rodando', index: true },   // rodando | concluida | falhou
  em: { type: Date, default: Date.now },
  atualizado_em: { type: Date, default: Date.now },
  por: { type: String, default: null },
  total: { type: Number, default: 0 },
  feitas: { type: Number, default: 0 },
  lidas_pela_ia: { type: Number, default: 0 },
  propostas: { type: Number, default: 0 },
  cadastrados: { type: Number, default: 0 },
  custo: { type: mongoose.Schema.Types.Mixed, default: null },   // { pedidos, entrada, saida, reais }
  erro: { type: String, default: null },
}, { collection: 'leituras_distribuidor' })

export const FichaDistribuidor = mongoose.models.FichaDistribuidor || mongoose.model('FichaDistribuidor', FichaSchema)
export const LeituraDistribuidor = mongoose.models.LeituraDistribuidor || mongoose.model('LeituraDistribuidor', LeituraSchema)
