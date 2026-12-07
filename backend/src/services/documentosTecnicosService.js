/**
 * Documentos técnicos do projeto FV — unifilar + memorial de cálculo.
 *
 * Um caminho só para montar (o que a tela de Engenharia mostra) e para
 * congelar (o que vai para a concessionária e para o Projeto Executivo): o
 * congelado é exatamente o que a tela mostrava naquele instante.
 */
import mongoose from 'mongoose'
import { ProjetoFV } from '../models/ProjetoFV.js'
import { CongelamentoTecnico } from '../models/CongelamentoTecnico.js'
import { carregarCatalogoDoUnifilar } from '../dominio/unifilar/carregarCatalogo.js'
import { gerarUnifilarDoProjeto } from '../dominio/unifilar/index.js'
import { montarMemorialCalculo } from '../dominio/memorial/memorialCalculo.js'
import { impedimentoDoMarco, montarCongelamento } from '../dominio/memorial/congelamento.js'

/** Unifilar + memorial do estado ATUAL. `projeto` lean, com `clienteId` populado se possível. */
export async function montarDocumentosTecnicos(projeto) {
  const catalogo = await carregarCatalogoDoUnifilar(projeto)
  const unifilar = gerarUnifilarDoProjeto(projeto, { nomeCliente: projeto?.clienteId?.nome ?? null, ...catalogo })
  const { _rtDosDocumentos } = await import('../controllers/homologacaoController.js')
  const rt = await _rtDosDocumentos(projeto).catch(() => null)
  return { unifilar, memorial: montarMemorialCalculo({ projeto, unifilar, rt }) }
}

/** Lista de material elétrico do unifilar, casada com o Catálogo Mestre da empresa. */
export async function montarListaMaterial(projeto, empresaId) {
  const { montarListaMaterialFV } = await import('../dominio/materiais/listaMaterialFV.js')
  const { casarItens } = await import('./materialMatcherService.js')
  const catalogo = await carregarCatalogoDoUnifilar(projeto)
  const unifilar = gerarUnifilarDoProjeto(projeto, { nomeCliente: projeto?.clienteId?.nome ?? null, ...catalogo })
  const { itens, impedimento } = montarListaMaterialFV({ projeto, unifilar })
  return { impedimento, itens: itens.length ? await casarItens(itens, empresaId) : [] }
}

/**
 * Congela unifilar + memorial no marco. Lança `{status, codigo}` quando o
 * marco não pode congelar (ex.: Executivo com item não conforme).
 *
 * @param {string} projetoId
 * @param {{ marco: string, por?: string|null, filtroEscopo?: object }} opts
 *        `filtroEscopo`: o filtro já escopado (`aplicarEscopo`) do chamador.
 */
export async function congelarDocumentosTecnicos(projetoId, { marco, por = null, filtroEscopo = null } = {}) {
  if (!mongoose.Types.ObjectId.isValid(projetoId)) throw Object.assign(new Error('ID inválido'), { status: 400 })
  const projeto = await ProjetoFV.findOne(filtroEscopo ?? { _id: projetoId }).populate('clienteId', 'nome').lean()
  if (!projeto) throw Object.assign(new Error('Projeto não encontrado'), { status: 404 })

  const { unifilar, memorial } = await montarDocumentosTecnicos(projeto)
  const impedimento = impedimentoDoMarco(marco, memorial)
  if (impedimento) throw Object.assign(new Error(impedimento.motivo), { status: 409, codigo: impedimento.codigo })

  const ultimo = await CongelamentoTecnico.findOne({ projeto_id: projeto._id, marco }).sort({ revisao: -1 }).select('revisao').lean()
  const revisao = ultimo ? ultimo.revisao + 1 : 0
  const dados = montarCongelamento({ marco, revisao, unifilar, memorial, por })
  const doc = await CongelamentoTecnico.create({ ...dados, projeto_id: projeto._id, empresa_id: projeto.empresa_id ?? null })
  return { _id: doc._id, marco, revisao, hash: dados.hash, situacao: dados.situacao, criado_em: dados.criado_em }
}

/** Lista sem o conteúdo pesado (SVG e memorial). */
export async function listarCongelamentos(projetoId) {
  return CongelamentoTecnico.find({ projeto_id: projetoId })
    .select('marco revisao criado_em criado_por hash situacao')
    .sort({ criado_em: -1 }).lean()
}

export async function obterCongelamento(projetoId, congelamentoId) {
  if (!mongoose.Types.ObjectId.isValid(congelamentoId)) return null
  return CongelamentoTecnico.findOne({ _id: congelamentoId, projeto_id: projetoId }).lean()
}
