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
