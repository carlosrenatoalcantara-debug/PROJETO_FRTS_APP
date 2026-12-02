import mongoose from 'mongoose'
import bcrypt from 'bcryptjs'

const userSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/
    },
    nome: {
      type: String,
      required: true
    },
    cpf: {
      type: String,
      sparse: true,
      unique: true
    },
    senha_hash: {
      type: String,
      required: true
    },
    perfil: {
      type: String,
      // S7.2: perfis RBAC (legado 'admin'/'user' mantidos p/ compat)
      enum: ['admin', 'user', 'administrador', 'diretor', 'engenheiro', 'tecnico', 'comercial', 'financeiro', 'visualizador'],
      default: 'user'
    },
    // S7.2: campos corporativos (additive)
    telefone: { type: String, default: null },
    cargo: { type: String, default: null },
    empresa_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Empresa', default: null },
    ativo: {
      type: Boolean,
      default: true
    },
    criado_em: {
      type: Date,
      default: () => new Date().toISOString()
    },
    ultimo_login: {
      type: Date,
      default: null
    },
    // P0-AUTH-MAIL-01: token de redefinição/convite (só o HASH é persistido).
    reset_token_hash:   { type: String, default: null },
    reset_token_expira: { type: Date,   default: null },
    reset_token_usado:  { type: Boolean, default: false },
    reset_token_tipo:   { type: String, enum: ['convite', 'reset', null], default: null },
    // 2026-12-01 — ajustes de permissão por bloco, só o que difere do padrão do
    // perfil: { 'fv.comercial': 'aprovar', financeiro: 'editar', ... }.
    // Vazio = vale o padrão do perfil (services/rbacBlocos.js).
    permissoes_blocos: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    // Permissions (legado — não participam do controle de acesso)
    permissoes: {
      criar_projetos: { type: Boolean, default: true },
      editar_projetos: { type: Boolean, default: true },
      deletar_projetos: { type: Boolean, default: false },
      visualizar_relatorios: { type: Boolean, default: true },
      exportar_dados: { type: Boolean, default: false },
      gerenciar_usuarios: { type: Boolean, default: false }
    }
  },
  { collection: 'usuarios', timestamps: true }
)

// Hash password before saving (S8.3.0.1: estilo async moderno — sem `next`).
// Mongoose atual invoca middleware async SEM callback `next`; chamar next() aqui
// lançava "TypeError: next is not a function" no User.create() (visível no front).
userSchema.pre('save', async function () {
  if (!this.isModified('senha_hash')) return
  this.senha_hash = await bcrypt.hash(this.senha_hash, 10)
})

// Compare password method
userSchema.methods.compararSenha = async function (senhaFornecida) {
  return await bcrypt.compare(senhaFornecida, this.senha_hash)
}

// Remove password from JSON response
userSchema.methods.toJSON = function () {
  const obj = this.toObject()
  delete obj.senha_hash
  return obj
}

const User = mongoose.model('User', userSchema)

export default User
