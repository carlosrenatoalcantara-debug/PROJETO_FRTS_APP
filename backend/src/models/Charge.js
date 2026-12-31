/**
 * Charge.js — Forte Charge (25/12/2026): prestação de contas dos carregadores.
 *
 * ChargeLocal       condomínio + carregadores (estações da plataforma) + unidade consumidora
 * ChargeRecarga     uma recarga (o nº da plataforma impede duplicar)
 * ChargeImportacao  par CSV + PDF recebido: totais oficiais e o que só veio no CSV
 * ChargeFatura      itens CONFERIDOS da conta de luz de um mês
 * ChargeFechamento  fotografia do mês; nunca é alterada, correção gera nova revisão
 * ChargeDocumento   contas em PDF e documentos do condomínio (chargePasta.js)
 *
 * ChargeEnvio       aviso por e-mail já feito (a chave impede repetir)
 * ChargeAcesso      login do síndico: separado dos usuários da equipe
 *
 * O telefone do motorista é gravado cifrado (security/cifraCampo.js).
 */
import mongoose from 'mongoose'
import { cifrar } from '../security/cifraCampo.js'
import { MES_VALIDO } from '../dominio/charge/util.js'

const { Schema } = mongoose
const Id = Schema.Types.ObjectId
const empresa_id = { type: Id, ref: 'Empresa', required: true, index: true }
const local_id = { type: Id, ref: 'ChargeLocal', required: true, index: true }
const mes = { type: String, required: true, match: MES_VALIDO }
const opcoes = (collection) => ({ collection, timestamps: { createdAt: 'criado_em', updatedAt: 'atualizado_em' } })

const localSchema = new Schema({
  empresa_id,
  nome:          { type: String, required: true, trim: true, maxlength: 120 },
  endereco:      { type: String, default: '', trim: true, maxlength: 300 },
  // Um ou mais. `estacao` repete o primeiro; cadastro antigo só tem ela (dominio/charge/carregadores.js).
  carregadores: { type: [new Schema({
    nome:          { type: String, required: true, trim: true, maxlength: 60 },
    estacao:       { type: String, default: '', trim: true, maxlength: 160 },   // como aparece no painel; vazia = a instalar
    estacao_chave: { type: String, required: true },
  })], default: [] },
  estacao:       { type: String, required: true, trim: true, maxlength: 160 },
  estacao_chave: { type: String, required: true },
  distribuidora: { type: String, default: '', trim: true, maxlength: 80 },
  uc:            { type: String, required: true, trim: true, maxlength: 40 },
  documento: { type: String, default: null, set: cifrar },   // CNPJ do condomínio; o titular da conta pode ser outro
  contato:   { type: String, default: null, set: cifrar },   // síndico: nome, telefone e e-mail, JSON cifrado
  titular_nome:  { type: String, default: '', trim: true, maxlength: 160 },
  classificacao: { type: String, default: '', trim: true, maxlength: 160 },
  fornecimento:  { type: String, default: '', trim: true, maxlength: 80 },
  // Para baixar a conta no site da concessionária. O documento é gravado cifrado.
  codigo_cliente:    { type: String, default: '', trim: true, maxlength: 40 },
  titular_documento: { type: String, default: null, set: cifrar },
  // Para onde vai a restituição (Pix ou conta bancária): JSON cifrado inteiro.
  recebimento: { type: String, default: null, set: cifrar },
  // Mudança de alíquota ou comissão vale a partir de um mês; mês fechado não muda.
  vigencias: {
    type: [new Schema({
      desde: mes,
      aliquota_pct: { type: Number, required: true, min: 0, max: 100 },
      gestao_pct:   { type: Number, required: true, min: 0, max: 100 },
    }, { _id: false })],
    validate: [(v) => v.length > 0 && new Set(v.map((x) => x.desde)).size === v.length, 'Informe ao menos uma vigência, sem repetir o mês.'],
  },
  // Aviso aos síndicos no dia 10; `por` recebe o lembrete de mês não fechado.
  envio: { ativo: { type: Boolean, default: false }, por: { type: String, default: null } },
  ativo: { type: Boolean, default: true },
}, opcoes('charge_locais'))
localSchema.index({ empresa_id: 1, estacao_chave: 1 }, { unique: true })
// Parcial: cadastro antigo, sem a lista, ficaria todo com a mesma chave vazia.
localSchema.index({ empresa_id: 1, 'carregadores.estacao_chave': 1 }, { unique: true, partialFilterExpression: { 'carregadores.estacao_chave': { $exists: true } } })

const recargaSchema = new Schema({
  empresa_id, local_id,
  plataforma: { type: String, enum: ['clube_charger'], default: 'clube_charger' },
  sessao_id:  { type: String, required: true },
  carregador_id: { type: Id, default: null },           // null = o primeiro (gravada antes de haver vários)
  mes,                                                  // o do INÍCIO, no horário local
  inicio: { type: Date, required: true },
  fim:    { type: Date, default: null },
  cliente_nome: { type: String, required: true, maxlength: 200 },
  contato: { type: String, default: null, set: cifrar },
  conector: { type: String, default: null }, origem: { type: String, default: null },
  kwh: { type: Number, required: true, min: 0 },
  bruto: { type: Number, required: true }, cupons: { type: Number, required: true }, taxa: { type: Number, required: true },
  gestao: { type: Number, required: true }, repasse: { type: Number, required: true },
  complementada_por: { type: String, default: null },   // término/contato digitados à mão
}, opcoes('charge_recargas'))
recargaSchema.index({ empresa_id: 1, plataforma: 1, sessao_id: 1 }, { unique: true })
recargaSchema.index({ local_id: 1, mes: 1, inicio: 1 })

const importacaoSchema = new Schema({
  empresa_id, local_id,
  arquivos_hash: { type: String, required: true },
  de: { type: String, required: true }, ate: { type: String, required: true },
  sessoes: { type: [String], default: [] },
  totais: { type: Schema.Types.Mixed, required: true },
  // Um total oficial por carregador; `sessoes` e `totais` acima somam todos.
  partes: { type: [new Schema({ carregador_id: Id, sessoes: [String], totais: Schema.Types.Mixed }, { _id: false })], default: [] },
  so_no_csv: { type: [new Schema({ fim: Date, mes: String, cliente_nome: String, kwh: Number, bruto: Number }, { _id: false })], default: [] },
  por: { type: String, default: null },
}, opcoes('charge_importacoes'))
importacaoSchema.index({ local_id: 1, arquivos_hash: 1 }, { unique: true })

const faturaSchema = new Schema({
  empresa_id, local_id,
  referencia: mes,
  distribuidora: { type: String, default: '' }, uc: { type: String, default: '' },
  leitura_anterior: { type: String, default: null }, leitura_atual: { type: String, default: null },
  total: { type: Number, required: true }, kwh_faturado: { type: Number, required: true },
  itens: [new Schema({
    descricao: { type: String, required: true, maxlength: 160 }, unidade: { type: String, default: null }, quantidade: { type: Number, default: null },
    valor: { type: Number, required: true }, categoria: { type: String, required: true }, fora_do_calculo: { type: Boolean, default: false },
  }, { _id: false })],
  // Pago à parte pelos créditos solares desta conta, em reais; null = não informado.
  creditos_pagos: { type: Number, default: null, min: 0 },
  arquivo_hash: { type: String, default: null },
  automatica: { type: Boolean, default: false },   // gravada pela entrada automática
  confirmada_por: { type: String, default: null }, confirmada_em: { type: Date, required: true },
}, opcoes('charge_faturas'))
faturaSchema.index({ local_id: 1, referencia: 1 }, { unique: true })

const fechamentoSchema = new Schema({
  empresa_id, local_id, mes,
  revisao: { type: Number, required: true, min: 1 },
  motivo: { type: String, default: null, maxlength: 500 },
  registro: { type: Schema.Types.Mixed, required: true },
  hash: { type: String, required: true },
  fechado_por: { type: String, default: null }, fechado_em: { type: Date, required: true },
  pagamento: { type: new Schema({ data: String, referencia: { type: String, maxlength: 200 }, por: String, em: Date }, { _id: false }), default: null },
}, opcoes('charge_fechamentos'))
fechamentoSchema.index({ local_id: 1, mes: 1, revisao: 1 }, { unique: true })
// A fotografia não se edita: só o registro do pagamento pode ser gravado depois.
fechamentoSchema.pre(['updateOne', 'findOneAndUpdate', 'updateMany', 'replaceOne', 'findOneAndReplace'], function () {
  const u = this.getUpdate() ?? {}
  const campos = Object.entries(u).flatMap(([k, v]) => (k.startsWith('$') ? Object.keys(v ?? {}) : [k]))
  if (campos.some((c) => !['pagamento', 'atualizado_em', 'criado_em', '__v'].includes(c))) throw new Error('Fechamento é imutável.')
})
fechamentoSchema.pre('save', function () { if (!this.isNew) throw new Error('Fechamento é imutável.') })

const documentoSchema = new Schema({
  empresa_id, local_id,
  tipo: { type: String, enum: ['conta', 'documento'], required: true },
  referencia: { type: String, default: null, match: MES_VALIDO },
  arquivo: { type: String, required: true, maxlength: 130 },   // nome na pasta; não muda depois
  mime: { type: String, required: true }, tamanho: { type: Number, required: true },
  hash: { type: String, required: true }, conteudo: { type: Buffer, required: true },
  por: { type: String, default: null },
}, opcoes('charge_documentos'))
documentoSchema.index({ local_id: 1, hash: 1 }, { unique: true })
documentoSchema.index({ local_id: 1, tipo: 1, arquivo: 1 }, { unique: true })

const envioSchema = new Schema({
  empresa_id, local_id: { type: Id, ref: 'ChargeLocal', default: null }, mes,
  tipo: { type: String, enum: ['relatorio', 'lembrete'], required: true },
  chave: { type: String, required: true, unique: true },
  situacao: { type: String, enum: ['enviando', 'enviado', 'falhou'], required: true },
  tentativas: { type: Number, default: 1 }, enviado_em: { type: Date, default: null },
}, opcoes('charge_envios'))

const acessoSchema = new Schema({
  empresa_id,
  local_ids: { type: [Id], ref: 'ChargeLocal', required: true },
  nome:  { type: String, required: true, trim: true, maxlength: 120 },
  email: { type: String, required: true, lowercase: true, trim: true, maxlength: 200, unique: true },
  senha_hash: { type: String, default: null },          // null até usar o convite
  convite_hash: { type: String, default: null }, convite_expira: { type: Date, default: null },
  versao: { type: Number, default: 0 },                 // muda = sessões abertas caem
  ativo: { type: Boolean, default: true },
  ultimo_acesso: { type: Date, default: null }, criado_por: { type: String, default: null },
}, opcoes('charge_acessos'))

const modelo = (nome, schema) => mongoose.models[nome] || mongoose.model(nome, schema)
export const ChargeLocal = modelo('ChargeLocal', localSchema)
export const ChargeRecarga = modelo('ChargeRecarga', recargaSchema)
export const ChargeImportacao = modelo('ChargeImportacao', importacaoSchema)
export const ChargeFatura = modelo('ChargeFatura', faturaSchema)
export const ChargeFechamento = modelo('ChargeFechamento', fechamentoSchema)
export const ChargeDocumento = modelo('ChargeDocumento', documentoSchema)
export const ChargeEnvio = modelo('ChargeEnvio', envioSchema)
export const ChargeAcesso = modelo('ChargeAcesso', acessoSchema)
