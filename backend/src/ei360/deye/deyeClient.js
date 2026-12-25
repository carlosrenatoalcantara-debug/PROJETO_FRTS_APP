/**
 * Cliente HTTP da DeyeCloud OpenAPI (somente leitura).
 * Fonte: https://developer.deyecloud.com/start e {base}/v2/api-docs (lidos em 25/12/2026).
 *
 * Só chama consultas: nenhum endpoint /order/* (comando no inversor) existe aqui.
 * O appId vai na URL do token por exigência da Deye; por isso nenhuma mensagem de
 * erro inclui URL, corpo ou credencial.
 */
const BASES = Object.freeze({
  us: 'https://us1-developer.deyecloud.com',       // Américas
  eu: 'https://eu1-developer.deyecloud.com',
  india: 'https://india-developer.deyecloud.com',
})
export const DEYE_REGIOES = Object.freeze(Object.keys(BASES))

const TAMANHO_PAGINA = 200
const MAX_PAGINAS = 100

export class DeyeApiError extends Error {
  /** `detalhe` é texto do fornecedor: não vai para a mensagem nem deve ir para log. */
  constructor(codigo, mensagem, detalhe = '') {
    super(mensagem)
    this.detalhe = detalhe
    this.name = 'DeyeApiError'
    this.codigo = codigo
    this.seguro = true   // a mensagem nunca leva credencial, URL nem texto do fornecedor
  }
}

const texto = (v) => (v == null ? '' : String(v).trim())

/** Valida as credenciais e monta o corpo do token. A senha só entra já em SHA-256. */
export function montarLogin(c = {}) {
  if (!Object.hasOwn(BASES, texto(c.regiao))) {
    throw new DeyeApiError('DEYE_REGIAO', `Região Deye inválida: use ${DEYE_REGIOES.join(', ')}.`)
  }
  if (!texto(c.app_id) || !texto(c.app_secret)) throw new DeyeApiError('DEYE_CREDENCIAL', 'AppId e AppSecret são obrigatórios.')
  if (!/^[a-f0-9]{64}$/.test(texto(c.password_sha256))) {
    throw new DeyeApiError('DEYE_CREDENCIAL', 'A senha deve vir como SHA-256 em hexadecimal minúsculo.')
  }
  const corpo = { appSecret: texto(c.app_secret), password: texto(c.password_sha256) }
  if (texto(c.email)) corpo.email = texto(c.email)
  else if (texto(c.username)) corpo.username = texto(c.username)
  else if (texto(c.mobile) && texto(c.country_code)) Object.assign(corpo, { mobile: texto(c.mobile), countryCode: texto(c.country_code) })
  else throw new DeyeApiError('DEYE_CREDENCIAL', 'Informe e-mail, usuário ou celular com código do país.')
  if (texto(c.company_id)) {
    const id = Number(c.company_id)
    if (!Number.isSafeInteger(id) || id < 0) throw new DeyeApiError('DEYE_CREDENCIAL', 'companyId inválido.')
    corpo.companyId = id
  }
  return { base: BASES[texto(c.regiao)], appId: texto(c.app_id), corpo }
}

export function createDeyeClient(credenciais, {
  fetchImpl = globalThis.fetch,
  esperar = (ms) => new Promise((r) => setTimeout(r, ms)),
  timeoutMs = 20000,
  tentativas = 3,
} = {}) {
  const { base, appId, corpo: login } = montarLogin(credenciais)
  let token = null

  async function post(caminho, corpo, { query = '', autenticar = true } = {}) {
    for (let n = 1; ; n++) {
      let resp = null
      try {
        resp = await fetchImpl(`${base}/v1.0${caminho}${query}`, {
          method: 'POST',
          redirect: 'error',   // credencial nunca segue para outro host
          signal: AbortSignal.timeout(timeoutMs),
          headers: { 'Content-Type': 'application/json', ...(autenticar ? { Authorization: `Bearer ${token}` } : {}) },
          body: JSON.stringify(corpo),
        })
      } catch { /* rede ou tempo esgotado: tratado abaixo */ }

      if (resp?.ok) {
        let json
        try { json = await resp.json() } catch { throw new DeyeApiError('DEYE_RESPOSTA', `Deye devolveu resposta ilegível em ${caminho}.`) }
        if (json?.success !== true) {
          const codigo = /^\d{1,12}$/.test(texto(json?.code)) ? texto(json.code) : 'sem código'
          throw new DeyeApiError('DEYE_RECUSOU', `Deye recusou ${caminho} (código ${codigo}).`, texto(json?.msg).slice(0, 160))
        }
        return json
      }
      const repetir = !resp || resp.status === 429 || resp.status >= 500
      if (!repetir || n >= tentativas) {
        throw new DeyeApiError('DEYE_HTTP', resp ? `Deye respondeu HTTP ${resp.status} em ${caminho}.` : `Sem resposta da Deye em ${caminho}.`)
      }
      await esperar(1000 * 2 ** (n - 1))
    }
  }

  async function entrar() {
    const r = await post('/account/token', login, { query: `?appId=${encodeURIComponent(appId)}`, autenticar: false })
    token = texto(r.accessToken).replace(/^bearer\s+/i, '')
    if (!token) throw new DeyeApiError('DEYE_RESPOSTA', 'Deye não devolveu o token de acesso.')
  }

  async function chamar(caminho, corpo = {}) {
    if (!token) await entrar()
    return post(caminho, corpo)
  }

  async function paginar(caminho, campo, extra = {}) {
    const itens = []
    for (let page = 1; page <= MAX_PAGINAS; page++) {
      const r = await chamar(caminho, { ...extra, page, size: TAMANHO_PAGINA })
      const lote = Array.isArray(r[campo]) ? r[campo] : []
      itens.push(...lote)
      if (lote.length < TAMANHO_PAGINA) return itens
    }
    throw new DeyeApiError('DEYE_RESPOSTA', `Paginação sem fim em ${caminho}.`)
  }

  return Object.freeze({
    empresas: async () => (await chamar('/account/info')).orgInfoList || [],
    usinas: () => paginar('/station/list', 'stationList'),
    equipamentos: () => paginar('/device/list', 'deviceList'),
    /** Até 10 usinas por chamada, com paginação: alternativa a /device/list. */
    equipamentosDasUsinas: (stationIds) => paginar('/station/device', 'deviceListItems', { stationIds }),
    pontos: (deviceSn, deviceType) => chamar('/device/measurePoints', { deviceSn, deviceType }),
    /** Até 10 equipamentos do mesmo tipo por chamada. */
    atuais: async (series, deviceType) => (await chamar('/device/latest', { deviceList: [series].flat(), deviceType })).deviceDataList || [],
    /** Estatística diária; startAt/endAt em yyyy-MM-dd, até 31 dias por chamada. */
    historicoDiario: async (deviceSn, deviceType, startAt, endAt) =>
      (await chamar('/device/history', { deviceSn, deviceType, granularity: 2, startAt, endAt })).dataList || [],
  })
}
