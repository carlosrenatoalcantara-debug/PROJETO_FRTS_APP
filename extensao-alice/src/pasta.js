/**
 * Alice — documentos do Passo 4 do portal direto na pasta do cliente (22/12/2026).
 *
 * O operador escolhe UMA vez a pasta raiz ("OneDrive\Forte Solar\3 - Projetos"); o navegador guarda a
 * permissão. Daí a Alice grava em `<ano do protocolo>\<TITULAR> - <conta contrato>\Cosern\Cosern - <protocolo>\`.
 * Regras do usuário (22/12): nome antes do número; ano = entrada na homologação (data do protocolo);
 * arquivo da Cosern NUNCA é renomeado; pasta de cliente que já existe (com a conta contrato no nome) é reusada.
 * Nunca sobrescreve: arquivo com o mesmo nome e tamanho diferente fica como está e vai para o relatório.
 * Script clássico (sem import): roda como content script e em testes (CommonJS).
 */
(function (raiz) {
  /** Nome válido no Windows/OneDrive. */
  function limpar(nome) {
    return String(nome ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '')
  }
  const digitos = (s) => String(s ?? '').replace(/\D/g, '')

  /** Protocolo da Cosern começa por AAMMDD (2612228122 = 22/12/2026). Fora disso, o ano de hoje. */
  function anoDoProtocolo(protocolo, hoje = new Date()) {
    const m = /^(\d{2})(\d{2})(\d{2})/.exec(digitos(protocolo))
    if (m && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31) return String(2000 + Number(m[1]))
    return String(hoje.getFullYear())
  }

  /** `<TITULAR> - <conta contrato>`: o humano lembra do nome primeiro. */
  function nomeCliente(titular, uc) {
    const t = limpar(titular).toUpperCase()
    const n = digitos(uc)
    if (!t || !n) return null
    return `${t} - ${n}`
  }

  /** Pasta de cliente que já existe no ano: a que tem a conta contrato como número inteiro no nome. */
  function acharPastaCliente(nomes, uc) {
    const n = digitos(uc)
    if (!n) return null
    return nomes.find((x) => (String(x).match(/\d+/g) ?? []).includes(n)) ?? null
  }

  /** Nome original do arquivo, do cabeçalho Content-Disposition do portal. */
  function nomeDoArquivo(disposicao, reserva) {
    const d = String(disposicao ?? '')
    const utf = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(d)
    if (utf) { try { return limpar(decodeURIComponent(utf[1])) } catch { /* segue */ } }
    const m = /filename\s*=\s*"?([^";]+)"?/i.exec(d)
    return limpar(m ? m[1] : reserva)
  }

  /** Links de download do Passo 4: `mojarra.jsfcljs(document.getElementById('load'),{'k':'k'},'')`. */
  function linksDownload(doc) {
    const out = []
    for (const a of doc.querySelectorAll('a[onclick]')) {
      const m = /jsfcljs\(\s*document\.getElementById\('([^']+)'\)\s*,\s*\{\s*'([^']+)'/.exec(a.getAttribute('onclick'))
      if (m && a.textContent.trim()) out.push({ form: m[1], chave: m[2], texto: a.textContent.trim() })
    }
    return out
  }

  /** Número do protocolo escrito na página ("O número para acompanhamento desta solicitação é 2612228122"). */
  function protocoloDaPagina(texto) {
    return /acompanhamento desta solicita\S* \S+ (\d{6,})/i.exec(String(texto ?? ''))?.[1] ?? null
  }

  async function nomesDe(dir) {
    const out = []
    for await (const [nome, h] of dir.entries()) if (h.kind === 'directory') out.push(nome)
    return out
  }

  /**
   * Grava os arquivos. `raizDir` é um FileSystemDirectoryHandle (no teste, um falso com a mesma interface).
   * Devolve o caminho relativo e o que aconteceu com cada arquivo.
   */
  async function salvarDocumentos(raizDir, { titular, uc, protocolo, arquivos, hoje }) {
    const cliente = nomeCliente(titular, uc)
    if (!cliente) throw new Error('Falta o titular ou a conta contrato na folha.')
    if (!digitos(protocolo)) throw new Error('Não achei o número do protocolo na página.')
    const ano = anoDoProtocolo(protocolo, hoje)
    const dAno = await raizDir.getDirectoryHandle(ano, { create: true })
    const existente = acharPastaCliente(await nomesDe(dAno), uc)
    const nomeC = existente ?? cliente
    const dCli = await dAno.getDirectoryHandle(nomeC, { create: true })
    const dCosern = await dCli.getDirectoryHandle('Cosern', { create: true })
    const nomeP = `Cosern - ${digitos(protocolo)}`
    const dProt = await dCosern.getDirectoryHandle(nomeP, { create: true })
    const resultado = []
    for (const { nome, blob } of arquivos) {
      let atual = null
      try { atual = await (await dProt.getFileHandle(nome)).getFile() } catch { /* não existe */ }
      if (atual && atual.size === blob.size) { resultado.push({ nome, situacao: 'ja_existia' }); continue }
      if (atual) { resultado.push({ nome, situacao: 'diferente_mantido' }); continue }
      const fh = await dProt.getFileHandle(nome, { create: true })
      const w = await fh.createWritable()
      await w.write(blob); await w.close()
      resultado.push({ nome, situacao: 'gravado' })
    }
    return { caminho: [ano, nomeC, 'Cosern', nomeP].join('\\'), reusouPasta: !!existente, resultado }
  }

  const api = { limpar, anoDoProtocolo, nomeCliente, acharPastaCliente, nomeDoArquivo, linksDownload, protocoloDaPagina, salvarDocumentos }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else raiz.AlicePasta = api
})(typeof globalThis !== 'undefined' ? globalThis : this)
