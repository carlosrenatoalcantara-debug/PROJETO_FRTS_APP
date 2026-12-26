/**
 * chargePortalService.js — acesso do síndico (2026-12-26).
 *
 * Não é usuário do Forte Solar: conta em coleção própria e sessão assinada com
 * chave própria, então o token daqui não abre nenhuma rota da equipe e o da
 * equipe não abre estas. Só enxerga meses FECHADOS dos locais liberados, e só o
 * relatório do condomínio (sem receita, taxas nem resultado).
 *
 * A cada requisição a conta é relida do banco: desativar, trocar os locais ou
 * gerar novo link vale na hora.
 */
import crypto from 'node:crypto'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { ChargeAcesso, ChargeFechamento, ChargeLocal } from '../models/Charge.js'
import { requireSecret } from '../security/requireSecret.js'
import ValidationService from '../security/validation.js'
import { urlPublica } from '../config/origens.js'
import { dadosDoPdfFechado, ErroCharge } from './chargeService.js'

const PUBLICO = 'forte-charge-portal'
const SESSAO_S = 8 * 60 * 60
const CONVITE_MS = 7 * 24 * 60 * 60 * 1000
const chave = () => crypto.createHmac('sha256', requireSecret('JWT_SECRET')).update(PUBLICO).digest()
const hashDoLink = (raw) => crypto.createHash('sha256').update(String(raw)).digest('hex')
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
export const emailLimpo = (e) => (typeof e === 'string' ? e.trim().toLowerCase().slice(0, 200) : '')
// Comparado quando a conta não existe: a demora não revela quem tem acesso.
const HASH_FALSO = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), 10)

// ── Administração (tela Forte Charge) ───────────────────────────────────────
const mostrar = (a) => ({ _id: a._id, nome: a.nome, email: a.email, local_ids: a.local_ids, ativo: a.ativo, com_senha: !!a.senha_hash,
  convite_expira: a.convite_expira, ultimo_acesso: a.ultimo_acesso })

async function validar(empresa, { nome, email, local_ids }) {
  const n = typeof nome === 'string' ? nome.trim() : ''
  const e = emailLimpo(email)
  if (!n || n.length > 120) throw new ErroCharge(400, 'NOME', 'Informe o nome.')
  if (!EMAIL.test(e)) throw new ErroCharge(400, 'EMAIL', 'Informe um e-mail válido.')
  const ids = [...new Set((Array.isArray(local_ids) ? local_ids : []).map(String))]
  if (!ids.length) throw new ErroCharge(400, 'SEM_LOCAL', 'Escolha ao menos um condomínio.')
  if (await ChargeLocal.countDocuments({ _id: { $in: ids }, empresa_id: empresa }) !== ids.length) throw new ErroCharge(400, 'LOCAL_INVALIDO', 'Condomínio não encontrado.')
  return { nome: n, email: e, local_ids: ids }
}
const semRepetir = async (fn) => {
  try { return await fn() } catch (e) {
    if (e?.code === 11000) throw new ErroCharge(409, 'EMAIL_EM_USO', 'Já existe um acesso com este e-mail.')
    throw e
  }
}
function novoConvite() {
  const raw = crypto.randomBytes(32).toString('hex')
  // Depois do # o link não chega a servidor nem a registro de acesso.
  return { link: urlPublica(`/condominio/senha#${raw}`), campos: { convite_hash: hashDoLink(raw), convite_expira: new Date(Date.now() + CONVITE_MS) } }
}

export const listarAcessos = async (empresa) => (await ChargeAcesso.find({ empresa_id: empresa }).sort({ nome: 1 }).lean()).map(mostrar)

export async function criarAcesso(empresa, corpo, usuario) {
  const dados = await validar(empresa, corpo ?? {})
  const { link, campos } = novoConvite()
  const a = await semRepetir(() => ChargeAcesso.create({ ...dados, ...campos, empresa_id: empresa, criado_por: usuario }))
  return { acesso: mostrar(a), link }
}

export async function atualizarAcesso(empresa, id, corpo) {
  const dados = await validar(empresa, corpo ?? {})
  const antes = await ChargeAcesso.findOne({ _id: id, empresa_id: empresa }).lean()
  if (!antes) throw new ErroCharge(404, 'ACESSO_NAO_ENCONTRADO', 'Acesso não encontrado.')
  const ativo = corpo.ativo !== false
  // Trocar o e-mail ou desativar derruba a sessão aberta e o link pendente.
  const derruba = !ativo || dados.email !== antes.email
  const a = await semRepetir(() => ChargeAcesso.findOneAndUpdate({ _id: id, empresa_id: empresa },
    { $set: { ...dados, ativo, ...(derruba ? { convite_hash: null, convite_expira: null } : {}) }, ...(derruba ? { $inc: { versao: 1 } } : {}) },
    { returnDocument: 'after', runValidators: true }).lean())
  if (!a) throw new ErroCharge(404, 'ACESSO_NAO_ENCONTRADO', 'Acesso não encontrado.')
  return mostrar(a)
}

/** Link novo: primeiro acesso ou senha esquecida. A senha atual vale até ele ser usado. */
export async function gerarLink(empresa, id) {
  const { link, campos } = novoConvite()
  const a = await ChargeAcesso.findOneAndUpdate({ _id: id, empresa_id: empresa, ativo: true }, { $set: campos }, { returnDocument: 'after' }).lean()
  if (!a) throw new ErroCharge(404, 'ACESSO_NAO_ENCONTRADO', 'Acesso não encontrado ou desativado.')
  return { acesso: mostrar(a), link }
}

// ── Portal ──────────────────────────────────────────────────────────────────
export async function definirSenha({ token, senha } = {}) {
  if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) throw new ErroCharge(400, 'LINK_INVALIDO', 'Link inválido ou vencido. Peça um novo.')
  if (typeof senha !== 'string' || Buffer.byteLength(senha) > 72 || !ValidationService.validatePassword(senha).isValid) {
    throw new ErroCharge(400, 'SENHA_FRACA', 'Use de 12 a 72 caracteres, com letra maiúscula, minúscula, número e símbolo.')
  }
  const senha_hash = await bcrypt.hash(senha, 10)
  // Uma operação só: o mesmo link não serve duas vezes nem em pedidos simultâneos.
  const a = await ChargeAcesso.findOneAndUpdate({ convite_hash: hashDoLink(token), convite_expira: { $gt: new Date() }, ativo: true },
    { $set: { senha_hash, convite_hash: null, convite_expira: null }, $inc: { versao: 1 } }).lean()
  if (!a) throw new ErroCharge(400, 'LINK_INVALIDO', 'Link inválido ou vencido. Peça um novo.')
}

/** Token da sessão ou null (motivo não é revelado). */
export async function entrar({ email, senha } = {}) {
  const a = await ChargeAcesso.findOne({ email: emailLimpo(email) }).lean()
  const confere = await bcrypt.compare(typeof senha === 'string' ? senha : '', a?.senha_hash ?? HASH_FALSO)
  if (!a?.senha_hash || !a.ativo || !confere) return null
  await ChargeAcesso.updateOne({ _id: a._id }, { $set: { ultimo_acesso: new Date() } })
  return jwt.sign({ v: a.versao }, chave(), { algorithm: 'HS256', subject: String(a._id), audience: PUBLICO, expiresIn: SESSAO_S })
}

/** Conta dona do token, relida do banco; null se não vale mais. */
export async function acessoDoToken(token) {
  let d
  try { d = jwt.verify(String(token ?? ''), chave(), { algorithms: ['HS256'], audience: PUBLICO }) } catch { return null }
  const a = await ChargeAcesso.findById(d.sub).lean()
  return a?.ativo && a.versao === d.v ? a : null
}

export async function relatoriosDoAcesso(a) {
  const filtro = { empresa_id: a.empresa_id, local_id: { $in: a.local_ids } }
  const [locais, fechados] = await Promise.all([
    ChargeLocal.find({ _id: { $in: a.local_ids }, empresa_id: a.empresa_id }).select('nome').sort({ nome: 1 }).lean(),
    ChargeFechamento.find(filtro).sort({ mes: -1, revisao: -1 })
      .select('local_id mes revisao fechado_em pagamento.data registro.calculo.restituicao registro.calculo.totais.kwh registro.calculo.tarifa.valor_kwh').lean(),
  ])
  const vistos = new Set()
  const itens = fechados.filter((f) => { const k = `${f.local_id}|${f.mes}`; return !vistos.has(k) && vistos.add(k) }).map((f) => ({
    _id: f._id, local_id: f.local_id, mes: f.mes, revisao: f.revisao, fechado_em: f.fechado_em, pago_em: f.pagamento?.data ?? null,
    kwh: f.registro.calculo.totais.kwh, valor_kwh: f.registro.calculo.tarifa?.valor_kwh ?? null, restituicao: f.registro.calculo.restituicao,
  }))
  return { nome: a.nome, locais: locais.map((l) => ({ _id: l._id, nome: l.nome })), itens }
}

/** Dados do PDF, só da revisão que vale e só dos locais liberados. */
export async function relatorioParaPdf(a, id) {
  const { itens } = await relatoriosDoAcesso(a)
  if (!itens.some((i) => String(i._id) === String(id))) throw new ErroCharge(404, 'RELATORIO_NAO_ENCONTRADO', 'Relatório não encontrado.')
  return dadosDoPdfFechado(a.empresa_id, id)
}
