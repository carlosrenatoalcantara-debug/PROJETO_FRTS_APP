import mongoose from 'mongoose'

/**
 * ListaKit — uma versão da tabela de preços de um distribuidor — P1-COT-LISTA-01.
 *
 * Publicar é UMA gravação neste documento (os kits vão dentro dele), então ou a
 * versão inteira entra ou nada muda. Vigente não é um campo que possa ficar errado:
 * é a de maior `versao` do distribuidor e escopo, se não foi retirada.
 */
const num = { type: Number, default: null }
const txt = { type: String, default: null }

const Kit = new mongoose.Schema({
  aba: String, linha: Number,
  tipo: { type: String, enum: ['string', 'micro'], required: true },
  marca_inversor: txt, modelo_inversor: txt, qtd_inversor: num,
  marca_modulo: txt, modelo_modulo: txt, potencia_modulo_wp: num, qtd_modulos: num,
  kwp: { type: Number, required: true }, preco: { type: Number, required: true },
  telhados: [String], fases: [String], tensao_v: num, ufs: [String], validade_em: txt,
  escrito: { telhado: txt, fases: txt, tensao: txt },
}, { _id: false })

const s = new mongoose.Schema({
  empresa_id:      { type: mongoose.Schema.Types.ObjectId, ref: 'Empresa', default: null, index: true },
  distribuidor_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Fornecedor', required: true },
  escopo:          { type: String, required: true },   // "Geral", "Micro", "Nordeste"…
  escopo_chave:    { type: String, required: true },
  estado:          { type: String, enum: ['rascunho', 'publicada'], default: 'rascunho' },
  versao:          { type: Number, default: undefined },
  arquivo:         { nome: txt, ext: txt, hash: txt, tamanho: num },
  dados:           { type: Buffer, select: false },     // só no rascunho: publicada guarda os kits, não o arquivo
  // [{ nome, usar, cabecalho, colunas, titulos, fixos }] — o que a pessoa confirmou; serve à próxima importação.
  mapa:            { type: mongoose.Schema.Types.Mixed, default: null },
  valida_ate:      txt,                                 // AAAA-MM-DD, da lista inteira
  kits:            { type: [Kit], default: undefined, select: false },
  resumo:          { validas: num, erros: num, ignoradas: num },
  criado_por:      txt,
  publicada_em:    { type: Date, default: null },
  publicada_por:   txt,
  retirada_em:     { type: Date, default: null },
  expira_em:       { type: Date, default: undefined },  // rascunho esquecido some sozinho
}, { collection: 'listas_kit', timestamps: { createdAt: 'criado_em', updatedAt: false }, minimize: false })

s.index({ empresa_id: 1, distribuidor_id: 1, escopo_chave: 1, versao: 1 }, { unique: true, partialFilterExpression: { versao: { $exists: true } } })
s.index({ expira_em: 1 }, { expireAfterSeconds: 0 })

export const ListaKit = mongoose.model('ListaKit', s)
