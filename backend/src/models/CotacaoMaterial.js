import mongoose from 'mongoose'

/**
 * CotacaoMaterial — 2026-12-08. Um pedido de cotação da lista de material de
 * UMA revisão do Executivo a UM fornecedor, com o link de resposta sem login
 * (só o hash do token fica no banco). O fornecedor preenche preço por item,
 * prazo e frete; a engenharia compara os fornecedores lado a lado.
 *
 * P1-COT-KIT-01: `tipo: 'kit_fv'` é o pedido de KIT a um distribuidor, feito antes
 * do Executivo. Registro sem `tipo` é material (os de antes).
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

const KitSchema = new mongoose.Schema({
  numero:     { type: Number, required: true },
  codigo:     { type: String, required: true },          // KIT-1042-A
  chave:      { type: String, required: true },          // do envio: o segundo toque não duplica
  grupo_id:   { type: mongoose.Schema.Types.ObjectId, default: null },
  // Retrato do que foi pedido. Comparado com o projeto na leitura para dizer se mudou.
  requisitos: {
    kwp:      { type: Number, required: true },
    fases:    { type: String, required: true },
    tensao_v: { type: Number, required: true },
    telhado:  { tipo: { type: String, required: true }, descricao: { type: String, default: '' }, apoio: { type: String, default: null } },
  },
  topologias: { type: [String], default: [] },
  kwp_min:    { type: Number, default: null },
  kwp_max:    { type: Number, default: null },
  marca:      { type: String, default: null },
  aceita_equivalente: { type: Boolean, default: true },
  cidade:     { type: String, required: true },
  uf:         { type: String, required: true },
  mensagem:   { type: String, required: true },
  estado:     { type: String, default: 'rascunho',
    enum: ['rascunho', 'whatsapp_aberto', 'enviado_confirmado', 'respondido', 'sem_resposta', 'recusado', 'cancelado'] },
  historico:  { type: [new mongoose.Schema({ estado: String, em: Date, por: String }, { _id: false })], default: [] },
}, { _id: false })

const deMaterial = function () { return this.tipo !== 'kit_fv' }

const CotacaoMaterialSchema = new mongoose.Schema({
  tipo:            { type: String, enum: ['material', 'kit_fv'], default: 'material' },
  kit:             { type: KitSchema, default: undefined },
  empresa_id:      { type: mongoose.Schema.Types.ObjectId, ref: 'Empresa', default: null, index: true },
  projeto_id:      { type: mongoose.Schema.Types.ObjectId, ref: 'ProjetoFV', required: true, index: true },
  congelamento_id: { type: mongoose.Schema.Types.ObjectId, ref: 'CongelamentoTecnico', required: deMaterial },
  revisao:         { type: Number, required: deMaterial },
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

// Só para kit: o índice parcial não toca nas cotações de material.
const SO_KIT = { unique: true, partialFilterExpression: { tipo: 'kit_fv' } }
CotacaoMaterialSchema.index({ empresa_id: 1, 'kit.codigo': 1 }, SO_KIT)
CotacaoMaterialSchema.index({ projeto_id: 1, 'kit.chave': 1, 'fornecedor.fornecedor_id': 1 }, SO_KIT)

export const CotacaoMaterial = mongoose.model('CotacaoMaterial', CotacaoMaterialSchema)
