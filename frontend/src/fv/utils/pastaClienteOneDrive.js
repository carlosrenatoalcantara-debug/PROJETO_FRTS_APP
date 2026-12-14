import { obterPastaClienteHomologacao, registrarPastaClienteHomologacao } from '../api/agregadosFvApi'

/** Só Chrome/Edge expõem a API de pastas do navegador. */
export const pastasSuportadas = () => typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function'

/** Desce criando só o que falta (nunca apaga nem sobrescreve pastas). */
export async function criarCaminho(raiz, partes) {
  let dir = raiz
  for (const nome of partes) dir = await dir.getDirectoryHandle(nome, { create: true })
  return dir
}

/** Nome livre: se já existe, acrescenta (2), (3)… — nunca sobrescreve arquivo do cliente. */
async function nomeLivre(dir, nome) {
  const ponto = nome.lastIndexOf('.')
  const base = ponto > 0 ? nome.slice(0, ponto) : nome
  const ext = ponto > 0 ? nome.slice(ponto) : ''
  for (let i = 1; i < 100; i++) {
    const tentativa = i === 1 ? nome : `${base} (${i})${ext}`
    try { await dir.getFileHandle(tentativa) } catch (e) { if (e?.name === 'NotFoundError') return tentativa; throw e }
  }
  throw new Error('Nome de arquivo já usado demais.')
}

/**
 * Grava arquivos na pasta do PROJETO (`ano/Nome - CPF/Projeto`) dentro de "3 - Projetos".
 * O operador escolhe "3 - Projetos" no seletor (uma vez por gravação). Nunca sobrescreve.
 * `arquivos`: [{ nome, blob }]. Devolve os caminhos gravados.
 */
export async function salvarArquivosNaPastaDoProjeto(projetoId, arquivos) {
  if (!pastasSuportadas()) throw new Error('Abra no Chrome ou no Edge para salvar na pasta do projeto.')
  const plano = await obterPastaClienteHomologacao(projetoId)
  if (!plano.ok) throw new Error(`Pasta do cliente: faltam ${plano.faltando.map((f) => (f === 'cpf_cnpj' ? 'CPF/CNPJ' : f)).join(' e ')}.`)
  // O caminho gravado no projeto vale sobre o plano: não "anda" se o nome do titular mudar depois.
  const caminho = plano.gravado || plano.caminho_projeto
  const raiz = await window.showDirectoryPicker({ id: 'fs-projetos', mode: 'readwrite' })
  const dir = await criarCaminho(raiz, caminho.split('/'))
  let aviso = ''
  if (!plano.gravado) {
    try { await registrarPastaClienteHomologacao(projetoId) } catch (e) { aviso = ` (caminho não gravado no projeto: ${e.message})` }
  }
  const gravados = []
  for (const { nome: pedido, blob } of arquivos) {
    const nome = await nomeLivre(dir, pedido)
    const w = await (await dir.getFileHandle(nome, { create: true })).createWritable()
    await w.write(blob)
    await w.close()
    gravados.push(`${caminho}/${nome}`)
  }
  if (aviso && gravados.length) gravados[gravados.length - 1] += aviso
  return gravados
}

/** Um arquivo só (contrato, unifilar…). Devolve o caminho gravado. */
export async function salvarNaPastaDoCliente(projetoId, nomeArquivo, blob) {
  return (await salvarArquivosNaPastaDoProjeto(projetoId, [{ nome: nomeArquivo, blob }]))[0]
}

const EXT_ENVIAVEIS = ['pdf', 'png', 'jpg', 'jpeg', 'svg', 'docx']
const extDe = (nome) => (nome.includes('.') ? nome.split('.').pop().toLowerCase() : '')

/**
 * Lista os arquivos enviáveis da pasta do projeto (raiz e `Concessionária/Assunto`).
 * Procura o caminho gravado a partir da pasta escolhida ("3 - Projetos" ou "4 - Instalados").
 * @returns {Promise<{nome:string, rotulo:string, tamanho:number, handle:any}[]>}
 */
export async function listarArquivosDoProjeto(raiz, caminho) {
  let dir = raiz
  for (const parte of caminho.split('/')) {
    try { dir = await dir.getDirectoryHandle(parte) } catch (e) {
      if (e?.name === 'NotFoundError') throw new Error(`Pasta não encontrada: ${caminho}. Escolha a pasta “3 - Projetos” (ou “4 - Instalados”).`)
      throw e
    }
  }
  const achados = []
  async function varrer(d, prefixo, nivel) {
    for await (const [nome, h] of d.entries()) {
      if (h.kind === 'file') {
        if (!EXT_ENVIAVEIS.includes(extDe(nome))) continue
        const f = await h.getFile()
        achados.push({ nome, rotulo: `${prefixo}${nome}`, tamanho: f.size, handle: h })
      } else if (nivel < 2) await varrer(h, `${prefixo}${nome}/`, nivel + 1)
    }
  }
  await varrer(dir, '', 0)
  return achados.sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt-BR'))
}

export async function arquivoParaBase64(handle) {
  const buf = new Uint8Array(await (await handle.getFile()).arrayBuffer())
  let bin = ''
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000))
  return btoa(bin)
}

/** Link do WhatsApp com aviso curto (sem anexo: o anexo vai por e-mail). `null` se o telefone não servir. */
export function linkWhatsAppAviso(telefone, { nome = null, projeto = null, email = null } = {}) {
  let d = String(telefone ?? '').replace(/\D/g, '')
  if (d.startsWith('55') && d.length > 11) d = d.slice(2)
  if (d.length !== 10 && d.length !== 11) return null
  const texto = `Olá${nome ? `, ${nome.split(' ')[0]}` : ''}! Enviamos um e-mail${email ? ` para ${email}` : ''} com a documentação${projeto ? ` do projeto ${projeto}` : ''}. Se não encontrar, olhe também a caixa de spam. Qualquer dúvida, é só chamar.`
  return `https://wa.me/55${d}?text=${encodeURIComponent(texto)}`
}
