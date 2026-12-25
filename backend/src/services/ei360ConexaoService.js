/**
 * Conexão de uma empresa com a conta de um fabricante: cadastro, estado e coleta.
 * Uma conexão por empresa e fabricante; a credencial vai cifrada no banco e não volta.
 */
import mongoose from 'mongoose'
import { AtivoEquipamento } from '../models/AtivoEquipamento.js'
import { EI360Connection } from '../models/EI360Connection.js'
import { EI360Telemetry } from '../models/EI360Telemetry.js'
import { createConnectorRegistry } from '../ei360/connectorRegistry.js'
import { criarListarAtivos } from '../ei360/comum.js'
import { createEi360TelemetryIngestionService, EI360IngestionError } from './ei360TelemetryIngestion.js'
import { decryptEi360Secrets, encryptEi360Secrets, validarConfiguracaoCriptografiaEi360 } from './ei360SecretService.js'

const DIA = 24 * 3600000
const DIAS_COMPLETO = 30
export const TIPOS_ATIVO = ['inversor', 'microinversor']

export class ErroConexaoEi360 extends Error {
  constructor(status, codigo, mensagem, extra = {}) {
    super(mensagem)
    Object.assign(this, { status, codigo, extra })
  }
}

export const texto = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const coletando = new Set()   // ids de conexão com coleta em andamento neste processo

function cifraConfigurada() {
  try { return validarConfiguracaoCriptografiaEi360() } catch { return false }
}

/**
 * @param nome fabricante, como aparece nas mensagens ("a Deye")
 * @param conferir (corpo, { criarCliente }) → { segredos, conta, resumo }; testa na origem e lança ErroConexaoEi360
 * @param criarConector ({ con, listarAtivos, avisar, agora, criarCliente? }) → conector (pode ser assíncrono)
 * @param listar (segredos, { criarCliente? }) → equipamentos geradores da conta: [{ serie, tipo, usina, detalhe }]
 * @param diasDaColeta (con) → quantos dias para trás pedir
 */
export function criarServicoConexao({ provider, nome, conferir, listar, criarConector, diasDaColeta }) {
  const buscarConexao = (empresa_id) =>
    EI360Connection.findOne({ empresa_id, provider, status: { $ne: 'revoked' } }).sort({ createdAt: -1 })

  async function estado(empresa_id) {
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

  /** Confere a credencial na origem e só então grava. Troca a anterior, se houver. */
  async function salvar(empresa_id, corpo = {}, opcoes = {}) {
    if (!cifraConfigurada()) {
      throw new ErroConexaoEi360(503, 'CIFRA_AUSENTE', 'O servidor está sem a ENCRYPTION_KEY: a credencial não pode ser guardada com segurança.')
    }
    const { segredos, conta, resumo } = await conferir(corpo, opcoes)
    const con = (await buscarConexao(empresa_id)) || new EI360Connection({ empresa_id, provider })
    Object.assign(con, {
      provider_account_ref: conta, status: 'active',
      consent_granted_at: new Date(), consent_revoked_at: null,
      secret_ciphertext: encryptEi360Secrets(segredos, con._id),
      last_sync_error: null,
    })
    await con.save()
    return { conta, ...resumo }
  }

  /** Apaga a credencial. As leituras já gravadas ficam. */
  async function remover(empresa_id) {
    const r = await EI360Connection.updateMany(
      { empresa_id, provider, status: { $ne: 'revoked' } },
      { $set: { status: 'revoked', consent_revoked_at: new Date(), secret_ciphertext: null } },
    )
    if (!r.modifiedCount) throw new ErroConexaoEi360(404, 'SEM_CONEXAO', `Não há conexão com a ${nome}.`)
  }

  /** Uma coleta de energia. Nunca lança por falha da origem: registra na conexão. */
  async function coletar(con, { criarCliente, agora = () => new Date(), ...extras } = {}) {
    const { _id, empresa_id } = con
    const avisos = {}
    const inicio = agora()
    const gravar = (campos) => EI360Connection.updateOne({ _id, empresa_id, status: { $ne: 'revoked' } }, { $set: campos })
    try {
      const conector = await criarConector({
        con,
        listarAtivos: criarListarAtivos(AtivoEquipamento),
        avisar: (codigo, { quantidade }) => { avisos[codigo] = quantidade },
        agora,
        ...(criarCliente ? { criarCliente } : {}),
        ...extras,
      })
      const servico = createEi360TelemetryIngestionService({
        Connection: EI360Connection, Asset: AtivoEquipamento, Telemetry: EI360Telemetry, clock: agora,
        connectorRegistry: createConnectorRegistry([conector]),
      })
      const r = await servico.ingestConnection({
        empresa_id, connection_id: _id,
        since: new Date(inicio.getTime() - (con.reler_tudo ? DIAS_COMPLETO : diasDaColeta(con)) * DIA),
        until: inicio,   // com fim definido o conector traz só energia: potência diária só ocuparia espaço
      })
      const resultado = {
        recebidas: r.received, novas: r.inserted, atualizadas: r.updated,
        fora_da_conta: avisos.ATIVO_FORA_DA_CONTA || 0, series_repetidas: avisos.SERIE_REPETIDA || 0,
        tipos_sem_suporte: avisos.TIPO_SEM_SUPORTE || 0, dias_pendentes: avisos.DIAS_PENDENTES || 0,
      }
      await gravar({ last_sync_error: null, last_sync_result: resultado, reler_tudo: false })
      return { ok: true, resultado }
    } catch (e) {
      const mensagem = e instanceof EI360IngestionError ? e.message : 'Falha interna ao gravar as leituras.'
      if (!(e instanceof EI360IngestionError)) console.error(`[EI360] coleta ${nome}:`, e?.name, e?.code ?? '')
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
  async function iniciarColeta(empresa_id, opcoes) {
    const con = await buscarConexao(empresa_id)
    if (!con || con.status !== 'active') throw new ErroConexaoEi360(404, 'SEM_CONEXAO', `Não há conexão ativa com a ${nome}.`)
    if (coletando.has(String(con._id))) throw new ErroConexaoEi360(409, 'COLETA_EM_ANDAMENTO', 'Já há uma coleta em andamento.')
    return { fim: coletarComTrava(con, opcoes) }
  }

  /** Todas as empresas, uma de cada vez. */
  async function coletarTodas(opcoes) {
    if (mongoose.connection.readyState !== 1) return { conexoes: 0, falhas: 0 }
    const conexoes = await EI360Connection.find({ provider, status: 'active' })
    let falhas = 0
    for (const con of conexoes) {
      const r = await coletarComTrava(con, opcoes).catch(() => ({ ok: false }))
      if (r && !r.ok) falhas++
    }
    return { conexoes: conexoes.length, falhas }
  }

  /** Equipamentos da conta, ou null se a empresa não tem conexão ativa. */
  async function equipamentosDaConta(empresa_id, opcoes = {}) {
    const con = await EI360Connection.findOne({ empresa_id, provider, status: 'active' }).sort({ createdAt: -1 }).select('+secret_ciphertext').lean()
    if (!con?.secret_ciphertext) return null
    return listar(decryptEi360Secrets(con.secret_ciphertext, con._id), opcoes)
  }

  const pedirReleitura = (empresa_id) =>
    EI360Connection.updateOne({ empresa_id, provider, status: 'active' }, { $set: { reler_tudo: true } })

  return Object.freeze({ provider, nome, estado, salvar, remover, iniciarColeta, coletarTodas, equipamentosDaConta, pedirReleitura })
}
