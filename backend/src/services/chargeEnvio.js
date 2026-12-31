/**
 * chargeEnvio.js — Forte Charge: avisa os síndicos no dia 10, só dos meses fechados e só dos
 * condomínios em que o envio foi ligado (nasce desligado). Cada aviso tem uma chave única gravada
 * ANTES de sair: reinício ou dois servidores não mandam duas vezes. Desliga com CHARGE_ENVIO=desligado.
 */
import cron from 'node-cron'
import { ChargeAcesso, ChargeEnvio, ChargeFechamento, ChargeLocal } from '../models/Charge.js'
import { urlPublica } from '../config/origens.js'
import { emailDeLembrete, emailDoSindico, MAX_TENTATIVAS, tarefasDoDia } from '../dominio/charge/envio.js'
import { diaLocal } from '../dominio/charge/util.js'
import { ErroCharge } from './chargeService.js'
import { enviarEmail } from './mailService.js'

/** Reserva a chave; false se já saiu, está saindo ou esgotou as tentativas. */
async function reservar(chave, dados) {
  try {
    await ChargeEnvio.create({ ...dados, chave, situacao: 'enviando', tentativas: 1 })
    return true
  } catch (e) {
    if (e?.code !== 11000) throw e
    return !!(await ChargeEnvio.findOneAndUpdate({ chave, situacao: 'falhou', tentativas: { $lt: MAX_TENTATIVAS } }, { $set: { situacao: 'enviando' }, $inc: { tentativas: 1 } }))
  }
}
async function mandar(chave, dados, to, email, enviar) {
  if (!(await reservar(chave, dados))) return null
  let ok = false
  try { ok = (await enviar({ to, ...email }))?.enviado === true } catch (e) { console.warn('[CHARGE] envio falhou:', e?.name) }   // sem a mensagem: pode citar o endereço
  await ChargeEnvio.updateOne({ chave }, { $set: { situacao: ok ? 'enviado' : 'falhou', ...(ok ? { enviado_em: new Date() } : {}) } })
  return ok
}
const ultimoFechamento = (local, mes) => ChargeFechamento.findOne({ empresa_id: local.empresa_id, local_id: local._id, mes }).sort({ revisao: -1 })
  .select('revisao registro.calculo.restituicao registro.calculo.totais.kwh').lean()

export async function rodarEnvios({ hoje = new Date(), enviar = enviarEmail } = {}) {
  const t = tarefasDoDia(hoje)
  const r = { mes: t.mes, enviados: 0, falhas: 0, lembretes: 0 }
  if (!t.enviar && !t.lembrar) return r
  const abertos = new Map()   // quem ligou o envio → condomínios sem fechamento
  for (const local of await ChargeLocal.find({ 'envio.ativo': true, ativo: { $ne: false } }).lean()) {
    const f = await ultimoFechamento(local, t.mes)
    if (!f) {
      const k = `${local.empresa_id}|${local.envio.por ?? ''}`
      if (local.envio.por?.includes('@')) abertos.set(k, [...(abertos.get(k) ?? []), local])
      continue
    }
    if (!t.enviar) continue
    const acessos = await ChargeAcesso.find({ empresa_id: local.empresa_id, local_ids: local._id, ativo: true, senha_hash: { $ne: null } }).lean()
    for (const a of acessos) {
      const ok = await mandar(`relatorio:${f._id}:${a._id}`, { empresa_id: local.empresa_id, local_id: local._id, mes: t.mes, tipo: 'relatorio' }, a.email,
        emailDoSindico({ nome: a.nome, condominio: local.nome, mes: t.mes, revisao: f.revisao, kwh: f.registro.calculo.totais.kwh, restituicao: f.registro.calculo.restituicao, link: urlPublica('/condominio') }), enviar)
      if (ok) r.enviados++; else if (ok === false) r.falhas++
    }
  }
  if (t.lembrar) for (const [k, locais] of abertos) {
    const [empresa, por] = k.split('|')
    const ok = await mandar(`lembrete:${k}:${diaLocal(hoje)}`, { empresa_id: empresa, local_id: null, mes: t.mes, tipo: 'lembrete' }, por,
      emailDeLembrete({ mes: t.mes, dia: t.dia, condominios: locais.map((l) => l.nome), link: urlPublica('/forte-charge') }), enviar)
    if (ok) r.lembretes++; else if (ok === false) r.falhas++
  }
  return r
}

// ── Tela ────────────────────────────────────────────────────────────────────
export async function listarEnvios(empresa) {
  const [locais, acessos, envios] = await Promise.all([
    ChargeLocal.find({ empresa_id: empresa }).select('nome envio').sort({ nome: 1 }).lean(),
    ChargeAcesso.find({ empresa_id: empresa, ativo: true, senha_hash: { $ne: null } }).select('nome local_ids').lean(),
    ChargeEnvio.find({ empresa_id: empresa, tipo: 'relatorio' }).sort({ criado_em: -1 }).limit(200).lean(),
  ])
  return locais.map((l) => {
    const daqui = envios.filter((e) => String(e.local_id) === String(l._id))
    const doMes = daqui.filter((e) => e.mes === daqui[0].mes)
    return { local_id: l._id, nome: l.nome, ativo: !!l.envio?.ativo, recebem: acessos.filter((a) => a.local_ids.some((x) => String(x) === String(l._id))).map((a) => a.nome),
      ultimo: doMes.length ? { mes: doMes[0].mes, enviados: doMes.filter((e) => e.situacao === 'enviado').length, falhas: doMes.filter((e) => e.situacao !== 'enviado').length } : null }
  })
}
export async function ligarEnvio(empresa, id, ativo, usuario) {
  if (typeof ativo !== 'boolean') throw new ErroCharge(400, 'DADOS_INVALIDOS', 'Dados inválidos.')
  const l = await ChargeLocal.findOneAndUpdate({ _id: id, empresa_id: empresa }, { $set: { envio: { ativo, por: usuario } } }, { returnDocument: 'after' }).lean()
  if (!l) throw new ErroCharge(404, 'LOCAL_NAO_ENCONTRADO', 'Local não encontrado.')
}

export function agendarCharge({ env = process.env } = {}) {
  if (String(env.CHARGE_ENVIO ?? '').toLowerCase() === 'desligado') return null
  const tarefa = cron.schedule('0 9 8-28 * *', () => {
    rodarEnvios()
      .then((r) => (r.enviados || r.falhas || r.lembretes) && console.log(`⏰ [CHARGE] ${r.mes}: ${r.enviados} enviado(s), ${r.falhas} falha(s), ${r.lembretes} lembrete(s)`))
      .catch((e) => console.warn('⏰ [CHARGE] envio não rodou:', e?.name))
  }, { timezone: 'America/Fortaleza' })
  console.log('✅ Forte Charge: aviso aos síndicos agendado (dia 10, 9h)')
  return tarefa
}
