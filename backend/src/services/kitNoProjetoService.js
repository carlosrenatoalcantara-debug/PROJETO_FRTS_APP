/**
 * A opção veio de um kit cotado: o orçamento dela pode sair? — P1-COT-RESP-01.
 * Com a chave desligada, ou em opção montada à mão, não interfere em nada.
 */
import mongoose from 'mongoose'
import { Equipamento } from '../models/Equipamento.js'
import { ProjetoFV } from '../models/ProjetoFV.js'
import { respostaKitLigada } from './chavesFv.js'
import { arranjoDaOpcao, situacaoDoKit } from '../dominio/cotacao/kitNoProjeto.js'

export async function catalogoDe(ids) {
  const l = [...new Set(ids.filter(Boolean).map(String))].filter((x) => mongoose.Types.ObjectId.isValid(x))
  return l.length ? Equipamento.find({ _id: { $in: l } }).select('tipo fabricante modelo especificacoes ativo').lean() : []
}

export async function situacaoDaOpcao(projeto) {
  const a = arranjoDaOpcao(projeto)
  return situacaoDoKit(projeto, await catalogoDe([...(a?.paineis ?? []), ...(a?.inversores ?? [])].map((i) => i.equipamento_id ?? i.id)))
}

/** Chamado antes de criar ou emitir orçamento. */
export async function exigirKitLiberado({ projeto_ref, empresa_id = null }) {
  if (!projeto_ref || !(await respostaKitLigada())) return
  const p = await ProjetoFV.findOne({ _id: projeto_ref, empresa_id, kit_cotado: { $ne: null } })
    .select('arranjos fatura_extracao localizacao engenharia_eletrica kit_cotado').lean()
  if (!p) return
  const s = await situacaoDaOpcao(p)
  if (!s.liberado) {
    throw Object.assign(new Error(`O orçamento deste kit ainda não pode sair. ${s.motivos.join(' ')}`), { name: 'ErroDominioOrcamento', status: 422, codigo: 'KIT_NAO_LIBERADO' })
  }
}
