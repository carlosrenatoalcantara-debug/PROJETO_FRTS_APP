import mongoose from 'mongoose'
import { cifrar, decifrar, estaCifrado, indiceCego, cifraAtiva } from '../security/cifraCampo.js'

const clienteSchema = new mongoose.Schema({
  // IMPL-000 (Fase 0.5) — M-4: isolamento organizacional. Aditivo, default null.
  empresa_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Empresa', default: null, index: true },
  nome: {
    type: String,
    required: true,
    trim: true,
  },
  // LGPD Fase 2 (2026-12-21): e-mail, telefone e CPF/CNPJ gravados CIFRADOS
  // (cifraCampo.js). Sem `lowercase`/`trim` no schema: rodariam sobre o texto
  // cifrado nas atualizações — a normalização é feita antes de cifrar (hooks).
  // Único POR EMPRESA pelo índice cego `email_hash` (índice abaixo).
  email: {
    type: String,
    required: true,
  },
  telefone: {
    type: String,
    default: '',
  },
  cpf_cnpj: {
    type: String,
    default: '',
  },
  // Índices cegos (HMAC do valor normalizado): busca e duplicidade sem decifrar.
  email_hash:    { type: String, default: null, select: false },
  telefone_hash: { type: String, default: null, select: false },
  cpf_cnpj_hash: { type: String, default: null, select: false },
  tipo: {
    type: String,
    enum: ['Pessoa Física', 'Pessoa Jurídica'],
    default: 'Pessoa Física',
  },
  endereco: {
    type: String,
    default: '',
  },
  endereco_completo: {
    type: String,
    default: '',
  },
  // 2026-12-05: bairro da conta de energia (Cosern traz em linha própria).
  bairro: {
    type: String,
    trim: true,
    default: '',
  },
  cep: {
    type: String,
    default: '',
  },
  cidade: {
    type: String,
    default: '',
  },
  estado: {
    type: String,
    default: '',
  },
  latitude: {
    type: Number,
    default: null,
  },
  longitude: {
    type: Number,
    default: null,
  },
  // Dados de conta de energia
  numero_cliente: {
    type: String,
    default: '',
  },
  codigo_instalacao: {
    type: String,
    default: '',
  },
  distribuidora: {
    type: String,
    default: '',
  },
  classificacao: {
    type: String,
    default: '',
  },
  subgrupo: {
    type: String,
    default: '',
  },
  tipo_ligacao: {
    type: String,
    default: '',
  },
  valor_kwh: {
    type: Number,
    default: 0,
  },
  consumo_kwh: {
    type: Number,
    default: 0,
  },
  // FEATURE-006: dados de disponibilidade elétrica da UC (fornecidos pela concessionária,
  // informados pelo cliente e digitados pelo operador). Usados APENAS pelo Memorial
  // Descritivo (seção "Verificação da Disponibilidade Elétrica"). null = ainda não
  // informado → o memorial imprime um espaço em branco para preenchimento manual.
  carga_instalada_kw: {
    type: Number,
    default: null,
  },
  disjuntor_geral_a: {
    type: Number,
    default: null,
  },
  tags: [String],
  status: {
    type: String,
    enum: ['ativo', 'inativo', 'prospect'],
    default: 'ativo',
  },
}, {
  timestamps: true,
})

export const INDICE_EMAIL_GLOBAL = 'email_1'
/** Índice da etapa anterior (e-mail em claro por empresa) — substituído pelo do hash. */
export const INDICE_EMAIL_POR_EMPRESA_CLARO = 'empresa_email_unico'
export const INDICE_EMAIL_POR_EMPRESA = 'empresa_email_hash_unico'
clienteSchema.index({ empresa_id: 1, email_hash: 1 }, {
  unique: true, name: INDICE_EMAIL_POR_EMPRESA, partialFilterExpression: { email_hash: { $type: 'string' } },
})
clienteSchema.index({ empresa_id: 1, cpf_cnpj_hash: 1 }, { name: 'empresa_cpf_cnpj_hash' })

// ─── Cifra transparente (LGPD Fase 2) ───────────────────────────────────────
/** campo → { tipo de normalização do índice, campo do índice cego }. */
export const CAMPOS_CIFRADOS = Object.freeze({
  email:    { tipo: 'email',     hash: 'email_hash' },
  telefone: { tipo: 'telefone',  hash: 'telefone_hash' },
  cpf_cnpj: { tipo: 'documento', hash: 'cpf_cnpj_hash' },
})
const HASHES = Object.values(CAMPOS_CIFRADOS).map((c) => c.hash)
const vazio = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '')
const preparar = (campo, v) => (vazio(v) || estaCifrado(v) ? v : campo === 'email' ? String(v).trim().toLowerCase() : String(v).trim())

/** Valor em claro → { valor cifrado, hash }. */
function protegerValor(campo, v) {
  const claro = preparar(campo, v)
  if (vazio(claro) || estaCifrado(claro)) return { valor: claro, hash: vazio(claro) ? null : undefined }
  return { valor: cifrar(claro), hash: indiceCego(claro, CAMPOS_CIFRADOS[campo].tipo) }
}

/** Objeto simples (lean ou _doc) com os campos decifrados, sem os índices. */
export function decifrarRegistro(o) {
  if (!o || typeof o !== 'object') return o
  for (const campo of Object.keys(CAMPOS_CIFRADOS)) if (estaCifrado(o[campo])) o[campo] = decifrar(o[campo])
  for (const h of HASHES) delete o[h]
  return o
}

/** Objeto de atualização (topo, $set, $setOnInsert): cifra e põe o índice. */
function protegerAtualizacao(alvo) {
  if (!alvo || typeof alvo !== 'object') return
  for (const campo of Object.keys(CAMPOS_CIFRADOS)) {
    if (!(campo in alvo)) continue
    const { valor, hash } = protegerValor(campo, alvo[campo])
    alvo[campo] = valor
    if (hash !== undefined) alvo[CAMPOS_CIFRADOS[campo].hash] = hash
  }
}

/** Filtro: igualdade num campo cifrado vira igualdade no índice cego. */
export function reescreverFiltro(filtro) {
  if (!filtro || typeof filtro !== 'object') return filtro
  for (const op of ['$or', '$and', '$nor']) if (Array.isArray(filtro[op])) filtro[op].forEach(reescreverFiltro)
  for (const [campo, { tipo, hash }] of Object.entries(CAMPOS_CIFRADOS)) {
    if (!(campo in filtro)) continue
    const v = filtro[campo]
    if (v instanceof RegExp || (v && typeof v === 'object' && '$regex' in v)) {
      throw new Error(`Cliente.${campo} é cifrado: busca por regex não é possível — use igualdade (índice cego).`)
    }
    if (typeof v === 'string' && !vazio(v)) {
      delete filtro[campo]
      filtro[hash] = indiceCego(v, tipo)
    } else if (v && typeof v === 'object' && Array.isArray(v.$in)) {
      const cheios = v.$in.filter((x) => typeof x === 'string' && !vazio(x))
      if (cheios.length) {
        const vazios = v.$in.filter((x) => !(typeof x === 'string' && !vazio(x)))
        delete filtro[campo]
        const porHash = { [hash]: { $in: cheios.map((x) => indiceCego(x, tipo)) } }
        if (vazios.length) {
          filtro.$and = [...(filtro.$and ?? []), { $or: [porHash, { [campo]: { $in: vazios } }] }]
        } else Object.assign(filtro, porHash)
      }
    }
    // '' / null / $exists: vazio é gravado em claro — o filtro vale como está.
  }
  return filtro
}

let _temChave = () => { try { return cifraAtiva() } catch { return false } }

clienteSchema.pre('save', function () {
  const claros = {}
  for (const campo of Object.keys(CAMPOS_CIFRADOS)) {
    if (!(this.isNew || this.isModified(campo))) continue
    const atual = this.get(campo)
    if (estaCifrado(atual)) continue
    claros[campo] = preparar(campo, atual)
    const { valor, hash } = protegerValor(campo, atual)
    this.set(campo, valor)
    if (hash !== undefined) this.set(CAMPOS_CIFRADOS[campo].hash, hash)
  }
  this.$locals.claros = claros
})
// Depois de gravar, o objeto em memória volta a ter o valor em claro (resposta da API).
clienteSchema.post('save', function () {
  for (const [campo, v] of Object.entries(this.$locals.claros ?? {})) this._doc[campo] = v
  for (const h of HASHES) delete this._doc[h]
  delete this.$locals.claros
})
// Mongoose 9: hook sem `next`; a lista de documentos vem entre os argumentos.
clienteSchema.pre('insertMany', function (...args) {
  const docs = args.find(Array.isArray) ?? []
  for (const d of docs) protegerAtualizacao(d)
})
// Leitura hidratada: decifra sem marcar como modificado.
clienteSchema.post('init', function () { decifrarRegistro(this._doc) })

const CONSULTAS = ['find', 'findOne', 'countDocuments', 'findOneAndUpdate', 'findOneAndDelete',
  'findOneAndReplace', 'deleteOne', 'deleteMany', 'updateOne', 'updateMany', 'replaceOne']
clienteSchema.pre(CONSULTAS, function () {
  if (_temChave()) this.setQuery(reescreverFiltro(this.getQuery()))
  if (typeof this.getUpdate === 'function') {
    const u = this.getUpdate()
    if (u) {
      protegerAtualizacao(u)
      protegerAtualizacao(u.$set)
      protegerAtualizacao(u.$setOnInsert)
      if (u.$unset) for (const [campo, { hash }] of Object.entries(CAMPOS_CIFRADOS)) if (campo in u.$unset) u.$unset[hash] = 1
      this.setUpdate(u)
    }
  }
})
// Leitura .lean(): decifra os objetos simples.
clienteSchema.post(['find', 'findOne', 'findOneAndUpdate', 'findOneAndDelete'], function (res) {
  if (!this._mongooseOptions?.lean || !res) return
  for (const o of Array.isArray(res) ? res : [res]) decifrarRegistro(o)
})
clienteSchema.set('toJSON', { transform: (_doc, ret) => decifrarRegistro(ret) })
clienteSchema.set('toObject', { transform: (_doc, ret) => decifrarRegistro(ret) })

export const Cliente = mongoose.model('Cliente', clienteSchema)

/**
 * Migração (após conectar): troca o índice único GLOBAL de e-mail pelo único
 * por empresa. Idempotente; falha só registra, não derruba a subida.
 */
export async function migrarIndicesCliente(modelo = Cliente) {
  try {
    const existentes = await modelo.collection.indexes().catch(() => [])
    for (const antigo of [INDICE_EMAIL_GLOBAL, INDICE_EMAIL_POR_EMPRESA_CLARO]) {
      if (existentes.some((i) => i.name === antigo)) {
        await modelo.collection.dropIndex(antigo)
        console.log(`🔧 Cliente: índice ${antigo} removido`)
      }
    }
    await modelo.createIndexes()
    await migrarCifragemCliente(modelo)
    return true
  } catch (err) {
    console.error('⚠️ Cliente: migração de índice falhou:', err.message)
    return false
  }
}


/**
 * LGPD Fase 2: cifra os clientes gravados antes (e-mail, telefone, CPF/CNPJ em
 * claro) e preenche os índices cegos. Direto na coleção, sem hooks; idempotente
 * (já cifrado é pulado). Sem ENCRYPTION_KEY não faz nada.
 */
export async function migrarCifragemCliente(modelo = Cliente) {
  // Estado da chave no log de subida: ausente ou inválida aparece já no boot.
  try {
    if (!cifraAtiva()) { console.warn('⚠️ Cliente: ENCRYPTION_KEY ausente — cadastro NÃO cifrado (fora de produção).'); return { cifrados: 0, falhas: 0 } }
    console.log('🔐 Cliente: cifra de e-mail, telefone e CPF/CNPJ ativa')
  } catch (e) {
    console.error(`❌ Cliente: ${e.message} Gravações de cliente serão recusadas até corrigir.`)
    return { cifrados: 0, falhas: 0 }
  }
  const claro = (c) => ({ [c]: { $type: 'string', $nin: [''], $not: /^enc:v1:/ } })
  const filtro = { $or: Object.keys(CAMPOS_CIFRADOS).map(claro) }
  let cifrados = 0
  let falhas = 0
  for await (const doc of modelo.collection.find(filtro)) {
    const set = {}
    for (const campo of Object.keys(CAMPOS_CIFRADOS)) {
      if (vazio(doc[campo]) || estaCifrado(doc[campo])) continue
      const { valor, hash } = protegerValor(campo, doc[campo])
      set[campo] = valor
      if (hash !== undefined) set[CAMPOS_CIFRADOS[campo].hash] = hash
    }
    try {
      await modelo.collection.updateOne({ _id: doc._id }, { $set: set })
      cifrados++
    } catch (e) {
      // E-mail repetido na mesma empresa (o índice cego é único): cifra sem o hash do e-mail.
      if (e?.code === 11000 && set.email_hash) {
        delete set.email_hash
        try { await modelo.collection.updateOne({ _id: doc._id }, { $set: set }); cifrados++; falhas++ } catch { falhas++ }
      } else falhas++
    }
  }
  if (cifrados || falhas) console.log(`🔐 Cliente: ${cifrados} cadastro(s) cifrado(s)${falhas ? `, ${falhas} com aviso (e-mail repetido ou erro)` : ''}`)
  return { cifrados, falhas }
}
