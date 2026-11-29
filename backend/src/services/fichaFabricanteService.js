/**
 * fichaFabricanteService.js — busca na ficha do fabricante (AE, modo web).
 *
 * Lê o datasheet (PDF enviado, link informado ou o que o cadastro já guarda),
 * extrai pelo MESMO pipeline do cadastro de inversor e devolve a variante que
 * corresponde ao modelo. NÃO grava nada: a tela compara campo a campo e o
 * operador aprova o que entra.
 */
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import {
  ORIGEM_DOCUMENTO, escolherVariante, urlPermitida, ehPdf, fontesDaFicha,
} from '../dominio/equipamento/fichaFabricante.js'

const LIMITE_BYTES = 25 * 1024 * 1024
const MAX_REDIRECIONAMENTOS = 3

export class ErroFicha extends Error {
  constructor(codigo, mensagem, extra = {}) {
    super(mensagem)
    this.codigo = codigo
    Object.assign(this, extra)
  }
}

/** O host resolve para endereço público? (evita DNS apontando para rede interna) */
async function hostPublico(hostname) {
  const h = hostname.replace(/^\[|\]$/g, '')
  const enderecos = isIP(h) ? [{ address: h }] : await lookup(h, { all: true }).catch(() => [])
  if (!enderecos.length) return false
  return enderecos.every(({ address }) => urlPermitida(`http://${address.includes(':') ? `[${address}]` : address}/`).ok)
}

/** Baixa um PDF com timeout, limite de tamanho e redirecionamento revalidado. */
export async function baixarPdf(url, { timeoutMs = 20000, fetchFn = fetch } = {}) {
  let atual = url
  for (let i = 0; i <= MAX_REDIRECIONAMENTOS; i++) {
    const v = urlPermitida(atual)
    if (!v.ok) throw new ErroFicha('URL_RECUSADA', v.motivo)
    if (!(await hostPublico(new URL(v.url).hostname))) throw new ErroFicha('URL_RECUSADA', 'Link para rede interna não é aceito.')
    const ctrl = new AbortController()
    const t = setTimeout(() => ctrl.abort(), timeoutMs)
    let res
    try {
      res = await fetchFn(v.url, { signal: ctrl.signal, redirect: 'manual' })
    } catch {
      clearTimeout(t)
      throw new ErroFicha('DOWNLOAD_FALHOU', 'Não foi possível baixar o link (fora do ar ou demorou demais).')
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      clearTimeout(t)
      atual = new URL(res.headers.get('location'), v.url).toString()
      continue
    }
    try {
      if (!res.ok) throw new ErroFicha('DOWNLOAD_FALHOU', `O link respondeu ${res.status}.`)
      const tamanho = Number(res.headers.get('content-length') || 0)
      if (tamanho > LIMITE_BYTES) throw new ErroFicha('PDF_GRANDE', 'O PDF do link passa de 25 MB.')
      const buf = Buffer.from(await res.arrayBuffer())
      if (buf.length > LIMITE_BYTES) throw new ErroFicha('PDF_GRANDE', 'O PDF do link passa de 25 MB.')
      if (!ehPdf(buf)) throw new ErroFicha('NAO_E_PDF', 'O link não entrega um PDF. Use o link direto do arquivo da ficha técnica.')
      return buf
    } finally {
      clearTimeout(t)
    }
  }
  throw new ErroFicha('DOWNLOAD_FALHOU', 'Redirecionamentos demais no link.')
}

/**
 * @param {object} p
 * @param {object} p.equipamento        documento do catálogo (lean)
 * @param {Buffer} [p.pdf]              PDF enviado pelo operador
 * @param {string} [p.url]              link informado pelo operador
 * @param {string} [p.variante]         modelo escolhido quando o PDF tem vários
 * @param {Function} p.extrair          (buffer) => Promise<{itens:[{modelo, especificacoes}]}>
 * @param {Function} [p.baixar]         (url) => Promise<Buffer>
 */
export async function buscarFicha({ equipamento, pdf = null, url = null, variante = null, extrair, baixar = baixarPdf }) {
  let documento = null
  if (pdf) {
    if (!ehPdf(pdf)) throw new ErroFicha('NAO_E_PDF', 'O arquivo enviado não é um PDF.')
    documento = { bytes: pdf, origem: ORIGEM_DOCUMENTO.ENVIADO, url: null }
  } else {
    if (url) {
      const v = urlPermitida(url)
      if (!v.ok) throw new ErroFicha('URL_RECUSADA', v.motivo)
    }
    const falhas = []
    for (const f of fontesDaFicha(equipamento, { urlInformada: url })) {
      try {
        const bytes = f.base64 ? Buffer.from(String(f.base64).replace(/^data:[^,]*,/, ''), 'base64') : await baixar(f.url)
        if (bytes && ehPdf(bytes)) { documento = { bytes, origem: f.origem, url: f.url ?? null }; break }
      } catch (e) {
        if (f.origem === ORIGEM_DOCUMENTO.URL_INFORMADA) throw e
        falhas.push(e.message)
      }
    }
    if (!documento) {
      throw new ErroFicha('SEM_FICHA',
        'Este equipamento não tem a ficha técnica guardada nem um link válido. '
        + 'Anexe o PDF da ficha do fabricante ou cole o link direto do arquivo.', { falhas })
    }
  }

  const extraido = await extrair(documento.bytes)
  const variantes = (extraido?.itens ?? []).filter((v) => v && v.modelo)
  if (!variantes.length) throw new ErroFicha('EXTRACAO_VAZIA', 'Não foi possível ler modelos nesta ficha.')
  const escolhida = escolherVariante(variantes, equipamento?.modelo, variante)
  return {
    origem: documento.origem,
    url: documento.url,
    variantes: variantes.map((v) => v.modelo),
    modelo_ficha: escolhida?.modelo ?? null,
    fabricante_ficha: escolhida?.fabricante ?? null,
    especificacoes: escolhida?.especificacoes ?? null,
    motivo: escolhida ? null
      : `A ficha traz ${variantes.length} modelo(s) e nenhum corresponde sem dúvida a ${equipamento?.modelo}. Escolha qual é.`,
  }
}
