/**
 * safiraAutomatico.js — 2027-01-01
 *
 * Depois de cada rodada:
 *  1. aprova sozinha as propostas VERDES, se alguém ligou a chave E a medição
 *     recente mostra que a leitura daquele tipo não erra escondido;
 *  2. avisa no sino quem pode decidir o que sobrou.
 *
 * O que nunca é aprovado sozinho: amarelo, vermelho, cadastro novo, arbitragem
 * do placar e cadastro que alguém mexeu depois da pesquisa. Cada aprovação
 * guarda o antes e o depois, e pode ser desfeita.
 */
import { Equipamento } from '../models/Equipamento.js'
import { SafiraProposta, SafiraConfig, STATUS_PROPOSTA } from '../models/Safira.js'
import User from '../models/User.js'
import { Notificacao } from '../models/Notificacao.js'
import { mesmoValor } from '@fortesolar/fv-shared/equipamentos/comparacao-ficha'
import { ErroSafira, POR_AUTOMATICO, aprovarProposta, listarPropostas } from './safiraService.js'
import { ORIGEM_PLACAR } from './leitorAprendizado.js'
import { liberacoes } from './safiraMedicao.js'
import { PERFIS_ADMIN } from '../dominio/notificacoes/visualizacaoProposta.js'
import { podeSozinha, diferencas, igualProfundo, avisoDaSafira } from '../dominio/safira/automatico.js'

/** Quem pode decidir no catálogo recebe o aviso. */
const PERFIS_AVISO = [...PERFIS_ADMIN, 'engenheiro']
export const TIPO_AVISO = 'safira_pendencias'

export async function lerChave() {
  const c = await SafiraConfig.findById('safira').lean()
  return { ligada: c?.aprovar_sozinha === true, por: c?.alterado_por ?? null, em: c?.alterado_em ?? null }
}

export async function mudarChave(ligar, por = null, { deps = {} } = {}) {
  if (typeof ligar !== 'boolean') throw new ErroSafira('SEM_CAMPOS', 'Informe se a aprovação automática fica ligada ou desligada.')
  if (ligar) {
    const l = await (deps.liberacoes ?? liberacoes)()
    if (!l.modulo.liberado && !l.inversor.liberado) throw new ErroSafira('NAO_LIBERADO', `Ainda não dá para ligar. Placas: ${l.modulo.motivo} Inversores: ${l.inversor.motivo}`)
  }
  await SafiraConfig.updateOne({ _id: 'safira' }, { $set: { aprovar_sozinha: ligar, alterado_por: por, alterado_em: new Date() } }, { upsert: true })
  return lerChave()
}

const foto = (e) => ({ fabricante: e.fabricante ?? null, modelo: e.modelo ?? null, especificacoes: e.especificacoes ?? {}, fonte_dados: e.fonte_dados ?? null })

/** Aprova em cadastro existente guardando o que mudou, para poder desfazer. */
export async function aprovarComDesfazer(propostaId, eq, campos) {
  const antes = foto(eq)
  await aprovarProposta(propostaId, campos, POR_AUTOMATICO)
  const depois = foto(await Equipamento.findById(eq._id).lean())
  await SafiraProposta.updateOne({ _id: propostaId }, { $set: { antes: { mudou: diferencas(antes, depois) } } })
}

/** @returns {Promise<Array>} propostas aprovadas agora */
export async function aprovarVerdes({ deps = {} } = {}) {
  if (!(await lerChave()).ligada) return []
  const l = await (deps.liberacoes ?? liberacoes)()
  if (!l.modulo.liberado && !l.inversor.liberado) return []
  const feitas = []
  for (const p of await listarPropostas({ status: STATUS_PROPOSTA.PENDENTE, limite: 500 })) {
    if (!l[p.tipo]?.liberado || p.fonte?.origem === ORIGEM_PLACAR) continue
    try {
      const eq = p.equipamento_id ? await Equipamento.findById(p.equipamento_id).lean() : null
      if (!podeSozinha(p, eq, mesmoValor)) continue
      await aprovarComDesfazer(p._id, eq, p.veredito.aprovar)
      feitas.push(p)
    } catch (e) { console.warn('[safira] não aprovei sozinha', String(p._id), e?.message) }
  }
  return feitas
}

/** Devolve o cadastro ao que era antes da aprovação automática. */
export async function desfazerAutomatica(id, por = null) {
  const p = await SafiraProposta.findById(id)
  if (!p) throw new ErroSafira('NAO_ENCONTRADA', 'Proposta não encontrada.')
  if (p.decidida_por !== POR_AUTOMATICO || p.status !== STATUS_PROPOSTA.APROVADA || !Array.isArray(p.antes?.mudou)) throw new ErroSafira('JA_DECIDIDA', 'Só dá para desfazer o que a Safira aprovou sozinha.')
  const eq = await Equipamento.findById(p.equipamento_id)
  if (!eq) throw new ErroSafira('EQUIPAMENTO_SUMIU', 'O equipamento desta proposta não existe mais.')
  const atual = foto(eq.toObject())
  const ler = (o, [grupo, campo]) => (campo ? o[grupo]?.[campo] : o[grupo])
  const mexidos = p.antes.mudou.filter((d) => d.onde[0] !== 'fonte_dados' && !igualProfundo(ler(atual, d.onde) ?? null, d.depois))
  if (mexidos.length) throw new ErroSafira('NADA_A_APLICAR', 'Alguém mexeu neste cadastro depois da aprovação. Corrija direto no cadastro.')
  for (const { onde: [grupo, campo], antes } of p.antes.mudou) {
    if (!campo) { eq[grupo] = antes; continue }
    const novo = { ...(eq[grupo] ?? {}) }
    if (antes === null) delete novo[campo]; else novo[campo] = antes
    eq[grupo] = novo
    eq.markModified(grupo)
  }
  await eq.save()
  p.status = STATUS_PROPOSTA.REJEITADA
  p.desfeita_em = new Date()
  p.decidida_em = new Date()
  p.decidida_por = por
  await p.save()
  return { ok: true, equipamento_id: String(eq._id) }
}

/** Um aviso por pessoa: o novo substitui o que ela ainda não leu. */
export async function avisarNoSino({ novas = 0, sozinhas = 0 } = {}) {
  const abertas = await listarPropostas({ status: `${STATUS_PROPOSTA.PENDENTE},${STATUS_PROPOSTA.ESCOLHER_MODELO}`, limite: 500 })
  const aviso = avisoDaSafira({ abertas, novas, sozinhas })
  if (!aviso) return 0
  const pessoas = await User.find({ perfil: { $in: PERFIS_AVISO }, ativo: { $ne: false } }).select('_id empresa_id').limit(50).lean()
  if (!pessoas.length) return 0
  await Notificacao.deleteMany({ usuario_id: { $in: pessoas.map((u) => u._id) }, tipo: TIPO_AVISO, lida: false })
  await Notificacao.insertMany(pessoas.map((u) => ({ ...aviso, tipo: TIPO_AVISO, usuario_id: u._id, empresa_id: u.empresa_id ?? null })))
  return pessoas.length
}

/** Fim da rodada: nunca derruba a pesquisa. */
export async function aposRodada(feitas = []) {
  try {
    const sozinhas = await aprovarVerdes()
    const foram = new Set(sozinhas.map((p) => String(p.equipamento_id)))
    const esperam = feitas.filter((p) => [STATUS_PROPOSTA.PENDENTE, STATUS_PROPOSTA.ESCOLHER_MODELO].includes(p?.status) && !foram.has(String(p.equipamento_id)))
    await avisarNoSino({ novas: esperam.length, sozinhas: sozinhas.length })
  } catch (e) { console.warn('[safira] aviso ou aprovação automática falhou:', e?.message) }
}
