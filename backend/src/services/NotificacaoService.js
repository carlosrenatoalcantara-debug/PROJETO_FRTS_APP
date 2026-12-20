/**
 * Aviso no sino quando o cliente abre o link da proposta.
 *
 * Segurança e ruído:
 *  - Fire-and-forget: chamado DEPOIS de responder ao cliente; nunca lança.
 *  - Visita interna (logado na mesma organização) não avisa.
 *  - No máximo 1 aviso a cada 30 min por link — trava atômica no banco
 *    (dois acessos simultâneos não geram aviso duplo).
 *  - Destinatários só da organização do projeto, ativos.
 *  - Sem IP nem dado do visitante no aviso.
 */
import mongoose from 'mongoose'
import { ProjetoFV } from '../models/ProjetoFV.js'
import User from '../models/User.js'
import { Vendedor } from '../models/Vendedor.js'
import { EmpresaConfig } from '../models/EmpresaConfig.js'
import { Notificacao } from '../models/Notificacao.js'
import {
  INTERVALO_AVISO_MS, PERFIS_ADMIN, lerConfig, ehVisitaInterna, montarAviso,
} from '../dominio/notificacoes/visualizacaoProposta.js'

const ehId = (v) => v != null && mongoose.Types.ObjectId.isValid(String(v)) && /^[a-f0-9]{24}$/i.test(String(v))

/** Ids (string) dos usuários ativos da organização, entre os candidatos. */
async function filtrarAtivos(ids, empresaId, deps) {
  const validos = [...new Set(ids.filter(ehId).map(String))]
  if (!validos.length) return []
  const filtro = { _id: { $in: validos }, ativo: { $ne: false } }
  if (empresaId != null) filtro.empresa_id = empresaId
  const us = await deps.User.find(filtro).select('_id').lean()
  return us.map((u) => String(u._id))
}

async function administradores(empresaId, deps) {
  const filtro = { perfil: { $in: PERFIS_ADMIN }, ativo: { $ne: false } }
  if (empresaId != null) filtro.empresa_id = empresaId
  const us = await deps.User.find(filtro).select('_id').limit(50).lean()
  return us.map((u) => String(u._id))
}

/** Usuário (login) do vendedor do projeto: usuario_id, senão e-mail igual. */
async function usuarioDoVendedor(vendedorRef, empresaId, deps) {
  const vid = vendedorRef?._id ?? vendedorRef
  if (!ehId(vid)) return []
  const v = await deps.Vendedor.findById(vid).select('usuario_id email').lean()
  if (!v) return []
  if (ehId(v.usuario_id)) return [String(v.usuario_id)]
  const email = String(v.email || '').trim().toLowerCase()
  if (!email) return []
  const filtro = { email, ativo: { $ne: false } }
  if (empresaId != null) filtro.empresa_id = empresaId
  const u = await deps.User.findOne(filtro).select('_id').lean()
  return u ? [String(u._id)] : []
}

/**
 * Quem recebe. Padrão: o vendedor do projeto (dono). Sem vendedor com login,
 * quem enviou o link; sem esse, os administradores.
 */
export async function resolverDestinatarios({ projeto, share, config }, deps = DEPS) {
  const empresaId = projeto?.empresa_id ?? null
  if (config.modo === 'administradores') return administradores(empresaId, deps)
  if (config.modo === 'usuarios') return filtrarAtivos(config.usuarios, empresaId, deps)

  let ids = await filtrarAtivos(await usuarioDoVendedor(projeto?.vendedor_id, empresaId, deps), empresaId, deps)
  if (!ids.length) ids = await filtrarAtivos([share?.criado_por], empresaId, deps)
  if (!ids.length) ids = await administradores(empresaId, deps)
  return ids
}

/**
 * Reserva o aviso deste link (atômico). true = este acesso avisa.
 * A condição no filtro impede dois avisos no mesmo intervalo.
 */
export async function reservarAviso(projetoId, token, agora, deps = DEPS) {
  const limite = new Date(agora.getTime() - INTERVALO_AVISO_MS)
  const r = await deps.ProjetoFV.updateOne(
    {
      _id: projetoId,
      'governanca.comercial.compartilhamentos': { $elemMatch: {
        token,
        $or: [
          { 'tracking.ultimo_aviso_em': null },
          { 'tracking.ultimo_aviso_em': { $lt: limite } },
        ],
      } },
    },
    { $set: { 'governanca.comercial.compartilhamentos.$.tracking.ultimo_aviso_em': agora } },
  )
  return (r?.modifiedCount ?? r?.nModified ?? 0) > 0
}

/**
 * Ponto de entrada — chame depois de `res.json(...)`. Nunca lança.
 * @returns {Promise<{avisou:boolean, motivo?:string, destinatarios?:number}>}
 */
export async function avisarVisualizacaoProposta({ projeto, share, auth, agora = new Date() }, deps = DEPS) {
  try {
    if (!projeto?._id || !share?.token) return { avisou: false, motivo: 'sem_dados' }
    if (ehVisitaInterna(auth, projeto.empresa_id)) return { avisou: false, motivo: 'interna' }

    const cfgDoc = await deps.EmpresaConfig.findOne({ chave: 'default' }).select('notificacoes').lean()
    const config = lerConfig(cfgDoc)
    if (!config.ativo) return { avisou: false, motivo: 'desligado' }

    const primeira = !share.tracking?.ultimo_aviso_em && (share.tracking?.visualizacoes ?? 0) <= 1
    if (!(await reservarAviso(projeto._id, share.token, agora, deps))) return { avisou: false, motivo: 'intervalo' }

    const ids = await resolverDestinatarios({ projeto, share, config }, deps)
    if (!ids.length) return { avisou: false, motivo: 'sem_destinatario' }

    const aviso = montarAviso({ projeto, primeira })
    await deps.Notificacao.insertMany(ids.map((usuario_id) => ({
      ...aviso, usuario_id, empresa_id: projeto.empresa_id ?? null,
    })))
    return { avisou: true, destinatarios: ids.length }
  } catch (e) {
    console.warn('[notificacao] aviso de visualização falhou:', e?.message)
    return { avisou: false, motivo: 'erro' }
  }
}

const DEPS = { ProjetoFV, User, Vendedor, EmpresaConfig, Notificacao }
