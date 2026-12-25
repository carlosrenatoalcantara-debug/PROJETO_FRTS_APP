/**
 * Cliente HTTP da "New API" (V4) da Growatt, somente leitura.
 * Fonte: https://www.showdoc.com.cn/2540838290984246/0 (lida em 25/12/2026).
 *
 * A V1 (/v1/plant/list) devolveu zero usinas para o token de instalador; a V4 é a que
 * documenta token de instalador e consulta em lote. Nenhum endpoint de ajuste existe aqui.
 * Limites: lista a cada 5 s; dados a cada 5 min por consulta (código 102).
 */
const BASE = 'https://openapi.growatt.com/v4/new-api'   // servidor internacional, inclui o Brasil
const MAX_PAGINAS = 50
const INTERVALO_LISTA_MS = 5500
export const MAX_SERIES_ULTIMOS = 100
export const MAX_SERIES_DIA = 50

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

const CODIGOS = Object.freeze({
  2: ['GROWATT_TOKEN', 'Growatt recusou o token.'],
  12: ['GROWATT_PERMISSAO', 'O token não tem permissão para esse equipamento.'],
  100: ['GROWATT_LIMITE', 'Limite de consultas da Growatt atingido. Espere 5 minutos.'],
  101: ['GROWATT_PERMISSAO', 'Growatt negou a permissão de acesso.'],
  102: ['GROWATT_LIMITE', 'Limite de consultas da Growatt atingido. Espere 5 minutos.'],
})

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

  async function consultar(caminho, parametros) {
    for (let n = 1; ; n++) {
      let resp = null
      try {
        resp = await fetchImpl(BASE + caminho, {
          method: 'POST',   // a V4 usa POST também para consultar
          redirect: 'error',   // o token nunca segue para outro host
          signal: AbortSignal.timeout(timeoutMs),
          headers: { token: chave, 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams(parametros).toString(),
        })
      } catch { /* rede ou tempo esgotado: tratado abaixo */ }

      if (resp?.ok) {
        let json
        try { json = await resp.json() } catch { throw new GrowattApiError('GROWATT_RESPOSTA', `Growatt devolveu resposta ilegível em ${caminho}.`) }
        const bruto = String(json?.code ?? json?.error_code)   // a documentação usa os dois nomes
        const codigo = /^-?\d{1,12}$/.test(bruto) ? bruto : 'sem código'
        if (codigo === '0') return json.data
        const detalhe = String(json?.message ?? json?.error_msg ?? '').slice(0, 160)
        const [tipo, texto] = CODIGOS[codigo] || ['GROWATT_RECUSOU', `Growatt recusou ${caminho} (código ${codigo}).`]
        throw new GrowattApiError(tipo, texto, detalhe)
      }
      if (resp && (resp.status === 401 || resp.status === 403)) throw new GrowattApiError('GROWATT_TOKEN', 'Growatt recusou o token.')
      const repetir = !resp || resp.status >= 500
      if (!repetir || n >= tentativas) {
        throw new GrowattApiError('GROWATT_HTTP', resp ? `Growatt respondeu HTTP ${resp.status} em ${caminho}.` : `Sem resposta da Growatt em ${caminho}.`)
      }
      await esperar(1000 * 2 ** (n - 1))
    }
  }

  const series = (l, max) => {
    const s = [l].flat()
    if (!s.length || s.length > max) throw new GrowattApiError('GROWATT_PARAMETRO', `Informe de 1 a ${max} números de série.`)
    return s.join(',')
  }

  return Object.freeze({
    /** Equipamentos que o token pode ler: [{ deviceType, deviceSn, datalogSn, createDate }]. */
    async equipamentos() {
      const itens = []
      for (let page = 1; page <= MAX_PAGINAS; page++) {
        if (page > 1) await esperar(INTERVALO_LISTA_MS)
        const d = await consultar('/queryDeviceList', { page })
        const lote = Array.isArray(d?.data) ? d.data : []
        itens.push(...lote)
        if (!lote.length || d.lastPager === true || page >= Number(d.pages || 1)) return itens
      }
      throw new GrowattApiError('GROWATT_RESPOSTA', 'Paginação sem fim em /queryDeviceList.')
    },
    /** Última leitura de equipamentos do mesmo tipo. */
    ultimos: (sns, deviceType) => consultar('/queryLastData', { deviceSn: series(sns, MAX_SERIES_ULTIMOS), deviceType }),
    /** Todas as leituras de um dia (yyyy-MM-dd) para equipamentos do mesmo tipo. */
    dia: (sns, deviceType, date) => consultar('/queryDevicesHistoricalData', { deviceSn: series(sns, MAX_SERIES_DIA), deviceType, date }),
  })
}

/** Energia do dia em kWh: `powerToday` nos do tipo inv, `eacToday` nos demais. */
export const energiaHoje = (leitura) => leitura?.eacToday ?? leitura?.powerToday ?? null
