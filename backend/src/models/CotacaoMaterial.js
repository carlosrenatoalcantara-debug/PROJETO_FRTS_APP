import mongoose from 'mongoose'

/**
 * CotacaoMaterial — 2026-12-08. Um pedido de cotação da lista de material de
 * UMA revisão do Executivo a UM fornecedor, com o link de resposta sem login
 * (só o hash do token fica no banco). O fornecedor preenche preço por item,
 * prazo e frete; a engenharia compara os fornecedores lado a lado.
 *
 * Não confundir com `Cotacao` (premissas comerciais da proposta FV).
 */
const ItemSchema = new mongoose.Schema({
  id:         { type: String, required: true },
  grupo:      { type: String, default: null },
  descricao:  { type: String, required: true },
  unidade:    { type: String, default: null },
  quantidade: { type: Number, default: null },
  nota:       { type: String, default: null },
  material_id:{ type: String, default: null },   // Catálogo Mestre (2027-01-02)
}, { _id: false })

const PrecoSchema = new mongoose.Schema({
  id:             { type: String, required: true },
  valor_unitario: { type: Number, default: null },
  disponivel:     { type: Boolean, default: true },
  observacao:     { type: String, default: null },
  // Do orçamento anexado (2027-01-02): `alternativa` = produto diferente do pedido.
  alternativa:      { type: Boolean, default: false },
  descricao_loja:   { type: String, default: null },
  quantidade_cotada:{ type: Number, default: null },
}, { _id: false })

const CotacaoMaterialSchema = new mongoose.Schema({
  empresa_id:      { type: mongoose.Schema.Types.ObjectId, ref: 'Empresa', default: null, index: true },
  projeto_id:      { type: mongoose.Schema.Types.ObjectId, ref: 'ProjetoFV', required: true, index: true },
  congelamento_id: { type: mongoose.Schema.Types.ObjectId, ref: 'CongelamentoTecnico', required: true },
  revisao:         { type: Number, required: true },
  fornecedor: {
    fornecedor_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Fornecedor', required: true },
    nome:          { type: String, required: true },
    whatsapp:      { type: String, default: null },
    email:         { type: String, default: null },
  },
  itens:        { type: [ItemSchema], default: [] },
  token_hash:   { type: String, required: true, unique: true },
  expira_em:    { type: Date, required: true },
  revogado_em:  { type: Date, default: null },
  criado_por:   { type: String, default: null },
  email: {
    enviado_em: { type: Date, default: null },
    motivo:     { type: String, default: null },
  },
  resposta: {
    precos:        { type: [PrecoSchema], default: [] },
    prazo_dias:    { type: Number, default: null },
    frete:         { type: Number, default: null },
    validade_dias: { type: Number, default: null },
    observacao:    { type: String, default: null },
    respondido_em: { type: Date, default: null },
    // Orçamento em PDF/foto lido e confirmado pela engenharia (o arquivo não é guardado).
    orcamento: {
      numero:     { type: String, default: null },
      emitido_em: { type: Date, default: null },
      total:      { type: Number, default: null },
      desconto:   { type: Number, default: null },   // R$ na compra inteira: informado, fora da comparação
      por:        { type: String, default: null },
    },
  },
  escolhidos:       { type: [String], default: [] },   // itens que a pessoa decidiu comprar nesta loja
  acessos:          { type: Number, default: 0 },
  ultimo_acesso_em: { type: Date, default: null },
}, { collection: 'cotacoes_material', timestamps: { createdAt: 'criado_em', updatedAt: false } })

export const CotacaoMaterial = mongoose.model('CotacaoMaterial', CotacaoMaterialSchema)
