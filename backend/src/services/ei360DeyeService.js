/**
 * Conexão com a DeyeCloud. A senha digitada vira SHA-256 aqui (é o formato que a Deye
 * exige) e nunca é guardada nem devolvida.
 */
import { createHash } from 'node:crypto'
import { createDeyeClient, DeyeApiError } from '../ei360/deye/deyeClient.js'
import { createDeyeConnector } from '../ei360/deye/deyeConnector.js'
import { criarServicoConexao, ErroConexaoEi360, texto } from './ei360ConexaoService.js'

export const DIAS_PRIMEIRA_COLETA = 30
export const DIAS_RELEITURA = 15   // alcança o equipamento que ficou sem internet

async function conferir(corpo, { criarCliente = createDeyeClient }) {
  const senha = typeof corpo.senha === 'string' ? corpo.senha.trim() : ''
  if (!senha) throw new ErroConexaoEi360(400, 'DADOS_INVALIDOS', 'Informe a senha da conta DeyeCloud.')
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
      throw new ErroConexaoEi360(409, 'ESCOLHER_EMPRESA', 'A conta tem mais de uma empresa. Escolha qual usar.', {
        empresas: empresas.map((e) => ({ id: e.companyId, nome: e.companyName })),
      })
    }
    if (escolhida) { segredos.company_id = escolhida.companyId; conta = String(escolhida.companyName ?? '').slice(0, 200) }
    usinas = (await criarCliente(segredos).usinas()).length
  } catch (e) {
    if (e instanceof ErroConexaoEi360) throw e
    if (!(e instanceof DeyeApiError)) throw e
    if (e.codigo === 'DEYE_CREDENCIAL' || e.codigo === 'DEYE_REGIAO') throw new ErroConexaoEi360(400, 'DADOS_INVALIDOS', e.message)
    if (e.codigo === 'DEYE_RECUSOU') throw new ErroConexaoEi360(422, 'DEYE_RECUSOU', 'A Deye recusou o acesso. Confira e-mail, senha, AppId, AppSecret e região.')
    throw new ErroConexaoEi360(502, 'DEYE_INDISPONIVEL', e.message)
  }
  return { segredos, conta, resumo: { usinas } }
}

export const servicoDeye = criarServicoConexao({
  provider: 'DEYE_DIRECT',
  nome: 'Deye',
  conferir,
  criarConector: ({ con: _con, ...deps }) => createDeyeConnector(deps),
  diasDaColeta: (con) => (con.last_sync_at ? DIAS_RELEITURA : DIAS_PRIMEIRA_COLETA),
})
