/**
 * Fichas do catálogo (módulos, inversores, otimizadores) que o unifilar (e o memorial de cálculo) consomem.
 *
 * Uma função só para os dois: o memorial descreve o MESMO modelo que o
 * diagrama desenha, então os dois precisam ler as mesmas fichas.
 *
 * SEM `aplicarEscopo`: o catálogo de equipamentos é GLOBAL (não tem
 * `empresa_id`). Best-effort: falhou, devolve mapas vazios — o motor estrito
 * declara a lacuna em vez de supor valores.
 */
import mongoose from 'mongoose'

const valido = (r) => r && mongoose.Types.ObjectId.isValid(r)

export async function carregarCatalogoDoUnifilar(projeto) {
  const modulosCatalogo = {}
  const inversoresCatalogo = {}
  let moduloCatalogo = null
  const refModulo = projeto?.equipamentos?.paineis?.[0]?.equipamento_id
  const refsModulos = [
    refModulo,
    ...(projeto?.arranjos ?? []).flatMap((a) => (a?.paineis ?? []).map((p) => p?.equipamento_id)),
  ].filter(valido)
  const refsInversores = [
    projeto?.equipamentos?.inversor?.equipamento_id,
    ...(projeto?.arranjos ?? []).flatMap((a) => (a?.inversores ?? []).map((i) => i?.equipamento_id)),
  ].filter(valido)

  try {
    const { Equipamento } = await import('../../models/Equipamento.js')
    if (refsModulos.length > 0) {
      const achados = await Equipamento.find({ _id: { $in: [...new Set(refsModulos.map(String))] } }).lean()
      for (const e of achados) modulosCatalogo[String(e._id)] = e
      moduloCatalogo = refModulo ? modulosCatalogo[String(refModulo)] ?? null : null
    }
    if (refsInversores.length > 0) {
      const achados = await Equipamento.find({ _id: { $in: [...new Set(refsInversores.map(String))] } }).lean()
      for (const e of achados) inversoresCatalogo[String(e._id)] = e
    }
  } catch (e) {
    console.warn('⚠️ unifilar: catálogo indisponível —', e.message)
  }
  const otimizadoresCatalogo = await carregarOtimizadoresDoProjeto(projeto)
  return { moduloCatalogo, modulosCatalogo, inversoresCatalogo, otimizadoresCatalogo }
}

/**
 * Fichas dos otimizadores de `arranjos[].otimizadores[]` (2026-12-22). Separada
 * para quem só precisa delas (a folha de homologação). Best-effort, como acima.
 */
export async function carregarOtimizadoresDoProjeto(projeto) {
  const otimizadoresCatalogo = {}
  const refs = (projeto?.arranjos ?? []).flatMap((a) => (a?.otimizadores ?? []).map((o) => o?.equipamento_id)).filter(valido)
  if (!refs.length) return otimizadoresCatalogo
  try {
    const { Equipamento } = await import('../../models/Equipamento.js')
    const achados = await Equipamento.find({ _id: { $in: [...new Set(refs.map(String))] } }).lean()
    for (const e of achados) otimizadoresCatalogo[String(e._id)] = e
  } catch (e) {
    console.warn('⚠️ unifilar: otimizadores indisponíveis —', e.message)
  }
  return otimizadoresCatalogo
}
