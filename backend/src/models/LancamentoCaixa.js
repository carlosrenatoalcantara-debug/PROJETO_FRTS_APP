import mongoose from 'mongoose'

/**
 * LancamentoCaixa — uma linha do livro caixa da opção aceita (2026-12-02).
 * Regras em dominio/caixa/livroCaixa.js. Nada se edita nem se apaga: só a
 * transição previsto → realizado e o estorno (lançamento inverso) alteram o livro.
 */
const LancamentoCaixaSchema = new mongoose.Schema({
  empresa_id:  { type: mongoose.Schema.Types.ObjectId, ref: 'Empresa', default: null, index: true },
  projeto_ref: { type: mongoose.Schema.Types.ObjectId, ref: 'ProjetoFV', required: true, index: true },
  grupo_id:    { type: mongoose.Schema.Types.ObjectId, default: null },

  tipo:      { type: String, enum: ['receita', 'despesa'], required: true },
  categoria: { type: String, required: true },
  descricao: { type: String, required: true, maxlength: 220 },
  valor_r:   { type: Number, required: true },         // negativo só em estorno/desconto de quitação
  valor_previsto_r: { type: Number, default: null },   // quando realizado por valor diferente
  situacao:  { type: String, enum: ['previsto', 'realizado'], required: true },
  data:      { type: Date, default: null },

  fornecedor:  { type: String, default: null, maxlength: 120 },
  comprovante: { type: String, default: null, maxlength: 300 },  // nº NF/recibo ou link
  observacao:  { type: String, default: null, maxlength: 500 },

  fora_do_caixa: { type: Boolean, default: false },   // kit pago direto ao distribuidor
  origem:        { type: String, enum: ['orcamento', 'manual', 'estorno', 'quitacao'], required: true },
  passo_trilha:  { type: String, default: null },     // equipamento | parte1 | parte2

  estornado:    { type: Boolean, default: false },
  estorno_de:   { type: mongoose.Schema.Types.ObjectId, default: null },
  estornado_por_ref: { type: mongoose.Schema.Types.ObjectId, default: null },
  quitacao_id:  { type: String, default: null },

  criado_por:      { type: String, default: null },
  criado_por_nome: { type: String, default: null },
  realizado_em:    { type: Date, default: null },     // quando foi registrado como realizado
  realizado_por:   { type: String, default: null },
  realizado_por_nome: { type: String, default: null },
}, { timestamps: { createdAt: 'criado_em', updatedAt: 'atualizado_em' }, collection: 'lancamentos_caixa' })

LancamentoCaixaSchema.index({ projeto_ref: 1, criado_em: 1 })

export const LancamentoCaixa = mongoose.models.LancamentoCaixa
  || mongoose.model('LancamentoCaixa', LancamentoCaixaSchema)
export default LancamentoCaixa
