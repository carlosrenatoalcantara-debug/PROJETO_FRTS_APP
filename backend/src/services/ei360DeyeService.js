/**
 * Conexão da empresa com a DeyeCloud: cadastro, estado e coleta.
 *
 * Uma conexão Deye por empresa. A senha digitada vira SHA-256 aqui (é o formato que
 * a Deye exige) e nunca é guardada nem devolvida; o conjunto vai cifrado no banco.
 */
import { createHash } from 'node:crypto'
import mongoose from 'mongoose'
import { AtivoEquipamento } from '../models/AtivoEquipamento.js'
import { EI360Connection } from '../models/EI360Connection.js'
import { EI360Telemetry } from '../models/EI360Telemetry.js'
import { createConnectorRegistry } from '../ei360/connectorRegistry.js'
import { createDeyeClient, DeyeApiError } from '../ei360/deye/deyeClient.js'
import { createDeyeConnector, criarListarAtivos } from '../ei360/deye/deyeConnector.js'
import { createEi360TelemetryIngestionService, EI360IngestionError } from './ei360TelemetryIngestion.js'
import { encryptEi360Secrets, validarConfiguracaoCriptografiaEi360 } from './ei360SecretService.js'

const PROVIDER = 'DEYE_DIRECT'
const DIA = 24 * 3600000
export const DIAS_PRIMEIRA_COLETA = 30
export const DIAS_RELEITURA = 15   // alcança o equipamento que ficou sem internet
export const TIPOS_ATIVO = ['inversor', 'microinversor']

export class ErroConexaoDeye extends Error {
  constructor(status, codigo, mensagem, extra = {}) {
    super(mensagem)
    Object.assign(this, { status, codigo, extra })
  }
}

const coletando = new Set()   // ids de conexão com coleta em andamento neste processo
const texto = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

export function cifraConfigurada() {
  try { return validarConfiguracaoCriptografiaEi360() } catch { return false }
}

const buscarConexao = (empresa_id) =>
  EI360Connection.findOne({ empresa_id, provider: PROVIDER, status: { $ne: 'revoked' } }).sort({ createdAt: -1 })

export async function estadoDeye(empresa_id) {
  const base = { empresa_id, tipo: { $in: TIPOS_ATIVO } }
  const [con, total, comSerie] = await Promise.all([
    buscarConexao(empresa_id),
    AtivoEquipamento.countDocuments(base),
    AtivoEquipamento.countDocuments({ ...base, numero_serie: { $nin: [null, ''] } }),
  ])
  return {
    cifra_configurada: cifraConfigurada(),
    ativos: { total, com_serie: comSerie },
    conexao: con && {
      conta: con.provider_account_ref,
      status: con.status,
      criada_em: con.consent_granted_at,
      coletando: coletando.has(String(con._id)),
      ultima_coleta: con.last_sync_at,
      ultimo_status: con.last_sync_status,
      ultimo_erro: con.last_sync_error,
      resultado: con.last_sync_result ?? null,
    },
  }
}

/** Confere as credenciais na Deye e só então grava. Troca as anteriores, se houver. */
export async function salvarConexaoDeye(empresa_id, corpo = {}, { criarCliente = createDeyeClient } = {}) {
  if (!cifraConfigurada()) {
    throw new ErroConexaoDeye(503, 'CIFRA_AUSENTE', 'O servidor está sem a ENCRYPTION_KEY: a credencial não pode ser guardada com segurança.')
  }
  const senha = typeof corpo.senha === 'string' ? corpo.senha.trim() : ''
  if (!senha) throw new ErroConexaoDeye(400, 'DADOS_INVALIDOS', 'Informe a senha da conta DeyeCloud.')
  const segredos = {
    regiao: texto(corpo.regiao) || 'us',
    app_id: texto(corpo.app_id),
    app_secret: texto(corpo.app_secret),
    email: texto(corpo.email),
    password_sha256: createHash('sha256').update(senha, 'utf8').digest('hex'),
  }
  const pedido = Number(corpo.company_id) || null

  let conta = 'Conta pessoal'
  let usinas
  try {
    const empresas = await criarCliente(segredos).empresas()
    const escolhida = pedido ? empresas.find((e) => Number(e.companyId) === pedido) : (empresas.length === 1 ? empresas[0] : null)
    if (empresas.length && !escolhida) {
      throw new ErroConexaoDeye(409, 'ESCOLHER_EMPRESA', 'A conta tem mais de uma empresa. Escolha qual usar.', {
        empresas: empresas.map((e) => ({ id: e.companyId, nome: e.companyName })),
      })
    }
    if (escolhida) { segredos.company_id = escolhida.companyId; conta = String(escolhida.companyName ?? '').slice(0, 200) }
    usinas = (await criarCliente(segredos).usinas()).length
  } catch (e) {
    if (e instanceof ErroConexaoDeye) throw e
    if (!(e instanceof DeyeApiError)) throw e
    if (e.codigo === 'DEYE_CREDENCIAL' || e.codigo === 'DEYE_REGIAO') throw new ErroConexaoDeye(400, 'DADOS_INVALIDOS', e.message)
    if (e.codigo === 'DEYE_RECUSOU') throw new ErroConexaoDeye(422, 'DEYE_RECUSOU', 'A Deye recusou o acesso. Confira e-mail, senha, AppId, AppSecret e região.')
    throw new ErroConexaoDeye(502, 'DEYE_INDISPONIVEL', e.message)
  }

  const con = (await buscarConexao(empresa_id)) || new EI360Connection({ empresa_id, provider: PROVIDER })
  Object.assign(con, {
    provider_account_ref: conta, status: 'active',
    consent_granted_at: new Date(), consent_revoked_at: null,
    secret_ciphertext: encryptEi360Secrets(segredos, con._id),
    last_sync_error: null,
  })
  await con.save()
  return { conta, usinas }
}

/** Apaga a credencial. As leituras já gravadas ficam. */
export async function removerConexaoDeye(empresa_id) {
  const r = await EI360Connection.updateMany(
    { empresa_id, provider: PROVIDER, status: { $ne: 'revoked' } },
    { $set: { status: 'revoked', consent_revoked_at: new Date(), secret_ciphertext: null } },
  )
  if (!r.modifiedCount) throw new ErroConexaoDeye(404, 'SEM_CONEXAO', 'Não há conexão com a Deye.')
}

/** Uma coleta de energia. Nunca lança por falha da Deye: registra na conexão. */
async function coletar(con, { criarCliente, agora = () => new Date() } = {}) {
  const { _id, empresa_id } = con
  const avisos = {}
  const inicio = agora()
  const gravar = (campos) => EI360Connection.updateOne({ _id, empresa_id, status: { $ne: 'revoked' } }, { $set: campos })
  try {
    const servico = createEi360TelemetryIngestionService({
      Connection: EI360Connection, Asset: AtivoEquipamento, Telemetry: EI360Telemetry, clock: agora,
      connectorRegistry: createConnectorRegistry([createDeyeConnector({
        listarAtivos: criarListarAtivos(AtivoEquipamento),
        avisar: (codigo, { quantidade }) => { avisos[codigo] = quantidade },
        agora,
        ...(criarCliente ? { criarCliente } : {}),
      })]),
    })
    const r = await servico.ingestConnection({
      empresa_id, connection_id: _id,
      since: new Date(inicio.getTime() - (con.last_sync_at ? DIAS_RELEITURA : DIAS_PRIMEIRA_COLETA) * DIA),
      until: inicio,   // com fim definido o conector traz só energia: potência diária só ocuparia espaço
    })
    const resultado = {
      recebidas: r.received, novas: r.inserted, atualizadas: r.updated,
      fora_da_conta: avisos.ATIVO_FORA_DA_CONTA || 0, series_repetidas: avisos.SERIE_REPETIDA || 0,
    }
    await gravar({ last_sync_error: null, last_sync_result: resultado })
    return { ok: true, resultado }
  } catch (e) {
    const mensagem = e instanceof EI360IngestionError ? e.message : 'Falha interna ao gravar as leituras.'
    if (!(e instanceof EI360IngestionError)) console.error('[EI360] coleta Deye:', e?.name, e?.code ?? '')
    await gravar({ last_sync_status: 'error', last_sync_error: mensagem.slice(0, 300) })
    return { ok: false, erro: mensagem }
  }
}

async function coletarComTrava(con, opcoes) {
  const id = String(con._id)
  if (coletando.has(id)) return null
  coletando.add(id)
  try { return await coletar(con, opcoes) } finally { coletando.delete(id) }
}

/** Dispara a coleta e devolve a promessa; a rota responde sem esperar por ela. */
export async function iniciarColetaDeye(empresa_id, opcoes) {
  const con = await buscarConexao(empresa_id)
  if (!con || con.status !== 'active') throw new ErroConexaoDeye(404, 'SEM_CONEXAO', 'Não há conexão ativa com a Deye.')
  if (coletando.has(String(con._id))) throw new ErroConexaoDeye(409, 'COLETA_EM_ANDAMENTO', 'Já há uma coleta em andamento.')
  return { fim: coletarComTrava(con, opcoes) }
}

/** Todas as empresas, uma de cada vez. */
export async function coletarTodasDeye(opcoes) {
  if (mongoose.connection.readyState !== 1) return { conexoes: 0, falhas: 0 }
  const conexoes = await EI360Connection.find({ provider: PROVIDER, status: 'active' })
  let falhas = 0
  for (const con of conexoes) {
    const r = await coletarComTrava(con, opcoes).catch(() => ({ ok: false }))
    if (r && !r.ok) falhas++
  }
  return { conexoes: conexoes.length, falhas }
}
