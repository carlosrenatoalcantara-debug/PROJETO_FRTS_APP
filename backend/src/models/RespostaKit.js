import mongoose from 'mongoose'

/**
 * RespostaKit — uma proposta de kit recebida para um pedido — P1-COT-RESP-01.
 * Cada envio é uma versão nova; nenhuma é apagada. Ausente é null.
 */
const num = { type: Number, default: null }
const txt = { type: String, default: null }
const sn = { type: Boolean, default: null }
const id = { type: mongoose.Schema.Types.ObjectId, default: null }

const Dados = new mongoose.Schema({
  topologia: { type: String, enum: ['string', 'micro', null], default: null },
  modulos: { type: [new mongoose.Schema({ marca: txt, modelo: txt, potencia_wp: num, quantidade: num, equipamento_id: id }, { _id: false })], default: [] },
  inversores: { type: [new mongoose.Schema({ marca: txt, modelo: txt, potencia_kw: num, quantidade: num, equipamento_id: id }, { _id: false })], default: [] },
  estrutura: sn, cabos: sn, protecoes: sn,
  kwp_informado: num, valor_kit: num, frete: num, total: num, valor_avista: num, prazo_dias: num,
  validade_em: txt, emitido_em: txt, numero: txt, observacao: txt,
}, { _id: false })

const s = new mongoose.Schema({
  empresa_id:  { type: mongoose.Schema.Types.ObjectId, ref: 'Empresa', default: null, index: true },
  cotacao_id:  { type: mongoose.Schema.Types.ObjectId, ref: 'CotacaoMaterial', required: true },
  versao:      { type: Number, required: true },
  origem:      { type: String, enum: ['link', 'anexo', 'digitada', 'lista'], required: true },
  arquivo_id:  { type: mongoose.Schema.Types.ObjectId, ref: 'ArquivoCotacao', default: null },
  // Um arquivo pode trazer mais de um kit: 1 = o primeiro, 2 = "outro kit deste arquivo"…
  parte:       { type: Number, default: 1 },
  chave:       { type: String, required: true },   // hash do arquivo + parte, ou a do formulário digitado
  estado:      { type: String, enum: ['recebida', 'processando', 'em_conferencia', 'falha_leitura', 'aprovada', 'rejeitada'], required: true },
  lendo_desde: { type: Date, default: null },
  tentativas:  { type: Number, default: 0 },
  motivo:      txt,                                  // da falha de leitura, em português
  paginas:     num,
  lido:        { origens: { type: mongoose.Schema.Types.Mixed, default: null }, avisos: { type: [String], default: [] } },
  dados:       { type: Dados, default: () => ({}) },
  // Preço novo do MESMO kit: a pessoa disse qual ficou no lugar. Arquivo novo, sozinho, não substitui nada.
  substituida_por: id,
  recebida_em: { type: Date, default: Date.now },
  aprovada:    { em: { type: Date, default: null }, por: txt, confirmou: { type: [String], default: [] } },
  aplicada:    { inicio: { type: Date, default: null }, em: { type: Date, default: null }, por: txt, projeto_id: id, rotulo: txt },
}, { collection: 'respostas_kit', timestamps: { createdAt: 'criado_em', updatedAt: 'atualizado_em' }, minimize: false })

s.index({ cotacao_id: 1, versao: 1 }, { unique: true })
s.index({ cotacao_id: 1, chave: 1 }, { unique: true })   // reenvio do mesmo arquivo não duplica

export const RespostaKit = mongoose.model('RespostaKit', s)
