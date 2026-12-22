/* Alice — documentos na pasta do cliente. Dados fictícios. Rodar: node extensao-alice/tests/pasta.check.cjs */
const path = require('path')
const { createRequire } = require('module')
const { JSDOM } = createRequire(path.join(__dirname, '../../frontend/package.json'))('jsdom')
const P = require('../src/pasta.js')

let falhas = 0
const ok = (c, m) => { if (c) console.log('✓', m); else { falhas++; console.log('✗ FALHOU', m) } }

/** Pasta falsa com a mesma interface do FileSystemDirectoryHandle. */
function pasta(nome = 'raiz') {
  const filhos = new Map()
  const h = {
    kind: 'directory', name: nome, filhos,
    async getDirectoryHandle(n, { create } = {}) {
      if (!filhos.has(n)) { if (!create) throw new Error('NotFound'); filhos.set(n, pasta(n)) }
      const x = filhos.get(n); if (x.kind !== 'directory') throw new Error('TypeMismatch'); return x
    },
    async getFileHandle(n, { create } = {}) {
      if (!filhos.has(n)) { if (!create) throw new Error('NotFound'); filhos.set(n, arquivo(n)) }
      return filhos.get(n)
    },
    async * entries() { for (const e of filhos) yield e },
  }
  return h
}
function arquivo(nome, conteudo = null) {
  const f = { kind: 'file', name: nome, conteudo,
    async getFile() { return { size: f.conteudo ? f.conteudo.size : 0 } },
    async createWritable() { return { write: async (b) => { f.conteudo = b }, close: async () => {} } } }
  return f
}
const blob = (n) => ({ size: n })

;(async () => {
  ok(P.anoDoProtocolo('2612228122') === '2026', 'ano pelo protocolo (AAMMDD…): 26 → 2026')
  ok(P.anoDoProtocolo('x', new Date(2027, 0, 5)) === '2027', 'protocolo sem data: ano de hoje')
  ok(P.nomeCliente('Maria Fictícia: Ltda.', '12.345.678-90') === 'MARIA FICTÍCIA LTDA - 1234567890', 'nome antes do número, sem caractere inválido')
  ok(P.acharPastaCliente(['OUTRO - 999', '1234567890 - MARIA'], '1234567890') === '1234567890 - MARIA', 'reusa pasta que já existe com a conta contrato')
  ok(P.acharPastaCliente(['MARIA - 12345678901'], '1234567890') === null, 'conta contrato só casa inteira (não por pedaço)')
  ok(P.nomeDoArquivo('attachment; filename=DUB_2612228122.pdf', 'x.pdf') === 'DUB_2612228122.pdf', 'nome original da Cosern pelo cabeçalho')
  ok(P.nomeDoArquivo(null, 'Memorial_1.pdf') === 'Memorial_1.pdf', 'sem cabeçalho: nome de reserva')
  ok(P.protocoloDaPagina('Não se esqueça! O número para acompanhamento desta solicitação é 2612228122.') === '2612228122', 'protocolo lido da página')

  const doc = new JSDOM(`<form id="load"></form>
<a href="#" onclick="mojarra.jsfcljs(document.getElementById('load'),{'load:j_idt26:0:j_idt28':'load:j_idt26:0:j_idt28'},'');return false">Memorial Descritivo</a>
<a href="#" onclick="mojarra.jsfcljs(document.getElementById('load'),{'load:j_idt26:2:j_idt28':'load:j_idt26:2:j_idt28'},'');return false">Diagrama Unifilar Básico</a>
<a id="formConfirmacao:cmlNext" href="#" onclick="mojarra.jsfcljs(document.getElementById('formConfirmacao'),{'formConfirmacao:cmlNext':'x'},'')">Próximo Passo</a>`).window.document
  const links = P.linksDownload(doc)
  ok(links.length === 3 && links[1].chave === 'load:j_idt26:2:j_idt28', 'links do Passo 4 lidos do onclick')
  // O content script só usa os do formulário "load"; o "Próximo Passo" (formConfirmacao) não é download.
  ok(links.filter((l) => l.form === 'load').length === 2, 'só os do formulário de download contam')

  const raiz = pasta('3 - Projetos')
  const arq = [{ nome: 'mem_2612228122.pdf', blob: blob(10) }, { nome: 'DUB_2612228122.pdf', blob: blob(20) }]
  const s1 = await P.salvarDocumentos(raiz, { titular: 'Maria Fictícia', uc: '1234567890', protocolo: '2612228122', arquivos: arq })
  ok(s1.caminho === '2026\\MARIA FICTÍCIA - 1234567890\\Cosern\\Cosern - 2612228122', `cria ano\\TITULAR - UC\\Cosern\\Cosern - protocolo (${s1.caminho})`)
  ok(s1.resultado.every((x) => x.situacao === 'gravado'), 'grava os arquivos com o nome da Cosern')
  const s2 = await P.salvarDocumentos(raiz, { titular: 'Maria Fictícia', uc: '1234567890', protocolo: '2612228122', arquivos: [arq[0], { nome: 'DUB_2612228122.pdf', blob: blob(99) }] })
  ok(s2.resultado[0].situacao === 'ja_existia' && s2.resultado[1].situacao === 'diferente_mantido', 'segunda vez: não duplica e nunca sobrescreve arquivo diferente')
  const dAno = await raiz.getDirectoryHandle('2026')
  const prot = await (await (await dAno.getDirectoryHandle('MARIA FICTÍCIA - 1234567890')).getDirectoryHandle('Cosern')).getDirectoryHandle('Cosern - 2612228122')
  ok(prot.filhos.get('DUB_2612228122.pdf').conteudo.size === 20, 'o DUB original ficou intacto')
  // Pasta antiga com o número na frente: reusa, não cria outra.
  await dAno.getDirectoryHandle('5555555555 - JOSE FICTICIO', { create: true })
  const s3 = await P.salvarDocumentos(raiz, { titular: 'José Fictício', uc: '5555555555', protocolo: '2612230001', arquivos: arq })
  ok(s3.reusouPasta && s3.caminho.startsWith('2026\\5555555555 - JOSE FICTICIO\\'), 'cliente com pasta existente: reusa')
  let erro = null
  try { await P.salvarDocumentos(raiz, { titular: '', uc: '1', protocolo: '2612228122', arquivos: arq }) } catch (e) { erro = e.message }
  ok(/titular/.test(erro ?? ''), 'sem titular: erro claro, nada gravado')

  console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTodas as verificações passaram.')
  process.exit(falhas ? 1 : 0)
})()
