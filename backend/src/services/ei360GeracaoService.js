/**
 * Geração por cliente e usina: energia de cada dia, total do mês e quem parou.
 * Só lê o que a coleta já gravou; não consulta o fabricante.
 */
import mongoose from 'mongoose'
import { AtivoEquipamento, PREFIXO_VINCULO } from '../models/AtivoEquipamento.js'
import { Cliente } from '../models/Cliente.js'
import { EI360Connection } from '../models/EI360Connection.js'
import { EI360Telemetry } from '../models/EI360Telemetry.js'
import { ProjetoFV } from '../models/ProjetoFV.js'
import { diaLocal, FOLGA_FECHAMENTO_MS, somarDias } from '../ei360/comum.js'
import { ErroConexaoEi360, TIPOS_ATIVO } from './ei360ConexaoService.js'

const FUSO = 'America/Fortaleza'
const HORA = 3600000
const JANELA_DIAS = 16                // para trás do último dia fechado; além disso, busca só de quem faltou
const COLETA_ATRASADA_MS = 36 * HORA  // a coleta é diária: passou disso, uma falhou
const FABRICANTES = { DEYE_DIRECT: 'Deye', GROWATT_DIRECT: 'Growatt' }
const FORA_DE_USO = new Set(['substituido', 'desativado'])
const PARADOS = new Set(['sem_dados', 'sem_gerar'])   // quem nunca enviou dado não parou: vai em `sem_leitura`
const arredondar = (v) => Math.round(v * 1000) / 1000

/** Último dia encerrado (com a folga do conector) no instante dado. */
const ultimoDiaFechado = (instante) => somarDias(diaLocal(new Date(new Date(instante).getTime() - FOLGA_FECHAMENTO_MS), FUSO), -1)

const ENERGIA = { metric: 'generation_energy', reading_kind: 'interval', unit: 'kWh' }
// O id da leitura termina no dia local do equipamento (`SERIE:energia-dia:AAAA-MM-DD`).
const DIA_DA_LEITURA = { $substrCP: ['$source_record_id', { $subtract: [{ $strLenCP: '$source_record_id' }, 10] }, 10] }
const SO_DIARIAS = { source_record_id: { $regex: /:energia-dia:\d{4}-\d{2}-\d{2}$/ } }

/** kWh por ativo e dia. Conta reconectada relê os mesmos dias em outra conexão: vale a maior, nunca a soma. */
async function porAtivoEDia(empresa_id, de, ate) {
  const linhas = await EI360Telemetry.aggregate([
    { $match: { empresa_id, ...ENERGIA, ...SO_DIARIAS, measured_at: { $gte: new Date(`${de}T00:00:00Z`), $lt: new Date(`${somarDias(ate, 3)}T00:00:00Z`) } } },
    { $group: { _id: { a: '$ativo_id', d: DIA_DA_LEITURA }, kwh: { $max: '$value' }, provider: { $last: '$provider' } } },
  ])
  const mapa = new Map()
  for (const { _id: { a, d }, kwh, provider } of linhas) {
    if (d < de || d > ate) continue
    const k = String(a)
    if (!mapa.has(k)) mapa.set(k, { provider, dias: new Map() })
    mapa.get(k).dias.set(d, kwh)
  }
  return mapa
}

/** Último dia com leitura e último com energia, em todo o histórico dos ativos pedidos. */
async function ultimosDias(empresa_id, ids) {
  if (!ids.length) return new Map()
  const linhas = await EI360Telemetry.aggregate([
    { $match: { empresa_id, ativo_id: { $in: ids }, ...ENERGIA, ...SO_DIARIAS } },
    { $group: {
      _id: '$ativo_id', provider: { $last: '$provider' },
      leitura: { $max: DIA_DA_LEITURA },
      energia: { $max: { $cond: [{ $gt: ['$value', 0] }, DIA_DA_LEITURA, null] } },
    } },
  ])
  return new Map(linhas.map((l) => [String(l._id), l]))
}

function providerDoCadastro(ativo) {
  const origem = String(ativo.chave_origem ?? '')
  if (origem.startsWith(PREFIXO_VINCULO)) return origem.split(':')[2] ?? null
  return Object.keys(FABRICANTES).find((p) => String(ativo.fabricante ?? '').toLowerCase().includes(FABRICANTES[p].toLowerCase())) ?? null
}

/** Um dia sem dado é comum (internet); dois dias fechados seguidos contam como parada. */
export function estadoDoEquipamento({ emUso = true, conexao, cadastradoEm, leitura, energia }) {
  if (!emUso) return 'fora_de_uso'
  if (!conexao) return 'sem_conexao'
  if (!conexao.last_sync_at) return 'aguardando'
  if (!leitura) return new Date(cadastradoEm) > new Date(conexao.last_sync_at) ? 'aguardando' : 'nunca_leu'
  const limite = somarDias(ultimoDiaFechado(conexao.last_sync_at), -1)
  if (energia && energia >= limite) return 'ok'
  return leitura >= limite ? 'sem_gerar' : 'sem_dados'
}

export async function geracaoDoMes(empresa, { mes, agora = new Date() } = {}) {
  const empresa_id = new mongoose.Types.ObjectId(String(empresa))
  const fechado = ultimoDiaFechado(agora)
  const mesPedido = mes ?? fechado.slice(0, 7)
  if (typeof mesPedido !== 'string' || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(mesPedido) || mesPedido > diaLocal(agora, FUSO).slice(0, 7)) {
    throw new ErroConexaoEi360(400, 'MES_INVALIDO', 'Mês inválido.')
  }
  const primeiro = `${mesPedido}-01`
  const ultimo = somarDias(`${somarDias(primeiro, 31).slice(0, 7)}-01`, -1)

  const [ativos, conexoes, doMes, recentes] = await Promise.all([
    AtivoEquipamento.find({ empresa_id, tipo: { $in: TIPOS_ATIVO }, numero_serie: { $nin: [null, ''] } })
      .select('tipo fabricante modelo numero_serie cliente_id projeto_id chave_origem localizacao status createdAt').lean(),
    EI360Connection.find({ empresa_id, provider: { $in: Object.keys(FABRICANTES) }, status: { $ne: 'revoked' } })
      .sort({ createdAt: 1 }).select('provider last_sync_at last_sync_status last_sync_error createdAt').lean(),
    porAtivoEDia(empresa_id, primeiro, ultimo),
    porAtivoEDia(empresa_id, somarDias(fechado, -JANELA_DIAS), fechado),
  ])
  const conexaoDe = new Map(conexoes.map((c) => [c.provider, c]))

  // Dia de referência: o último que alguma conta conseguiu fechar.
  const fechados = conexoes.filter((c) => c.last_sync_at).map((c) => ultimoDiaFechado(c.last_sync_at)).sort()
  const dia = fechados.at(-1) ?? fechado

  const semEnergiaRecente = ativos.filter((a) => ![...(recentes.get(String(a._id))?.dias.values() ?? [])].some((v) => v > 0))
  const antigos = await ultimosDias(empresa_id, semEnergiaRecente.map((a) => a._id))

  const monitorados = ativos.map((a) => {
    const id = String(a._id)
    const recente = recentes.get(id)
    const antigo = antigos.get(id)
    const dias = [...(recente?.dias ?? [])].sort(([x], [y]) => (x < y ? -1 : 1))
    return {
      a, provider: recente?.provider ?? antigo?.provider ?? providerDoCadastro(a),
      leitura: antigo?.leitura ?? dias.at(-1)?.[0] ?? null,
      energia: antigo ? antigo.energia : dias.filter(([, v]) => v > 0).at(-1)?.[0] ?? null,
      doDia: recente?.dias.get(dia) ?? null, mes: doMes.get(id)?.dias ?? new Map(),
    }
  // Inversor de outra marca nunca lido não é monitorado: não é parada.
  }).filter((m) => m.provider && (m.leitura || conexaoDe.has(m.provider)))

  const projetos = new Map((await ProjetoFV.find({ _id: { $in: [...new Set(monitorados.map((m) => m.a.projeto_id).filter(Boolean).map(String))] }, empresa_id })
    .select('nome clienteId').lean()).map((p) => [String(p._id), p]))
  const clienteDe = (a) => String(a.cliente_id ?? projetos.get(String(a.projeto_id))?.clienteId ?? '') || null
  const nomes = new Map((await Cliente.find({ _id: { $in: [...new Set(monitorados.map((m) => clienteDe(m.a)).filter(Boolean))] }, empresa_id })
    .select('nome').lean()).map((c) => [String(c._id), c.nome]))

  const usinas = new Map()
  for (const { a, provider, leitura, energia, doDia, mes: dias } of monitorados) {
    const cliente_id = clienteDe(a)
    const fabricante = FABRICANTES[provider] ?? provider
    const id = a.projeto_id ? `projeto:${a.projeto_id}` : `${provider}:${cliente_id}:${a.localizacao ?? ''}`
    if (!usinas.has(id)) {
      usinas.set(id, {
        id, cliente_id, cliente: nomes.get(cliente_id) ?? null,
        usina: a.projeto_id ? projetos.get(String(a.projeto_id))?.nome ?? null : a.localizacao ?? null,
        fabricantes: new Set(), dia_kwh: null, mes_kwh: null, dias: {}, equipamentos: [],
      })
    }
    const u = usinas.get(id)
    const estado = estadoDoEquipamento({ emUso: !FORA_DE_USO.has(a.status), conexao: conexaoDe.get(provider), cadastradoEm: a.createdAt, leitura, energia })
    const total = dias.size ? [...dias.values()].reduce((s, v) => s + v, 0) : null
    u.fabricantes.add(fabricante)
    if (doDia != null) u.dia_kwh = (u.dia_kwh ?? 0) + doDia
    if (total != null) u.mes_kwh = (u.mes_kwh ?? 0) + total
    for (const [d, v] of dias) { const x = (u.dias[d] ??= { kwh: 0, lidos: 0 }); x.kwh += v; x.lidos++ }
    u.equipamentos.push({
      id: String(a._id), serie: a.numero_serie, tipo: a.tipo, fabricante, estado,
      serie_da_conta: String(a.chave_origem ?? '').startsWith(PREFIXO_VINCULO),   // veio do fabricante, não foi digitada
      dia_kwh: doDia, mes_kwh: total == null ? null : arredondar(total), ultima_leitura: leitura, ultima_geracao: energia,
    })
  }

  const lista = [...usinas.values()].map((u) => ({
    ...u, fabricantes: [...u.fabricantes].sort(),
    dia_kwh: u.dia_kwh == null ? null : arredondar(u.dia_kwh),
    mes_kwh: u.mes_kwh == null ? null : arredondar(u.mes_kwh),
    dias: Object.fromEntries(Object.entries(u.dias).map(([d, x]) => [d, { ...x, kwh: arredondar(x.kwh) }])),
    parados: u.equipamentos.filter((e) => PARADOS.has(e.estado)).length,
    sem_leitura: u.equipamentos.filter((e) => e.estado === 'nunca_leu').length,
    equipamentos: u.equipamentos.sort((x, y) => x.serie.localeCompare(y.serie)),
  })).sort((x, y) => (x.cliente ?? '~').localeCompare(y.cliente ?? '~', 'pt-BR') || (x.usina ?? '').localeCompare(y.usina ?? '', 'pt-BR'))

  return {
    mes: mesPedido, dia, ultimo_dia: ultimo < dia ? ultimo : dia,
    contas: conexoes.map((c) => ({
      fabricante: FABRICANTES[c.provider], ultima_coleta: c.last_sync_at,
      erro: c.last_sync_status === 'error' ? c.last_sync_error || 'A última coleta falhou.' : null,
      atrasada: Boolean(c.last_sync_at) && new Date(agora) - new Date(c.last_sync_at) > COLETA_ATRASADA_MS,
    })),
    usinas: lista,
  }
}
