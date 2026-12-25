/**
 * Liga os equipamentos que já existem nas contas dos fabricantes aos clientes daqui.
 * O vínculo é um AtivoEquipamento sem projeto; a coleta diária passa a achá-lo pela série.
 */
import mongoose from 'mongoose'
import { AtivoEquipamento, PREFIXO_VINCULO } from '../models/AtivoEquipamento.js'
import { Cliente } from '../models/Cliente.js'
import { EI360Telemetry } from '../models/EI360Telemetry.js'
import { normalizarSerie } from '../ei360/comum.js'
import { ErroConexaoEi360 } from './ei360ConexaoService.js'
import { servicoDeye } from './ei360DeyeService.js'
import { servicoGrowatt } from './ei360GrowattService.js'

const SERVICOS = [servicoDeye, servicoGrowatt]
const VALIDADE_MS = 10 * 60000   // listar a Deye custa dezenas de chamadas
const MAX_ITENS = 500
const cache = new Map()

// ── Sugestão pelo nome ──────────────────────────────────────────────────────
const IGNORAR = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'usina', 'casa', 'residencia', 'solar', 'energia', 'fotovoltaica', 'ltda', 'me', 'epp', 'eireli', 'sa', 'uc'])
const palavras = (nome) => [...new Set(String(nome ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .split(/[^a-z0-9]+/).filter((p) => p.length > 1 && !/^\d+$/.test(p) && !IGNORAR.has(p)))]

/**
 * Cliente mais parecido com o nome da usina, ou null.
 * `certa` só quando os dois nomes têm as mesmas palavras (duas ou mais) e ninguém empata:
 * é a única que a tela marca sozinha.
 */
export function sugerirCliente(usina, clientes) {
  const alvo = palavras(usina)
  if (!alvo.length) return null
  let melhor = null
  let empate = false
  for (const c of clientes) {
    const nome = c.palavras ?? palavras(c.nome)
    const iguais = nome.filter((p) => alvo.includes(p)).length
    if (!iguais) continue
    const nota = iguais / Math.max(alvo.length, nome.length)
    if (melhor && nota === melhor.nota) empate = true
    if (!melhor || nota > melhor.nota) { melhor = { id: c.id, nota, iguais }; empate = false }
  }
  if (!melhor || empate || (melhor.iguais < 2 && melhor.nota < 1)) return null
  return { cliente_id: melhor.id, certa: melhor.iguais >= 2 && melhor.nota === 1 }
}

// ── Contas dos fabricantes ──────────────────────────────────────────────────
async function lerContas(empresa_id, { atualizar = false, servicos = SERVICOS, agora = Date.now, ...opcoes } = {}) {
  const chave = String(empresa_id)
  const guardado = cache.get(chave)
  if (!atualizar && guardado && agora() - guardado.em < VALIDADE_MS) return guardado
  const falhas = []
  const listas = await Promise.all(servicos.map(async (s) => {
    try {
      return ((await s.equipamentosDaConta(empresa_id, opcoes)) ?? [])
        .map((e) => ({ provider: s.provider, fabricante: s.nome, serie: normalizarSerie(e.serie), tipo: e.tipo, usina: e.usina, usina_id: e.usina_id || null }))
        .filter((e) => e.serie)
    } catch (e) {
      falhas.push({ fabricante: s.nome, erro: e?.seguro === true ? e.message : 'Falha ao consultar a conta.' })
      return []
    }
  }))
  const contas = { em: agora(), falhas, equipamentos: [...new Map(listas.flat().map((e) => [`${e.provider}:${e.serie}`, e])).values()] }
  if (!falhas.length) cache.set(chave, contas); else cache.delete(chave)
  return contas
}
/** Trocar a credencial troca a conta: a lista guardada deixa de valer. */
export const esquecerContas = (empresa_id) => cache.delete(String(empresa_id))

const ativosComSerie = (empresa_id) => AtivoEquipamento
  .find({ empresa_id, tipo: { $in: ['inversor', 'microinversor'] }, numero_serie: { $nin: [null, ''] } })
  .select('numero_serie cliente_id projeto_id').lean()

export async function equipamentosParaVincular(empresa_id, opcoes) {
  const [contas, docs, ativos] = await Promise.all([
    lerContas(empresa_id, opcoes),
    Cliente.find({ empresa_id }).select('nome cidade').sort({ nome: 1 }).lean(),
    ativosComSerie(empresa_id),
  ])
  const clientes = docs.map((c) => ({ id: String(c._id), nome: c.nome, cidade: c.cidade || '' }))
  const comPalavras = clientes.map((c) => ({ id: c.id, palavras: palavras(c.nome) }))
  const porSerie = new Map(ativos.map((a) => [normalizarSerie(a.numero_serie), a]))
  const equipamentos = contas.equipamentos.map((e) => {
    const ativo = porSerie.get(e.serie)
    return {
      ...e,
      cliente_id: ativo?.cliente_id ? String(ativo.cliente_id) : null,
      vinculado: Boolean(ativo),
      de_projeto: Boolean(ativo?.projeto_id),
      sugestao: ativo ? null : sugerirCliente(e.usina, comPalavras),
    }
  }).sort((a, b) => a.fabricante.localeCompare(b.fabricante) || a.usina.localeCompare(b.usina, 'pt-BR') || a.serie.localeCompare(b.serie))
  return { equipamentos, clientes, falhas: contas.falhas }
}

/** @param itens [{ provider, serie, cliente_id }] — também troca o cliente de um vínculo já feito */
export async function vincular(empresa_id, itens, { usuario = null, ...opcoes } = {}) {
  if (!Array.isArray(itens) || !itens.length || itens.length > MAX_ITENS) {
    throw new ErroConexaoEi360(400, 'DADOS_INVALIDOS', `Envie de 1 a ${MAX_ITENS} equipamentos.`)
  }
  if (itens.some((i) => typeof i?.cliente_id !== 'string' || !mongoose.Types.ObjectId.isValid(i.cliente_id))) {
    throw new ErroConexaoEi360(400, 'DADOS_INVALIDOS', 'Escolha o cliente de cada equipamento.')
  }
  const ids = [...new Set(itens.map((i) => i.cliente_id))]
  if (await Cliente.countDocuments({ _id: { $in: ids }, empresa_id }) !== ids.length) {
    throw new ErroConexaoEi360(404, 'CLIENTE_NAO_ENCONTRADO', 'Um dos clientes não existe mais. Atualize a lista.')
  }
  const { equipamentos } = await lerContas(empresa_id, opcoes)
  const naConta = new Map(equipamentos.map((e) => [`${e.provider}:${e.serie}`, e]))
  const pedidos = new Map(itens.map((i) => [`${i.provider}:${normalizarSerie(i.serie)}`, i.cliente_id]))
  for (const k of pedidos.keys()) {
    if (!naConta.has(k)) throw new ErroConexaoEi360(409, 'FORA_DA_CONTA', 'Um dos equipamentos não está mais na conta do fabricante. Atualize a lista.')
  }

  const porSerie = new Map((await ativosComSerie(empresa_id)).map((a) => [normalizarSerie(a.numero_serie), a]))
  const operacoes = []
  const providers = new Set()
  let de_projeto = 0
  for (const [k, cliente_id] of pedidos) {
    const e = naConta.get(k)
    // Com projeto, o cliente é o do projeto: não se troca por aqui.
    if (porSerie.get(e.serie)?.projeto_id) { de_projeto++; continue }
    providers.add(e.provider)
    const cliente = new mongoose.Types.ObjectId(cliente_id)
    const agora = new Date()
    operacoes.push({
      updateOne: {
        filter: { empresa_id: new mongoose.Types.ObjectId(String(empresa_id)), chave_origem: `${PREFIXO_VINCULO}${empresa_id}:${k}` },
        update: {
          $set: { cliente_id: cliente },
          $setOnInsert: {
            projeto_id: null, tipo: e.tipo, fabricante: e.fabricante, numero_serie: e.serie, status: 'operacional',
            localizacao: e.usina || null,
          },
          $push: { historico: { tipo: 'monitoramento', data: agora, usuario, descricao: 'Ligado ao cliente pela conta do fabricante' } },
        },
        upsert: true,
      },
    })
  }
  const r = operacoes.length ? await AtivoEquipamento.bulkWrite(operacoes) : { upsertedCount: 0 }
  for (const s of SERVICOS) if (providers.has(s.provider)) await s.pedirReleitura(empresa_id)
  return { novos: r.upsertedCount, alterados: operacoes.length - r.upsertedCount, de_projeto }
}

/** A mesma série foi lida em obra: as leituras passam ao equipamento do projeto e o vínculo some. */
export async function absorverVinculo(vinculoId, ativo) {
  const filtro = { _id: vinculoId, empresa_id: ativo.empresa_id, projeto_id: null, chave_origem: { $regex: `^${PREFIXO_VINCULO}` } }
  if (!(await AtivoEquipamento.exists(filtro))) return
  await EI360Telemetry.updateMany({ empresa_id: ativo.empresa_id, ativo_id: vinculoId }, { $set: { ativo_id: ativo._id } })
  await AtivoEquipamento.deleteOne(filtro)
}
