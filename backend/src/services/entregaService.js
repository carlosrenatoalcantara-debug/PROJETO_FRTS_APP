/**
 * entregaService.js — Execução da obra e As-Built (2026-12-08).
 *
 * Execução: datas da obra + o que o campo já registrou (série, datalogger).
 * Comissionamento: a engenharia mede cada inversor/micro (Voc, Isc, Vac, Iac,
 * P) e o equipamento passa a "operacional".
 * As-Built: congela o que foi instalado (CongelamentoTecnico marco `as_built`)
 * — só com o Executivo emitido e todos os conversores com série e comissionados.
 *
 * A senha do datalogger nunca sai daqui (só `senha_definida`).
 */
import mongoose from 'mongoose'
import { ProjetoFV } from '../models/ProjetoFV.js'
import { CongelamentoTecnico } from '../models/CongelamentoTecnico.js'
import { AtivoEquipamento } from '../models/AtivoEquipamento.js'
import { ErroCampo, numerar } from './campoService.js'
import { resumoLista } from '../dominio/obra/listaObra.js'
import { EnvioCampo } from '../models/EnvioCampo.js'

const CONVERSORES = ['inversor', 'microinversor']
const FORA = ['substituido', 'desativado']

/** Faixas físicas da medição de comissionamento (residencial/comercial BT). */
export const FAIXAS_MEDICAO = Object.freeze({
  voc: [0, 1500], isc: [0, 100], vac: [0, 500], iac: [0, 1000], potencia: [0, 1000000],
})

/**
 * Valida a medição. Campo vazio = não medido; ao menos um valor.
 * @returns {{ medicao: object }}  números já convertidos
 */
export function validarMedicao(b = {}) {
  const medicao = {}
  for (const [k, [min, max]] of Object.entries(FAIXAS_MEDICAO)) {
    const v = b[k]
    if (v === undefined || v === null || String(v).trim() === '') continue
    const n = Number(String(v).replace(',', '.'))
    if (!Number.isFinite(n) || n < min || n > max) throw new ErroCampo(400, 'MEDICAO_INVALIDA', `${k.toUpperCase()} = ${v} fora do possível (${min} a ${max}).`)
    medicao[k] = n
  }
  if (!Object.keys(medicao).length) throw new ErroCampo(400, 'SEM_MEDICAO', 'Informe ao menos uma medição (Voc, Isc, Vac, Iac ou potência).')
  const obs = String(b.observacao ?? '').trim()
  if (obs) medicao.observacao = obs.slice(0, 500)
  return { medicao }
}

/** O que falta para emitir o As-Built (lista vazia = pode). */
export function pendenciasAsBuilt({ executivo, conversores, listaObra = undefined }) {
  const out = []
  if (!executivo) out.push('Emita o Projeto Executivo.')
  if (!conversores.length) out.push('Nenhum inversor ou micro registrado na obra.')
  const semSerie = conversores.filter((a) => !a.numero_serie).map((a) => a.codigo)
  const semComiss = conversores.filter((a) => a.status !== 'operacional').map((a) => a.codigo)
  if (semSerie.length) out.push(`Sem número de série: ${semSerie.join(', ')}.`)
  const trocados = conversores.filter((a) => a.conferencia?.situacao === 'divergente').map((a) => a.codigo)
  if (trocados.length) out.push(`Etiqueta diferente do projeto: ${trocados.join(', ')}. Resolva no Projeto Executivo.`)
  if (semComiss.length) out.push(`Sem comissionamento: ${semComiss.join(', ')}.`)
  // undefined = quem chama não informou (compatível); null = nunca aberta.
  if (listaObra !== undefined && !listaObra?.fechada) out.push('Lista de material da obra não foi fechada pelo instalador.')
  return out
}

const ultimaMedicao = (a) => [...(a.medicoes ?? [])].reverse().find((m) => m.tipo === 'COMISSIONAMENTO') ?? null
const vistaMedicao = (m) => (m ? { data: m.data, voc: m.voc ?? null, isc: m.isc ?? null, vac: m.vac ?? null, iac: m.iac ?? null, potencia: m.potencia ?? null, observacao: m.observacao ?? null, usuario: m.usuario ?? null } : null)

async function conversoresDaObra(projeto) {
  const filtro = { projeto_id: projeto._id, empresa_id: projeto.empresa_id ?? null, tipo: { $in: CONVERSORES } }
  let ativos = await AtivoEquipamento.find(filtro).lean()
  if (!ativos.length && (projeto.arranjos ?? []).length) {
    const { gerarAtivosProjeto } = await import('./ativoService.js')
    await gerarAtivosProjeto(projeto, { usuario: 'entrega' })
    ativos = await AtivoEquipamento.find(filtro).lean()
  }
  ativos = ativos.filter((a) => !FORA.includes(a.status))
  const porId = new Map(ativos.map((a) => [String(a._id), a]))
  return numerar(ativos).map((v) => {
    const a = porId.get(v._id)
    return {
      ...v, data_comissionamento: a.data_comissionamento ?? null, comissionado_por: a.comissionado_por ?? null,
      medicao: vistaMedicao(ultimaMedicao(a)),
    }
  })
}

async function projetoNoEscopo(projetoId, empresaId) {
  if (!mongoose.Types.ObjectId.isValid(projetoId)) throw new ErroCampo(400, 'ID_INVALIDO', 'Projeto inválido.')
  const p = await ProjetoFV.findOne({ _id: projetoId, empresa_id: empresaId ?? null }).lean()
  if (!p) throw new ErroCampo(404, 'PROJETO_NAO_ENCONTRADO', 'Projeto não encontrado.')
  return p
}

/** Tudo que as telas Execução e As-Built mostram. */
/**
 * Início da obra = data em que o Executivo (unifilar + lista) foi enviado ao
 * instalador pela 1ª vez (2026-12-08, regra do usuário). Não se digita.
 */
export async function inicioDaObra(projetoId) {
  const primeiro = await EnvioCampo.findOne({ projeto_id: projetoId }).sort({ criado_em: 1 }).select('criado_em').lean()
  return primeiro?.criado_em ?? null
}

/** Datas da obra com o início derivado do 1º envio. */
function execucaoComInicio(execucao, inicio) {
  return { ...(execucao ?? {}), inicio_em: inicio ?? null }
}

export async function estadoEntrega({ projetoId, empresaId }) {
  const projeto = await projetoNoEscopo(projetoId, empresaId)
  const [executivo, asbuilts, conversores, modulos] = await Promise.all([
    CongelamentoTecnico.findOne({ projeto_id: projeto._id, marco: 'executivo_emitido' }).sort({ revisao: -1 }).select('revisao criado_em criado_por').lean(),
    CongelamentoTecnico.find({ projeto_id: projeto._id, marco: 'as_built' }).sort({ revisao: -1 }).select('revisao criado_em criado_por hash executivo_revisao').lean(),
    conversoresDaObra(projeto),
    AtivoEquipamento.find({ projeto_id: projeto._id, empresa_id: projeto.empresa_id ?? null, tipo: 'modulo', status: { $nin: FORA } })
      .select('fabricante modelo quantidade arranjo_id status').lean(),
  ])
  const [envios, inicio] = await Promise.all([
    EnvioCampo.countDocuments({ projeto_id: projeto._id }),
    inicioDaObra(projeto._id),
  ])
  return {
    execucao: execucaoComInicio(projeto.execucao, inicio),
    executivo: executivo ? { revisao: executivo.revisao, emitido_em: executivo.criado_em, por: executivo.criado_por ?? null } : null,
    envios,
    conversores,
    modulos: modulos.map((m) => ({ fabricante: m.fabricante, modelo: m.modelo, quantidade: m.quantidade, arranjo_id: m.arranjo_id ?? null })),
    resumo: {
      conversores: conversores.length,
      com_serie: conversores.filter((a) => a.numero_serie).length,
      comissionados: conversores.filter((a) => a.status === 'operacional').length,
    },
    lista_obra: projeto.lista_obra ? { ...projeto.lista_obra, resumo: resumoLista(projeto.lista_obra) } : null,
    pendencias_asbuilt: pendenciasAsBuilt({ executivo, conversores, listaObra: projeto.lista_obra ?? null }),
    asbuilts: asbuilts.map((d) => ({ _id: d._id, revisao: d.revisao, emitido_em: d.criado_em, por: d.criado_por ?? null, hash: d.hash, executivo_revisao: d.executivo_revisao ?? null })),
  }
}

const data = (v, campo) => {
  if (v === undefined) return undefined
  if (v === null || v === '') return null
  const d = new Date(v)
  if (Number.isNaN(d.getTime())) throw new ErroCampo(400, 'DATA_INVALIDA', `Data inválida em ${campo}.`)
  return d
}

/**
 * Conclusão e observação da obra. Campo ausente = não mexe; '' = apaga.
 * O início NÃO se digita: é o 1º envio ao instalador (`inicioDaObra`).
 */
export async function salvarExecucao({ projetoId, empresaId, dados = {}, por = null }) {
  const projeto = await projetoNoEscopo(projetoId, empresaId)
  const atual = projeto.execucao ?? {}
  const novo = {
    inicio_em: await inicioDaObra(projeto._id),
    conclusao_em: data(dados.conclusao_em, 'conclusão') ?? (dados.conclusao_em === undefined ? atual.conclusao_em ?? null : null),
    observacoes: dados.observacoes === undefined ? atual.observacoes ?? null : (String(dados.observacoes ?? '').trim().slice(0, 2000) || null),
  }
  if (novo.conclusao_em && !novo.inicio_em) throw new ErroCampo(400, 'SEM_INICIO', 'A obra começa no envio do Executivo ao instalador — envie antes de informar a conclusão.')
  if (novo.conclusao_em && novo.inicio_em && novo.conclusao_em < novo.inicio_em) throw new ErroCampo(400, 'DATAS_INVERTIDAS', 'A conclusão não pode ser antes do início.')
  const execucao = { ...novo, atualizado_em: new Date(), atualizado_por: por }
  await ProjetoFV.updateOne({ _id: projeto._id }, { $set: { execucao } })
  return { execucao }
}

/**
 * Comissiona um inversor/micro: grava a medição e passa a "operacional".
 * Exige número de série (o As-Built precisa saber QUAL aparelho foi medido).
 */
export async function comissionarAtivo({ projetoId, empresaId, ativoId, dados = {}, por = null }) {
  const projeto = await projetoNoEscopo(projetoId, empresaId)
  if (!mongoose.Types.ObjectId.isValid(ativoId)) throw new ErroCampo(400, 'ID_INVALIDO', 'Equipamento inválido.')
  const { medicao } = validarMedicao(dados)
  const ativo = await AtivoEquipamento.findOne({ _id: ativoId, projeto_id: projeto._id, empresa_id: projeto.empresa_id ?? null, tipo: { $in: CONVERSORES } })
  if (!ativo) throw new ErroCampo(404, 'EQUIPAMENTO_NAO_ENCONTRADO', 'Equipamento não encontrado neste projeto.')
  if (FORA.includes(ativo.status)) throw new ErroCampo(409, 'EQUIPAMENTO_FORA', 'Equipamento substituído ou desativado.')
  if (!ativo.numero_serie) throw new ErroCampo(409, 'SEM_SERIE', 'Registre o número de série antes de comissionar.')
  const agora = new Date()
  ativo.medicoes.push({ ...medicao, tipo: 'COMISSIONAMENTO', data: agora, usuario: por })
  const de = ativo.status
  ativo.status = 'operacional'
  if (!ativo.data_instalacao) ativo.data_instalacao = agora
  ativo.data_comissionamento = agora
  ativo.comissionado_por = por
  ativo.historico.push({ tipo: 'comissionamento', data: agora, usuario: por, descricao: 'Comissionado (medição registrada)', status_de: de, status_para: 'operacional' })
  await ativo.save()
  return { status: ativo.status, medicao: vistaMedicao(ativo.medicoes.at(-1)) }
}

/**
 * Conteúdo próprio do As-Built (vai para o hash). Lança 409 com o que falta.
 * @param {object} projeto lean
 */
export async function conteudoAsBuilt(projeto) {
  const [executivo, conversores, modulos] = await Promise.all([
    CongelamentoTecnico.findOne({ projeto_id: projeto._id, marco: 'executivo_emitido' }).sort({ revisao: -1 }).select('revisao').lean(),
    conversoresDaObra(projeto),
    AtivoEquipamento.find({ projeto_id: projeto._id, empresa_id: projeto.empresa_id ?? null, tipo: 'modulo', status: { $nin: FORA } })
      .select('fabricante modelo quantidade arranjo_id').lean(),
  ])
  const falta = pendenciasAsBuilt({ executivo, conversores, listaObra: projeto.lista_obra ?? null })
  if (falta.length) throw new ErroCampo(409, 'ASBUILT_INCOMPLETO', `Ainda não dá para emitir o As-Built: ${falta.join(' ')}`)
  return {
    executivo_revisao: executivo.revisao,
    ativos: {
      execucao: { inicio_em: await inicioDaObra(projeto._id), conclusao_em: projeto.execucao?.conclusao_em ?? null },
      lista_obra: projeto.lista_obra ? { revisao: projeto.lista_obra.revisao ?? null, itens: projeto.lista_obra.itens, fechada: projeto.lista_obra.fechada } : null,
      conversores: conversores.map((a) => ({
        codigo: a.codigo, tipo: a.tipo, fabricante: a.fabricante, modelo: a.modelo, arranjo_id: a.arranjo_id,
        numero_serie: a.numero_serie, logger_id: a.logger_id, senha_definida: a.senha_definida,
        data_comissionamento: a.data_comissionamento, comissionado_por: a.comissionado_por, medicao: a.medicao,
      })),
      modulos: modulos.map((m) => ({ fabricante: m.fabricante, modelo: m.modelo, quantidade: m.quantidade, arranjo_id: m.arranjo_id ?? null })),
    },
  }
}

/** Engenharia reabre a lista da obra (o instalador volta a editar). Exige motivo. */
export async function reabrirListaObra({ projetoId, empresaId, motivo, por = null }) {
  const projeto = await projetoNoEscopo(projetoId, empresaId)
  const m = String(motivo ?? '').trim().slice(0, 300)
  if (!m) throw new ErroCampo(400, 'MOTIVO_OBRIGATORIO', 'Diga por que está reabrindo a lista.')
  const lista = projeto.lista_obra
  if (!lista?.fechada) throw new ErroCampo(409, 'LISTA_ABERTA', 'A lista da obra não está fechada.')
  const agora = new Date()
  const nova = { ...lista, fechada: null, historico: [...(lista.historico ?? []), { em: agora, por, resumo: `reabriu: ${m}` }].slice(-200) }
  await ProjetoFV.updateOne({ _id: projeto._id }, { $set: { lista_obra: nova } })
  return { lista_obra: { ...nova, resumo: resumoLista(nova) } }
}
