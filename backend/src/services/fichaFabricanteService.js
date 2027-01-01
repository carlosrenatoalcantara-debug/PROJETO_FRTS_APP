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
  ORIGEM_DOCUMENTO, escolherVariante, variantesParecidas, urlPermitida, ehPdf, fontesDaFicha,
} from '../dominio/equipamento/fichaFabricante.js'
import { localizarFichaNaWeb, pdfsDaPagina } from './buscaWebFicha.js'
import { createHash } from 'node:crypto'
import { ESTADOS_TEMPORARIOS, mensagemDoEstado } from '../dominio/leitura/estadoLeitura.js'
import { montarFichaTexto, dataDoDocumento, FORMATO_FICHA } from '../dominio/equipamento/fichaTexto.js'
import { versaoLVDiferente } from '../dominio/equipamento/identidade.js'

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

/**
 * Baixa um documento com timeout, limite de tamanho e redirecionamento
 * revalidado. PDF → `{ pdf }`; página HTML (só com `aceitarHtml`) → `{ html }`.
 */
export async function baixarDocumento(url, { timeoutMs = 20000, fetchFn = fetch, aceitarHtml = false } = {}) {
  let atual = url
  for (let i = 0; i <= MAX_REDIRECIONAMENTOS; i++) {
    const v = urlPermitida(atual)
    if (!v.ok) throw new ErroFicha('URL_RECUSADA', v.motivo)
    if (!(await hostPublico(new URL(v.url).hostname))) throw new ErroFicha('URL_RECUSADA', 'Link para rede interna não é aceito.')
    const ctrl = new AbortController()
    const t = setTimeout(() => ctrl.abort(), timeoutMs)
    let res
    try {
      res = await fetchFn(v.url, { signal: ctrl.signal, redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (compatible; FichaTecnica/1.0)' } })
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
      if (ehPdf(buf)) return { pdf: buf, url: v.url, lastModified: res.headers.get('last-modified') ?? null }
      if (aceitarHtml && /html/i.test(String(res.headers.get('content-type') ?? ''))) {
        return { html: buf.toString('utf8'), url: v.url }
      }
      throw new ErroFicha('NAO_E_PDF', 'O link não entrega um PDF. Use o link direto do arquivo da ficha técnica.')
    } finally {
      clearTimeout(t)
    }
  }
  throw new ErroFicha('DOWNLOAD_FALHOU', 'Redirecionamentos demais no link.')
}

/** Baixa um PDF (link direto). */
export async function baixarPdf(url, opcoes = {}) {
  return (await baixarDocumento(url, { ...opcoes, aceitarHtml: false })).pdf
}

const MAX_PDFS_WEB = 4          // PDFs baixados por busca (para comparar versões)
const MAX_EXTRACOES_WEB = 3     // leituras por IA por busca (~1 min cada)
const MAX_EXTRA_WEB = 2         // PDFs/leituras a mais quando os do 1º buscador não eram do modelo

const _chave = (v) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
/** Modelo sem a potência (3+ dígitos seguidos): "CS7N-665MB-AG" e "CS7N-MB-AG" → "CS7NMBAG". */
export const semPotencia = (v) => _chave(String(v ?? '').replace(/\d{3,}(?:[.,]\d+)?\s*W?/gi, ''))
/** Módulo: a potência do cadastro escolhe a coluna certa da ficha da família. */
const ctxVariante = (eq) => ({ potenciaWp: eq?.tipo === 'modulo' ? (eq?.especificacoes?.potencia_wp ?? null) : null })
/** Potência (Wp, kW) ou capacidade (kWh) do alvo; inversor sem o dado: a do nome ("SUN-6K"). */
const potenciaDoAlvo = (eq) => {
  const e = eq?.especificacoes ?? {}
  const v = Number(eq?.tipo === 'modulo' ? e.potencia_wp : eq?.tipo === 'bateria' ? e.capacidade_kwh : e.potencia_kw)
  if (v > 0) return v
  const k = eq?.tipo === 'inversor' ? Number(String(eq?.modelo ?? '').match(/(?<![\d.,])(\d+(?:[.,]\d+)?)\s*K/i)?.[1]?.replace(',', '.')) : 0
  return k > 0 ? k : null
}
const sha256 = (b) => createHash('sha256').update(b).digest('hex')

/** Fonte da ficha a partir do documento lido. */
function fonteDe(doc, extra = {}) {
  return {
    origem: doc.origem, url: doc.url ?? null,
    sha256: doc.bytes ? sha256(doc.bytes) : null, tamanho_bytes: doc.bytes?.length ?? null,
    data_documento: doc.data ?? dataDoDocumento({ url: doc.url, bytes: doc.bytes, lastModified: doc.lastModified }),
    lido_em: new Date().toISOString(), ...extra,
  }
}

/**
 * Busca na web (AE). Baixa até 4 PDFs (página HTML vira os PDFs que ela linka),
 * ordena do MAIS NOVO para o mais antigo e lê em ordem. A versão mais nova que
 * casa com o modelo é a adotada; outra versão do mesmo modelo entra como
 * "considerada" com as diferenças. PDF de outro modelo é descartado; ficha da
 * mesma família sem casar fica de reserva (o operador escolhe a variante).
 */
/** Série do modelo sem a potência: "R5-8K-S2" → "R5-S2"; "SUN2000G3-US-220" → "SUN-G3-US-220". */
export function serieDoModelo(modelo) {
  const m = String(modelo ?? '').trim()
  const s = m.replace(/(^|[-\s])\d+(?:[.,]\d+)?\s*K(?:W|TL)?(?=[-\s]|$)/i, '$1').replace(/--+/g, '-').replace(/^-|-$/g, '').trim()
  return s.length >= 3 && s !== m ? s : null
}

async function fichaPelaWeb({ equipamento, variante, extrair, localizar, baixarDoc }) {
  const alvo = { fabricante: equipamento?.fabricante, modelo: equipamento?.modelo, tipo: equipamento?.tipo, potenciaWp: ctxVariante(equipamento).potenciaWp,
    potencia: potenciaDoAlvo(equipamento), topologia: equipamento?.tipo === 'inversor' ? equipamento?.especificacoes?.tipo_topologia ?? null : null }
  const { candidatos, buscadores, indisponiveis = [] } = await localizar(alvo)
  // Nenhum buscador respondeu: não é "ficha inexistente", é busca fora do ar.
  if (!candidatos.length && buscadores.length && indisponiveis.length >= buscadores.length) {
    throw new ErroFicha('BUSCA_INDISPONIVEL', `A busca na web não respondeu (${indisponiveis.join('; ')}). Tente de novo mais tarde.`)
  }
  const tentados = new Set()
  let limitePdfs = MAX_PDFS_WEB
  const pdfs = []
  const hashes = new Set()
  const baixarFila = async (urls) => {
    const fila = [...urls]
    while (fila.length && pdfs.length < limitePdfs && tentados.size < 30) {
      const url = fila.shift()
      if (tentados.has(url)) continue
      tentados.add(url)
      let doc
      try { doc = await baixarDoc(url) } catch { continue }
      if (doc.html) { fila.unshift(...pdfsDaPagina(doc.html, doc.url, alvo.modelo)); continue }
      const h = sha256(doc.pdf)
      if (hashes.has(h)) continue          // mesmo arquivo em dois endereços
      hashes.add(h)
      const d = { bytes: doc.pdf, url: doc.url, lastModified: doc.lastModified, origem: ORIGEM_DOCUMENTO.BUSCA_WEB }
      d.data = dataDoDocumento(d)
      pdfs.push(d)
    }
  }
  await baixarFila(candidatos.map((c) => c.url))
  // Nenhum PDF baixou (link quebrado, 404): procura a ficha da SÉRIE — uma ficha cobre
  // todas as potências ("R5-8K-S2" → "R5-S2"). A variante certa é escolhida depois.
  const serie = serieDoModelo(alvo.modelo)
  if (!pdfs.length && serie && serie !== alvo.modelo) {
    try {
      const r2 = await localizar({ ...alvo, modelo: `${serie} (série; ficha que inclua ${alvo.modelo})` })
      buscadores.push(...(r2.buscadores ?? []).map((b) => `${b} (série)`))
      await baixarFila(r2.candidatos.map((c) => c.url))
    } catch { /* segunda busca é bônus */ }
  }
  // Os PDFs lembrados pela IA morreram (404) e a série não ajudou: procura a PÁGINA
  // do produto — ela linka o PDF atual (é o que a pessoa faz no Google).
  if (!pdfs.length) {
    try {
      const r3 = await localizar({ ...alvo, foco: 'pagina' })
      buscadores.push(...(r3.buscadores ?? []).map((b) => `${b} (página do produto)`))
      await baixarFila(r3.candidatos.map((c) => c.url))
    } catch { /* terceira busca é bônus */ }
  }
  const familia = _chave(alvo.modelo).slice(0, 6)
  // Potência no meio do nome (Canadian CS7N-665MB-AG, Trina TSM-700NEG21C.20): compara sem ela.
  const semPot = semPotencia(alvo.modelo)
  const wp = Number(ctxVariante(equipamento).potenciaWp)
  // Ficha da família serve de reserva; só "boa" se a potência da placa estiver nela.
  const temPotencia = (vs) => !(wp > 0) || vs.some((v) => { const p = Number(v.especificacoes?.potencia_wp); return !(p > 0) || Math.abs(p - wp) <= 0.5 })
  let adotada = null
  const outras = []
  let reserva = null
  let parecida = null   // mesma marca e potência, nome parecido: só para perguntar ao operador
  let extracoes = 0
  const estados = []
  let leuAlgum = false
  const lidos = new Set()
  const lerPdfs = async (limite) => {
    const fila = pdfs.filter((d) => !lidos.has(d)).sort((a, b) => String(b.data ?? '').localeCompare(String(a.data ?? '')))
    for (const d of fila) {
      if (extracoes >= limite || (adotada && outras.length)) break
      extracoes++
      lidos.add(d)
      const lido = await extrair(d.bytes)
      if (lido?.estado) estados.push(lido.estado)
      const variantes = (lido?.itens ?? []).filter((v) => v && v.modelo)
      if (!variantes.length) continue
      leuAlgum = true
      const escolhida = escolherVariante(variantes, alvo.modelo, variante, ctxVariante(equipamento))
      if (escolhida) {
        if (!adotada) adotada = { documento: d, variantes, escolhida }
        else outras.push({ fonte: fonteDe(d), especificacoes: escolhida.especificacoes })
      } else if (!reserva || (!temPotencia(reserva.variantes) && temPotencia(variantes))) {
        // Família = mesmo começo do nome, mas "LV" (rede 127/220) × sem "LV" é outro produto:
        // a ficha do SUN-35K-G-LV não serve ao SUN-35K-G02 (2026-12-31).
        const daRede = variantes.filter((v) => !versaoLVDiferente(v.modelo, alvo.modelo))
        if ((familia.length >= 4 && daRede.some((v) => _chave(v.modelo).startsWith(familia)))
          || (semPot.length >= 5 && daRede.some((v) => semPotencia(v.modelo) === semPot))) {
          reserva = { documento: d, variantes: daRede, escolhida: null }
        }
      }
      if (!escolhida) {
        const achadas = variantesParecidas(variantes, { ...alvo, potenciaWp: wp })
        if (achadas.length && achadas[0].semelhanca > (parecida?.semelhanca ?? 0)) {
          parecida = { documento: d, variantes: achadas.map((x) => x.variante), escolhida: null, semelhanca: achadas[0].semelhanca }
        }
      }
    }
  }
  await lerPdfs(MAX_EXTRACOES_WEB)
  // O 1º buscador que acha QUALQUER PDF encerra a busca. Se nenhum PDF dele era deste
  // modelo, os seguintes (Gemini…) ainda não procuraram: agora é a vez deles (2027-01-01).
  // Leitura fora do ar não entra: outro PDF falharia igual.
  const naoLeu = estados.length > 0 && estados.every((e) => ESTADOS_TEMPORARIOS.has(e))
  if (!adotada && !naoLeu && (!reserva || !temPotencia(reserva.variantes))) {
    try {
      const r4 = await localizar(alvo, { pular: buscadores.map((b) => b.replace(/ \(.*$/, '')) })
      const novos = (r4.buscadores ?? []).filter((b) => !buscadores.includes(b))
      if (novos.length) {
        buscadores.push(...novos)
        limitePdfs = pdfs.length + MAX_EXTRA_WEB
        await baixarFila(r4.candidatos.map((c) => c.url))
        await lerPdfs(extracoes + MAX_EXTRA_WEB)
      }
    } catch { /* busca extra é bônus */ }
  }
  const r = adotada ?? reserva
  // Reserva sem a potência da placa não ajuda: a parecida, que tem, vale mais.
  if (parecida && (!r || (!adotada && !temPotencia(r.variantes)))) return { documento: parecida.documento, variantes: parecida.variantes, escolhida: null, outras: [], buscadores }
  if (r) return { ...r, outras, buscadores }
  const via = buscadores.join(' + ') || 'indisponível'
  // Separar os casos: quem lê a falha decide o que fazer (tentar mais tarde × anexar PDF).
  if (!pdfs.length && tentados.size) {
    throw new ErroFicha('LINK_INDISPONIVEL',
      `A busca (${via}) achou ${tentados.size} link(s), mas nenhum entregou o PDF da ficha (link quebrado, bloqueado ou página sem PDF). `
      + 'Anexe o PDF ou cole o link direto do arquivo.')
  }
  if (pdfs.length && !leuAlgum && estados.length && estados.every((e) => ESTADOS_TEMPORARIOS.has(e))) {
    throw new ErroFicha('LEITURA_INDISPONIVEL',
      `A ficha foi encontrada e baixada (${pdfs.length} PDF), mas não pôde ser lida agora: ${mensagemDoEstado(estados[0])}`)
  }
  if (pdfs.length) {
    throw new ErroFicha('SEM_FICHA',
      `A busca (${via}) baixou ${pdfs.length} PDF, mas nenhum traz o modelo ${alvo.modelo}. `
      + 'Anexe o PDF da ficha deste modelo ou cole o link direto do arquivo.')
  }
  throw new ErroFicha('SEM_FICHA',
    `A busca na web (${buscadores.join(' + ') || 'indisponível'}) não achou a ficha deste modelo em PDF. `
    + 'Anexe o PDF da ficha do fabricante ou cole o link direto do arquivo.')
}

/** A ficha já guardada no equipamento vale como fonte primária (sem IA, sem rede). */
function fichaGuardada(equipamento) {
  const f = equipamento?.ficha_fabricante
  return f?.formato === FORMATO_FICHA && f.especificacoes && Object.keys(f.especificacoes).length ? f : null
}

/**
 * @param {object} p
 * @param {object} p.equipamento        documento do catálogo (lean)
 * @param {Buffer} [p.pdf]              PDF enviado pelo operador
 * @param {string} [p.url]              link informado pelo operador
 * @param {string} [p.variante]         modelo escolhido quando o PDF tem vários
 * @param {boolean} [p.refazer]         ignora a ficha guardada e busca de novo (nova versão)
 * @param {Function} p.extrair          (buffer) => Promise<{itens:[{modelo, especificacoes}]}>
 * @param {Function} [p.baixar]         (url) => Promise<Buffer>
 */
export async function buscarFicha({
  equipamento, pdf = null, url = null, variante = null, refazer = false, extrair, baixar = baixarPdf,
  localizar = localizarFichaNaWeb, baixarDoc = (u) => baixarDocumento(u, { aceitarHtml: true }),
  // Safira: a ficha guardada / link do cadastro já foi lida e não trouxe o campo
  // que falta — vai direto à busca na web.
  soWeb = false,
}) {
  if (soWeb) {
    if (!localizar) throw new ErroFicha('SEM_FICHA', 'Busca na web indisponível.')
    const web = await fichaPelaWeb({ equipamento, variante, extrair, localizar, baixarDoc })
    return resposta(equipamento, web.documento, web.variantes, web.escolhida, { buscadores: web.buscadores, outras: web.outras })
  }
  const guardada = fichaGuardada(equipamento)
  if (guardada && !pdf && !url && !refazer) {
    return {
      origem: ORIGEM_DOCUMENTO.FICHA_GUARDADA, url: guardada.fonte?.url ?? null, buscadores: null,
      variantes: guardada.variantes_no_documento ?? [], modelo_ficha: guardada.modelo,
      fabricante_ficha: guardada.fabricante, especificacoes: guardada.especificacoes, motivo: null, ficha: guardada,
    }
  }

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
    if (!documento && localizar && !url) {
      const web = await fichaPelaWeb({ equipamento, variante, extrair, localizar, baixarDoc })
      return resposta(equipamento, web.documento, web.variantes, web.escolhida, { buscadores: web.buscadores, outras: web.outras })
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
  return resposta(equipamento, documento, variantes, escolherVariante(variantes, equipamento?.modelo, variante, ctxVariante(equipamento)))
}

function resposta(equipamento, documento, variantes, escolhida, { buscadores = null, outras = [] } = {}) {
  const fonte = fonteDe(documento, { buscadores })
  return {
    origem: documento.origem,
    url: documento.url ?? null,
    buscadores,
    variantes: variantes.map((v) => v.modelo),
    // Todos os modelos lidos, com os dados: a tela oferece a escolha e a Safira aproveita a família.
    itens: variantes.map((v) => ({ modelo: v.modelo, fabricante: v.fabricante ?? null, especificacoes: v.especificacoes ?? {} })),
    modelo_ficha: escolhida?.modelo ?? null,
    fabricante_ficha: escolhida?.fabricante ?? null,
    especificacoes: escolhida?.especificacoes ?? null,
    motivo: escolhida ? null
      : `A ficha traz ${variantes.length} modelo(s) e nenhum corresponde sem dúvida a ${equipamento?.modelo}. Escolha qual é.`,
    // Leitura em texto para guardar no equipamento (só no Salvar, se o operador aceitar).
    ficha: escolhida ? montarFichaTexto({
      fabricante: escolhida.fabricante || equipamento?.fabricante, modelo: escolhida.modelo,
      especificacoes: escolhida.especificacoes, fonte, variantes: variantes.map((v) => v.modelo), versoes: outras,
    }) : null,
  }
}
