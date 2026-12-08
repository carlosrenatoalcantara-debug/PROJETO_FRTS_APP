import mongoose from 'mongoose'

/**
 * EnvioCampo — 2026-12-07.
 *
 * Um envio do Projeto Executivo ao instalador: a revisão congelada que ele vai
 * executar, e o link de acesso sem login. Só o HASH do token fica no banco
 * (o link bruto aparece uma vez, para enviar). Link vence e pode ser revogado.
 */
const EnvioCampoSchema = new mongoose.Schema({
  empresa_id:      { type: mongoose.Schema.Types.ObjectId, ref: 'Empresa', default: null, index: true },
  projeto_id:      { type: mongoose.Schema.Types.ObjectId, ref: 'ProjetoFV', required: true, index: true },
  congelamento_id: { type: mongoose.Schema.Types.ObjectId, ref: 'CongelamentoTecnico', required: true },
  revisao:         { type: Number, required: true },
  instalador: {
    usuario_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    nome:       { type: String, default: null },
    email:      { type: String, default: null },
    telefone:   { type: String, default: null },
  },
  token_hash:   { type: String, required: true, unique: true },
  mostrar_preco: { type: Boolean, default: false },
  expira_em:    { type: Date, required: true },
  revogado_em:  { type: Date, default: null },
  revogado_por: { type: String, default: null },
  criado_por:   { type: String, default: null },
  email: {
    enviado_em: { type: Date, default: null },
    motivo:     { type: String, default: null },   // por que não foi (sem credencial, sem e-mail…)
  },
  acessos:      { type: Number, default: 0 },
  ultimo_acesso_em: { type: Date, default: null },
}, { collection: 'envios_campo', timestamps: { createdAt: 'criado_em', updatedAt: false } })

export const EnvioCampo = mongoose.model('EnvioCampo', EnvioCampoSchema)
