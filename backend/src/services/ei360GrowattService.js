/** Conexão com a Growatt (token da OpenAPI, tirado no portal OSS). */
import { EI360Telemetry } from '../models/EI360Telemetry.js'
import { createGrowattClient, GrowattApiError } from '../ei360/growatt/growattClient.js'
import { createGrowattConnector, TIPOS_GERADORES } from '../ei360/growatt/growattConnector.js'
import { criarServicoConexao, ErroConexaoEi360, texto } from './ei360ConexaoService.js'

export const DIAS_COLETA = 30   // o conector pula os dias já gravados com mais de uma semana

async function conferir(corpo, { criarCliente = createGrowattClient }) {
  const segredos = { token: texto(corpo.token) }
  let equipamentos
  try {
    equipamentos = (await criarCliente(segredos).equipamentos()).length
  } catch (e) {
    if (!(e instanceof GrowattApiError)) throw e
    if (e.codigo === 'GROWATT_CREDENCIAL') throw new ErroConexaoEi360(400, 'DADOS_INVALIDOS', e.message)
    if (e.codigo === 'GROWATT_LIMITE') throw new ErroConexaoEi360(429, 'GROWATT_LIMITE', e.message)
    if (['GROWATT_TOKEN', 'GROWATT_PERMISSAO'].includes(e.codigo)) {
      throw new ErroConexaoEi360(422, 'GROWATT_RECUSOU', 'A Growatt recusou o token. Confira se copiou inteiro.')
    }
    throw new ErroConexaoEi360(502, 'GROWATT_INDISPONIVEL', e.message)
  }
  if (!equipamentos) {
    throw new ErroConexaoEi360(422, 'SEM_EQUIPAMENTOS', 'O token é válido, mas não dá acesso a nenhum equipamento. No portal da Growatt, confira o vínculo dos equipamentos com a API.')
  }
  return { segredos, conta: 'Conta Growatt', resumo: { equipamentos } }
}

/** A Growatt não informa a usina nem o cliente nesta API: só a série e o tipo. */
async function listar(segredos, { criarCliente = createGrowattClient }) {
  return (await criarCliente(segredos).equipamentos())
    .filter((d) => TIPOS_GERADORES.has(d.deviceType))
    .map((d) => ({ serie: d.deviceSn, tipo: 'inversor', usina: '', usina_id: '' }))
}

export const servicoGrowatt = criarServicoConexao({
  provider: 'GROWATT_DIRECT',
  nome: 'Growatt',
  conferir,
  listar,
  criarConector: async ({ con, ...deps }) => createGrowattConnector({
    ...deps,
    jaGravados: new Set(await EI360Telemetry.distinct('source_record_id', {
      empresa_id: con.empresa_id, connection_id: con._id, metric: 'generation_energy',
      measured_at: { $gte: new Date(deps.agora().getTime() - (DIAS_COLETA + 2) * 86400000) },
    })),
  }),
  diasDaColeta: () => DIAS_COLETA,
})
