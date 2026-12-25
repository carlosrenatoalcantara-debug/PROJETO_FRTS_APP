/**
 * Cliente HTTP da OpenAPI V1 da Growatt, somente leitura.
 * Fonte: https://www.showdoc.com.cn/262556420217021/0 (lida em 25/12/2026).
 *
 * Só usa GET de consulta: nenhum endpoint de cadastro, exclusão ou ajuste existe aqui.
 * A Growatt limita várias consultas a uma a cada 5 minutos (erro 10012).
 */
const BASE = 'https://openapi.growatt.com/v1'   // servidor internacional, inclui o Brasil
const TAMANHO_PAGINA = 100
const MAX_PAGINAS = 50

export class GrowattApiError extends Error {
  /** `detalhe` é texto do fornecedor: não vai para a mensagem nem deve ir para log. */
  constructor(codigo, mensagem, detalhe = '') {
    super(mensagem)
    this.name = 'GrowattApiError'
    this.codigo = codigo
    this.detalhe = detalhe
    this.seguro = true   // a mensagem nunca leva o token nem texto do fornecedor
  }
}

export function normalizarToken(v) {
  const token = String(v ?? '').trim()
  if (!/^[A-Za-z0-9]{16,128}$/.test(token)) throw new GrowattApiError('GROWATT_CREDENCIAL', 'Token da Growatt ausente ou em formato inválido.')
  return token
}

export function createGrowattClient({ token } = {}, {
  fetchImpl = globalThis.fetch,
  esperar = (ms) => new Promise((r) => setTimeout(r, ms)),
  timeoutMs = 20000,
  tentativas = 3,
} = {}) {
  const chave = normalizarToken(token)

  async function consultar(caminho, parametros = {}) {
    const query = new URLSearchParams(parametros).toString()
    for (let n = 1; ; n++) {
      let resp = null
      try {
        resp = await fetchImpl(`${BASE}${caminho}${query ? `?${query}` : ''}`, {
          method: 'GET',
          redirect: 'error',   // o token nunca segue para outro host
          signal: AbortSignal.timeout(timeoutMs),
          headers: { token: chave },
        })
      } catch { /* rede ou tempo esgotado: tratado abaixo */ }

      if (resp?.ok) {
        let json
        try { json = await resp.json() } catch { throw new GrowattApiError('GROWATT_RESPOSTA', `Growatt devolveu resposta ilegível em ${caminho}.`) }
        const codigo = /^-?\d{1,12}$/.test(String(json?.error_code)) ? String(json.error_code) : 'sem código'
        if (codigo === '0') return json
        const detalhe = String(json?.error_msg ?? '').slice(0, 160)
        if (codigo === '10011') throw new GrowattApiError('GROWATT_TOKEN', 'Growatt recusou o token ou a permissão.', detalhe)
        if (codigo === '10012') throw new GrowattApiError('GROWATT_LIMITE', 'Limite de consultas da Growatt atingido. Espere 5 minutos.', detalhe)
        throw new GrowattApiError('GROWATT_RECUSOU', `Growatt recusou ${caminho} (código ${codigo}).`, detalhe)
      }
      if (resp && (resp.status === 401 || resp.status === 403)) throw new GrowattApiError('GROWATT_TOKEN', 'Growatt recusou o token ou a permissão.')
      const repetir = !resp || resp.status >= 500
      if (!repetir || n >= tentativas) {
        throw new GrowattApiError('GROWATT_HTTP', resp ? `Growatt respondeu HTTP ${resp.status} em ${caminho}.` : `Sem resposta da Growatt em ${caminho}.`)
      }
      await esperar(1000 * 2 ** (n - 1))
    }
  }

  async function paginar(caminho, campo, parametros = {}) {
    const itens = []
    for (let page = 1; page <= MAX_PAGINAS; page++) {
      const { data } = await consultar(caminho, { ...parametros, page, perpage: TAMANHO_PAGINA })
      const lote = Array.isArray(data?.[campo]) ? data[campo] : []
      itens.push(...lote)
      if (lote.length < TAMANHO_PAGINA) return itens
    }
    throw new GrowattApiError('GROWATT_RESPOSTA', `Paginação sem fim em ${caminho}.`)
  }

  return Object.freeze({
    usinas: () => paginar('/plant/list', 'plants'),
    equipamentos: (plant_id) => paginar('/device/list', 'devices', { plant_id }),
    /** kWh do equipamento no dia (yyyy-MM-dd). */
    energiaDoDia: async (device_sn, date) => (await consultar('/device/inverter/day_energy', { device_sn, date })).data,
    /** kWh por dia da usina inteira; até 7 dias por consulta e 10 consultas por dia. */
    energiaDaUsina: async (plant_id, start_date, end_date) =>
      (await consultar('/plant/energy', { plant_id, start_date, end_date, time_unit: 'day', page: 1, perpage: 100 })).data?.energys || [],
  })
}
