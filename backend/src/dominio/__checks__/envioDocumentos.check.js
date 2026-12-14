/** Envio de documentos por e-mail: validação e mensagem. Dados fictícios. */
import { validarEnvio, montarMensagem, LIMITE_TOTAL_BYTES } from '../formalizacao/envioDocumentos.js'
let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const b64 = (n) => Buffer.alloc(n, 1).toString('base64')

let v = validarEnvio({ para: 'cliente@teste.invalid', arquivos: [{ nome: 'Contrato 1.pdf', base64: b64(2000) }, { nome: 'Unifilar.svg', base64: b64(500) }] })
ok(v.ok && v.anexos.length === 2 && v.anexos[0].tipo === 'application/pdf' && v.anexos[1].tipo === 'image/svg+xml', 'aceita PDF e SVG com o tipo certo')
ok(v.anexos[0].bytes === 2000, 'calcula o tamanho em bytes')
ok(!validarEnvio({ para: 'sem-arroba', arquivos: [{ nome: 'a.pdf', base64: b64(10) }] }).ok, 'e-mail inválido recusado')
ok(!validarEnvio({ para: 'a@b.co', arquivos: [] }).ok, 'sem arquivo recusado')
ok(validarEnvio({ para: 'a@b.co', arquivos: [{ nome: 'virus.exe', base64: b64(10) }] }).erros[0].includes('Tipo de arquivo não permitido'), 'extensão fora da lista recusada')
ok(!validarEnvio({ para: 'a@b.co', arquivos: [{ nome: 'a.pdf', base64: 'não é base64!' }] }).ok, 'conteúdo que não é base64 recusado')
const grande = validarEnvio({ para: 'a@b.co', arquivos: [{ nome: 'a.pdf', base64: b64(LIMITE_TOTAL_BYTES - 100) }, { nome: 'b.pdf', base64: b64(500) }] })
ok(!grande.ok && /10 MB/.test(grande.erros.join(' ')), 'passou de 10 MB: recusa com orientação')
ok(validarEnvio({ para: 'a@b.co', arquivos: [{ nome: 'x/y:z.pdf', base64: b64(10) }] }).anexos[0].nome === 'x y z.pdf', 'nome sem barra nem caracteres proibidos')
const m = montarMensagem({ clienteNome: 'Fulano de Tal', projetoNome: 'Casa', nomes: ['a.pdf'] })
ok(m.text.startsWith('Olá, Fulano!') && m.text.includes('- a.pdf') && m.assunto === 'Documentação - Casa - Forte Solar', 'mensagem padrão: primeiro nome, lista de arquivos, assunto com projeto')
ok(montarMensagem({ mensagem: 'Texto <b>meu</b>' }).html.includes('&lt;b&gt;'), 'mensagem do operador escapada no HTML')
console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTodas as verificações passaram.')
process.exit(falhas ? 1 : 0)
