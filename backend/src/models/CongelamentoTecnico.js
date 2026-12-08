import mongoose from 'mongoose'

/**
 * CongelamentoTecnico — 2026-12-07.
 *
 * Fotografia IMUTÁVEL do unifilar e do memorial de cálculo num marco do
 * projeto: homologação enviada à concessionária ou Projeto Executivo emitido.
 * O que foi entregue fica guardado como foi entregue, mesmo que o projeto mude
 * depois. Coleção própria para não engordar o documento do ProjetoFV (o SVG
 * tem dezenas de kB por revisão).
 *
 * Só se acrescenta: nunca se edita nem se apaga um congelamento.
 */
const congelamentoTecnicoSchema = new mongoose.Schema({
  empresa_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Empresa', default: null, index: true },
  projeto_id: { type: mongoose.Schema.Types.ObjectId, ref: 'ProjetoFV', required: true, index: true },
  marco: { type: String, enum: ['homologacao_enviada', 'executivo_emitido', 'as_built'], required: true },
  /** Revisão por marco: 0, 1, 2… (Rev 00 é a primeira emissão). */
  revisao: { type: Number, required: true },
  criado_em: { type: Date, default: () => new Date() },
  criado_por: { type: String, default: null },
  hash: { type: String, required: true },
  situacao: { type: String, default: null },  // situação do memorial no instante do congelamento
  unifilar_svg: { type: String, default: null },
  especificacoes: { type: mongoose.Schema.Types.Mixed, default: null },
  memorial: { type: mongoose.Schema.Types.Mixed, default: null },
  /** Executivo (2026-12-08): lista de material como estava na emissão — o campo recebe esta, não a de hoje. */
  lista_material: { type: mongoose.Schema.Types.Mixed, default: null },
  /** As-Built: o que foi instalado (série, datalogger, comissionamento; nunca a senha). */
  ativos: { type: mongoose.Schema.Types.Mixed, default: null },
  /** As-Built: de qual revisão do Executivo partiu. */
  executivo_revisao: { type: Number, default: null },
}, { collection: 'congelamentos_tecnicos', versionKey: false })

congelamentoTecnicoSchema.index({ projeto_id: 1, marco: 1, revisao: 1 }, { unique: true })

export const CongelamentoTecnico = mongoose.models.CongelamentoTecnico
  || mongoose.model('CongelamentoTecnico', congelamentoTecnicoSchema)
