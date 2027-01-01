/**
 * SafiraEstudo.js — 2027-01-01
 * O que a Safira já estudou por conta própria, um documento por assunto (`_id`):
 *   mppt:<id do equipamento> · marca:<tipo>:<marca> · modelo:<tipo>:<marca>:<modelo> · fila:<id da proposta> · catalogo:<id do equipamento>
 */
import mongoose from 'mongoose'

const Schema = new mongoose.Schema({
  _id: { type: String },
  assunto: { type: String, required: true, index: true },   // mppt | marca | modelo | fila | catalogo
  // mppt e catalogo: confere|indicio|diverge|inconclusivo · marca: lida · modelo: novo|cadastrado|fila|sem_ficha|ja_tenho|erro
  // fila: cadastrado|fica
  estado: { type: String, required: true, index: true },
  tipo: String,
  fabricante: String,
  modelo: String,
  potencia: { type: Number, default: null },
  equipamento_id: { type: String, default: null },
  versao: { type: String, default: null },       // tabela de MPPTs conferida; mudou no cadastro → confere de novo
  diferencas: { type: [String], default: [] },
  fonte: { type: String, default: null },
  motivo: { type: String, default: null },
  em: { type: Date, default: Date.now },
}, { collection: 'safira_estudos' })

export const SafiraEstudo = mongoose.models.SafiraEstudo || mongoose.model('SafiraEstudo', Schema)
