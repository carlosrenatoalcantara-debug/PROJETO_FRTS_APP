/**
 * Tabela de preços de kit do distribuidor — P1-COT-LISTA-01.
 *
 * Importar cria um RASCUNHO; a lista em uso só muda ao publicar, numa gravação só.
 * Usar um kit copia os valores para uma proposta: lista nova não altera orçamento.
 */
import { createHash } from 'node:crypto'
import mongoose from 'mongoose'
import { ListaKit } from '../models/ListaKit.js'
import { Fornecedor } from '../models/Fornecedor.js'
import { ErroCotacao } from '../dominio/cotacao/cotacaoMaterial.js'
import { tipoReal } from '../dominio/arquivos/tipoReal.js'
import { textoDaCelula } from '../dominio/arquivos/xlsx.js'
import { lerIsolado } from './leituraIsolada.js'
import { pedidoDaLista, projetoDoPedido } from './cotacaoKitService.js'
import { respostaDaLista } from './respostaKitService.js'
import { UFS, requisitosDoKit } from '@fortesolar/fv-shared/projeto/cotacao-kit'
import { dataValida, hojeEmFortaleza } from '@fortesolar/fv-shared/projeto/resposta-kit'
import { TIPOS_TELHADO } from '@fortesolar/fv-shared/telhado'
import {
  MAX_LINHAS_LISTA, buscarKits, chaveNome, kitVencido, lerLista, propostaDoKit, reaproveitarAba, sugerirAba, validarMapa, valeAte,
} from '@fortesolar/fv-shared/projeto/lista-kit'

export const LIMITE_MB = 10
const RASCUNHO_MS = 7 * 86400000
const MAX_RASCUNHOS = 10          // por empresa: cada um guarda um arquivo
const AMOSTRA = 6
const MOSTRAR = 300
const oid = (x) => (/^[a-f0-9]{24}$/i.test(String(x ?? '')) ? new mongoose.Types.ObjectId(String(x)) : null)
const emp = (e) => e ?? null
const bytes = (d) => (Buffer.isBuffer(d) ? d : Buffer.from(d.buffer))   // .lean() devolve Binary
const erro = (status, codigo, msg, mais = {}) => Object.assign(new ErroCotacao(status, codigo, msg), mais)

async function distribuidorDe({ empresaId, id }) {
  const f = oid(id) && await Fornecedor.findOne({ _id: oid(id), empresa_id: emp(empresaId), ativo: { $ne: false }, 'topologias.0': { $exists: true } }).lean()
  if (!f) throw erro(404, 'FORNECEDOR_NAO_ENCONTRADO', 'Escolha o distribuidor.')
  return f
}
const abrir = (ext, dados) => lerIsolado(ext === 'csv' ? 'csv' : 'abas', { dados }, { limiteMs: 20000 }).then((r) => r.abas, (e) => { throw erro(415, e.codigo ?? 'ARQUIVO_INVALIDO', e.message) })

async function rascunhoDe({ empresaId, listaId }) {
  const l = oid(listaId) && await ListaKit.findOne({ _id: oid(listaId), empresa_id: emp(empresaId) }).select('+dados').lean()
  if (!l) throw erro(404, 'LISTA_NAO_ENCONTRADA', 'Importação não encontrada. Envie o arquivo de novo.')
  return l
}

/** Abas com uma amostra, para a pessoa conferir o que é cada coluna. */
function vistaDoRascunho(l, abas, mapa) {
  return {
    lista_id: String(l._id), escopo: l.escopo, valida_ate: l.valida_ate ?? null,
    abas: abas.map((a, i) => ({
      nome: a.nome, total: a.linhas.length, mapa: mapa[i],
      linhas: a.linhas.slice(0, 20).map((x) => x.slice(0, 40).map(textoDaCelula).map((t) => t.slice(0, 60))),
    })),
    amostra: AMOSTRA,
  }
}

// ─── Importar ───────────────────────────────────────────────────────────────
export async function importarLista({ empresaId, distribuidorId, escopo, buffer, por = null }) {
  const f = await distribuidorDe({ empresaId, id: distribuidorId })
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw erro(400, 'SEM_ARQUIVO', 'Escolha a planilha.')
  if (buffer.length > LIMITE_MB * 1024 * 1024) throw erro(413, 'ARQUIVO_GRANDE', `O arquivo passa de ${LIMITE_MB} MB.`)
  const tipo = tipoReal(buffer)
  const comecoBinario = ['504b', 'd0cf'].includes(buffer.subarray(0, 2).toString('hex'))   // outro ZIP ou .xls antigo
  if ((tipo && tipo.ext !== 'xlsx') || (!tipo && comecoBinario)) throw erro(415, 'TIPO_INVALIDO', 'Mande a lista em XLSX ou CSV. Se for .xls antigo, abra e salve como .xlsx.')
  const ext = tipo ? 'xlsx' : 'csv'
  const abas = await abrir(ext, buffer)
  const nomeEscopo = String(escopo ?? '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Geral'
  const escopo_chave = chaveNome(nomeEscopo)
  if (!escopo_chave) throw erro(400, 'ESCOPO_INVALIDO', 'Dê um nome com letras para a lista.')

  // O que já foi confirmado antes para este distribuidor; mesma lista primeiro.
  const antes = await ListaKit.find({ empresa_id: emp(empresaId), distribuidor_id: f._id, mapa: { $ne: null } }).sort({ criado_em: -1 }).limit(20).select('mapa escopo_chave').lean()
  const salvos = [...antes].sort((a, b) => (b.escopo_chave === escopo_chave) - (a.escopo_chave === escopo_chave)).flatMap((l) => l.mapa)
  const mapa = abas.map((a) => {
    const candidatos = salvos.filter((m) => chaveNome(m.nome) === chaveNome(a.nome) || (abas.length === 1 && m.usar))
    for (const m of candidatos) { const r = reaproveitarAba(a, m); if (r) return r }
    return sugerirAba(a)
  })

  const velhos = await ListaKit.find({ empresa_id: emp(empresaId), estado: 'rascunho' }).sort({ criado_em: -1 }).skip(MAX_RASCUNHOS - 1).select('_id').lean()
  if (velhos.length) await ListaKit.deleteMany({ _id: { $in: velhos.map((v) => v._id) }, empresa_id: emp(empresaId), estado: 'rascunho' })
  const l = await ListaKit.create({
    empresa_id: emp(empresaId), distribuidor_id: f._id, escopo: nomeEscopo, escopo_chave, dados: buffer, criado_por: por,
    arquivo: { nome: `lista-${ext}`, ext, hash: createHash('sha256').update(buffer).digest('hex'), tamanho: buffer.length },
    expira_em: new Date(Date.now() + RASCUNHO_MS),
  })
  return vistaDoRascunho(l, abas, mapa)
}

/** Confere a planilha com o mapa da pessoa. Não publica. */
export async function previaDaLista({ empresaId, listaId, mapa, validaAte }) {
  const l = await rascunhoDe({ empresaId, listaId })
  if (l.estado !== 'rascunho') throw erro(409, 'JA_PUBLICADA', 'Esta lista já foi publicada.')
  const abas = await abrir(l.arquivo.ext, bytes(l.dados))
  const m = validarMapa(mapa, abas)
  if (m.erros.length) throw erro(422, 'MAPA_INCOMPLETO', m.erros[0], { erros: m.erros })
  const valida_ate = validaAte ? String(validaAte) : null
  if (valida_ate && !dataValida(valida_ate)) throw erro(400, 'DATA_INVALIDA', 'Confira a data de validade da lista.')
  const r = lerLista(abas, m.abas)
  if (r.kits.length > MAX_LINHAS_LISTA) throw erro(422, 'LISTA_GRANDE', `A lista passa de ${MAX_LINHAS_LISTA} kits. Separe em listas menores.`)
  const resumo = { validas: r.kits.length, erros: r.erros.length, ignoradas: r.ignoradas }
  const gravou = await ListaKit.updateOne({ _id: l._id, estado: 'rascunho' }, { $set: { mapa: m.abas, valida_ate, resumo } })
  if (!gravou.matchedCount) throw erro(409, 'JA_PUBLICADA', 'Esta lista já foi publicada.')
  const fim = { valida_ate, publicada_em: new Date() }
  return {
    lista_id: String(l._id), resumo, vencidos: r.kits.filter((k) => kitVencido(k, fim)).length,
    kits: r.kits.slice(0, MOSTRAR).map((k) => ({ ...k, vale_ate: valeAte(k, fim) })), erros: r.erros.slice(0, MOSTRAR),
  }
}

/** Publica o que a prévia mostrou. Com linha errada, só com o "sim" para deixá-las de fora. */
export async function publicarLista({ empresaId, listaId, semErros = false, por = null }) {
  const l = await rascunhoDe({ empresaId, listaId })
  if (l.estado === 'publicada') return { versao: l.versao }   // segundo toque
  if (!l.mapa) throw erro(409, 'SEM_PREVIA', 'Confira a prévia antes de publicar.')
  await distribuidorDe({ empresaId, id: l.distribuidor_id })
  const r = lerLista(await abrir(l.arquivo.ext, bytes(l.dados)), l.mapa)
  if (!r.kits.length) throw erro(422, 'SEM_KIT_VALIDO', 'Nenhuma linha válida: a lista em uso continua a mesma.')
  if (r.erros.length && semErros !== true) throw erro(422, 'TEM_ERROS', `${r.erros.length} linha(s) com erro. Confirme que quer publicar só as ${r.kits.length} válidas.`)
  const onde = { empresa_id: l.empresa_id ?? null, distribuidor_id: l.distribuidor_id, escopo_chave: l.escopo_chave }
  for (let i = 0; i < 6; i++) {
    const [ultima] = await ListaKit.find({ ...onde, versao: { $exists: true } }).sort({ versao: -1 }).limit(1).select('versao').lean()
    const versao = (ultima?.versao ?? 0) + 1
    try {
      // `mapa` e `valida_ate` no filtro: se alguém refez a prévia em outra tela, não publica o que não foi visto.
      const ok = await ListaKit.updateOne({ _id: l._id, estado: 'rascunho', mapa: l.mapa, valida_ate: l.valida_ate },
        { $set: { estado: 'publicada', versao, kits: r.kits, publicada_em: new Date(), publicada_por: por, resumo: { validas: r.kits.length, erros: r.erros.length, ignoradas: r.ignoradas } }, $unset: { dados: 1, expira_em: 1 } })
      if (ok.matchedCount) return { versao }
      const agora = await rascunhoDe({ empresaId, listaId })
      if (agora.estado === 'publicada') return { versao: agora.versao }
      throw erro(409, 'JA_MUDOU', 'A prévia mudou em outra tela. Confira de novo.')
    } catch (e) { if (e?.code !== 11000) throw e }
  }
  throw erro(409, 'TENTE_DE_NOVO', 'Outra lista foi publicada ao mesmo tempo. Tente de novo.')
}

// ─── Em uso ─────────────────────────────────────────────────────────────────
/** A de maior versão de cada distribuidor e escopo, se não foi retirada. */
async function vigentes({ empresaId, comKits = false }) {
  const topo = await ListaKit.aggregate([
    { $match: { empresa_id: oid(empresaId), estado: 'publicada' } },   // aggregate não converte texto em ObjectId
    { $project: { distribuidor_id: 1, escopo_chave: 1, versao: 1, retirada_em: 1 } },
    { $sort: { versao: -1 } },
    { $group: { _id: { d: '$distribuidor_id', e: '$escopo_chave' }, id: { $first: '$_id' }, retirada_em: { $first: '$retirada_em' } } },
    { $match: { retirada_em: null } },
  ])
  const [listas, nomes] = await Promise.all([
    ListaKit.find({ _id: { $in: topo.map((t) => t.id) } }).select(comKits ? '+kits' : '').lean(),
    Fornecedor.find({ empresa_id: emp(empresaId), ativo: { $ne: false }, 'topologias.0': { $exists: true } }).lean(),
  ])
  return listas.map((l) => ({ l, f: nomes.find((n) => n._id.equals(l.distribuidor_id)) })).filter((x) => x.f)
    .map(({ l, f }) => ({ ...l, _id: String(l._id), fornecedor: f, distribuidor: { _id: String(f._id), nome: f.nome } }))
}

export async function listarListas({ empresaId }) {
  const v = await vigentes({ empresaId })
  return { listas: v.map((l) => ({ _id: l._id, distribuidor: l.distribuidor, escopo: l.escopo, versao: l.versao, publicada_em: l.publicada_em, valida_ate: l.valida_ate ?? null, kits: l.resumo?.validas ?? 0 }))
    .sort((a, b) => a.distribuidor.nome.localeCompare(b.distribuidor.nome) || a.escopo.localeCompare(b.escopo)) }
}

/** Tira de uso. As versões anteriores não voltam; propostas já criadas continuam. */
export async function retirarLista({ empresaId, listaId }) {
  const alvo = (await vigentes({ empresaId })).find((l) => l._id === String(listaId))
  if (!alvo) throw erro(404, 'LISTA_NAO_ENCONTRADA', 'Esta lista não está mais em uso.')
  await ListaKit.updateOne({ _id: oid(listaId), empresa_id: emp(empresaId) }, { $set: { retirada_em: new Date() } })
  return {}
}

// ─── Busca no projeto ───────────────────────────────────────────────────────
const um = (v, aceitos) => (aceitos.includes(v) ? v : null)
/** `null` no filtro = "qualquer". Sem nada escolhido, a tela manda o que o projeto diz. */
function filtrosDe(q = {}) {
  return {
    tipo: um(q.tipo, ['string', 'micro']), telhado: um(q.telhado, TIPOS_TELHADO.map((t) => t.valor)),
    fases: um(q.fases, ['monofásica', 'bifásica', 'trifásica']), uf: um(q.uf, UFS), tensao_v: /^\d{3}$/.test(String(q.tensao_v ?? '')) ? Number(q.tensao_v) : null,
  }
}

export async function kitsParaOProjeto({ projetoId, empresaId, filtros }) {
  const { kwp } = requisitosDoKit(await projetoDoPedido({ projetoId, empresaId }))
  if (!kwp) throw erro(422, 'SEM_POTENCIA', 'Calcule e salve a Necessidade primeiro.')
  const listas = await vigentes({ empresaId, comKits: true })
  const f = filtrosDe(filtros)
  return { kwp, filtros: f, hoje: hojeEmFortaleza(), total_listas: listas.length, ...buscarKits({ listas, filtros: f, kwp }) }
}

/** Kit escolhido → proposta para conferir no projeto, com os valores copiados da lista. */
export async function usarKitDaLista({ projetoId, empresaId, listaId, aba, linha, por = null }) {
  const lista = (await vigentes({ empresaId, comKits: true })).find((l) => l._id === String(listaId))
  const kit = lista?.kits.find((k) => k.aba === aba && k.linha === Number(linha))
  if (!kit) throw erro(409, 'LISTA_MUDOU', 'A lista mudou. Recarregue a página e escolha de novo.')
  if (kitVencido(kit, lista)) throw erro(409, 'KIT_VENCIDO', 'O preço deste kit venceu. Peça uma lista nova ou uma cotação.')
  const chave = `lista-${lista._id}-${lista.kits.indexOf(kit)}`
  const cotacao = await pedidoDaLista({ projetoId, empresaId, distribuidor: lista.fornecedor, kit, chave, por })
  return respostaDaLista({ cotacao, dados: propostaDoKit(kit, lista), chave: 'lista', recebida_em: lista.publicada_em })
}
