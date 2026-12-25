/**
 * Cliente HTTP da OpenAPI da Kehua (ENERGY CLOUD), somente leitura.
 * Fonte: https://energy.kehua.com/api-docs?lang=en (versão 1.0, lida em 25/12/2026).
 *
 * O endpoint de comando (/device/setMutilControl) não existe aqui de propósito.
 * Limite recomendado pela Kehua: 100 chamadas a cada 30 minutos.
 */
const BASE = 'https://energy.kehua.com/necp/v3/north'
const TAMANHO_PAGINA = 100
const MAX_PAGINAS = 50
export const MAX_SERIES = 100

export class KehuaApiError extends Error {
  /** `detalhe` é texto do fornecedor: não vai para a mensagem nem deve ir para log. */
  constructor(codigo, mensagem, detalhe = '') {
    super(mensagem)
    this.name = 'KehuaApiError'
    this.codigo = codigo
    this.detalhe = detalhe
    this.seguro = true   // a mensagem nunca leva a chave nem texto do fornecedor
  }
}

const CODIGOS = Object.freeze({
  901: ['KEHUA_CHAVE', 'Kehua não reconheceu a APIKey.'],   // resposta real a uma chave inválida, fora da documentação
  101000: ['KEHUA_PARAMETRO', 'Kehua não aceitou os parâmetros da consulta.'],
  111000: ['KEHUA_CHAVE', 'Kehua recusou a APIKey.'],
  111007: ['KEHUA_INDISPONIVEL', 'Kehua em manutenção.'],
  120001: ['KEHUA_INDISPONIVEL', 'Serviço da Kehua indisponível.'],
  250025: ['KEHUA_LIMITE', 'Limite de consultas da Kehua atingido. Espere 30 minutos.'],
})

/** Aceita a chave pura ou com o prefixo "apiKey". Recusa a versão mascarada do portal. */
export function normalizarChave(v) {
  const chave = String(v ?? '').trim().replace(/^apikey\s+/i, '')
  if (!/^[\x21-\x7e]{8,512}$/.test(chave) || chave.includes('*')) {
    throw new KehuaApiError('KEHUA_CREDENCIAL', 'APIKey da Kehua ausente ou em formato inválido.')
  }
  return chave
}

export function createKehuaClient({ api_key } = {}, {
  fetchImpl = globalThis.fetch,
  esperar = (ms) => new Promise((r) => setTimeout(r, ms)),
  timeoutMs = 20000,
  tentativas = 3,
} = {}) {
  const chave = normalizarChave(api_key)

  async function chamar(caminho, parametros = {}) {
    for (let n = 1; ; n++) {
      let resp = null
      try {
        resp = await fetchImpl(BASE + caminho, {
          method: 'POST',
          redirect: 'error',   // a chave nunca segue para outro host
          signal: AbortSignal.timeout(timeoutMs),
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Authorization: `apiKey ${chave}`,
            clientType: 'open-api',   // a documentação não diz se é cabeçalho ou campo: vai nos dois
            locale: 'en',
          },
          body: new URLSearchParams({ clientType: 'open-api', ...parametros }).toString(),
        })
      } catch { /* rede ou tempo esgotado: tratado abaixo */ }

      if (resp?.ok) {
        let json
        try { json = await resp.json() } catch { throw new KehuaApiError('KEHUA_RESPOSTA', `Kehua devolveu resposta ilegível em ${caminho}.`) }
        if (String(json?.code) === '0') return json.data
        const codigo = /^\d{1,12}$/.test(String(json?.code)) ? String(json.code) : 'sem código'
        const [tipo, texto] = CODIGOS[codigo] || ['KEHUA_RECUSOU', `Kehua recusou ${caminho} (código ${codigo}).`]
        throw new KehuaApiError(tipo, texto, String(json?.message ?? '').slice(0, 160))
      }
      if (resp && (resp.status === 401 || resp.status === 403)) throw new KehuaApiError('KEHUA_CHAVE', 'Kehua recusou a APIKey.')
      const repetir = !resp || resp.status >= 500
      if (!repetir || n >= tentativas) {
        throw new KehuaApiError('KEHUA_HTTP', resp ? `Kehua respondeu HTTP ${resp.status} em ${caminho}.` : `Sem resposta da Kehua em ${caminho}.`)
      }
      await esperar(1000 * 2 ** (n - 1))
    }
  }

  async function paginar(caminho, parametros = {}, tamanho = TAMANHO_PAGINA) {
    const itens = []
    for (let pageNumber = 1; pageNumber <= MAX_PAGINAS; pageNumber++) {
      const d = await chamar(caminho, { ...parametros, pageSize: tamanho, pageNumber })
      if (Array.isArray(d)) return d   // há consulta que devolve a lista inteira, sem página
      const lote = Array.isArray(d?.result) ? d.result : []
      itens.push(...lote)
      if (!lote.length || lote.length < (Number(d.pageSize) || tamanho)) return itens
    }
    throw new KehuaApiError('KEHUA_RESPOSTA', `Paginação sem fim em ${caminho}.`)
  }

  return Object.freeze({
    usinas: () => paginar('/station/getStationsByPage'),
    usinaAgora: (stationName) => chamar('/station/getStationRealTimeInfo', { stationName }),
    /** Sem o nome da usina, traz os equipamentos da conta. */
    equipamentos: (stationName) => paginar('/device/getDevicesByPage', stationName ? { stationName } : {}),
    atuais: async (series) => (await chamar('/device/getDeviceRealTimeData', { sn: [series].flat().slice(0, MAX_SERIES).join(',') })) || [],
    /** Uma página do histórico; horários em "yyyy-MM-dd HH:mm:ss". */
    historico: (sn, startTime, endTime, { pageSize = 10, pageNumber = 1 } = {}) =>
      chamar('/device/queryDeviceHistoryData', { sn, startTime, endTime, pageSize, pageNumber }),
  })
}

/** O histórico vem em listas dentro de listas; devolve as leituras em ordem de horário. */
export function leiturasDoHistorico(data) {
  return [data?.result ?? data].flat(3)
    .flatMap((x) => (Array.isArray(x?.historyDataList) ? x.historyDataList : []))
    .filter((x) => Number.isFinite(Number(x?.collectTime)))
    .sort((a, b) => a.collectTime - b.collectTime)
}
