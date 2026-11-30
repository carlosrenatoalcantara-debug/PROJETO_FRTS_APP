/**
 * IrradianciaInpe — nossa base de irradiância, montada a partir do Atlas
 * Brasileiro de Energia Solar 2017 (INPE/LABREN), um registro leve por ponto
 * da grade de 0,1° (~11 km). Preenchida sob demanda: o 1º projeto de um estado
 * baixa o CSV daquele estado e grava os pontos; os seguintes só leem.
 *
 * Uso interno (dimensionamento). O cliente não recebe estes dados.
 */
import mongoose from 'mongoose'

const Serie = new mongoose.Schema({
  anual: { type: Number, required: true },                 // kWh/m²·dia
  mensal: { type: [Number], required: true },              // JAN…DEC, kWh/m²·dia
}, { _id: false })

const IrradianciaInpeSchema = new mongoose.Schema({
  _id: { type: String },                                   // `${UF}-${ID do Atlas}`
  uf: { type: String, required: true, index: true },
  lat: { type: Number, required: true },
  lon: { type: Number, required: true },
  horizontal: { type: Serie, required: true },
  inclinado: { type: Serie, default: null },               // plano inclinado na latitude
  fonte: { type: String, default: 'INPE/LABREN — Atlas Brasileiro de Energia Solar 2017' },
  importado_em: { type: Date, default: Date.now },
}, { collection: 'irradiancia_inpe', versionKey: false })

IrradianciaInpeSchema.index({ uf: 1, lat: 1, lon: 1 })

export default mongoose.models.IrradianciaInpe || mongoose.model('IrradianciaInpe', IrradianciaInpeSchema)
