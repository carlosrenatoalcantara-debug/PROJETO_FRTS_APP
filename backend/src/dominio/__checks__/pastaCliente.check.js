/** Plano de pastas do cliente no OneDrive. Dados fictícios. */
import { planoPastaCliente } from '../homologacao/pastaCliente.js'

let falhas = 0
const ok = (c, m) => { if (!c) { falhas++; console.error('✗', m) } else console.log('✓', m) }

const a = planoPastaCliente({ nome: 'Fulano de Tal', projeto: 'Casa da Praia', documento: '111.444.777-35', motivo: 'modificacao_contratual_conexao', protocolo: '2600000001', ano: 2026 })
ok(a.ok && a.cliente === 'Fulano de Tal - 11144477735', 'cliente = nome - CPF só dígitos')
ok(a.caminho_solicitacao === '2026/Fulano de Tal - 11144477735/Casa da Praia/Cosern/Homologação (2600000001)', 'caminho ano/cliente/projeto/Cosern/Homologação (protocolo)')

const b = planoPastaCliente({ nome: 'Empresa S/A', projeto: 'Filial: Norte', documento: '11.222.333/0001-81', motivo: 'alteracao_modalidade', protocolo: '2600000002', ano: 2026 })
ok(b.cliente === 'Empresa S A - 11222333000181', 'nome sem caracteres proibidos; CNPJ só dígitos')
ok(b.caminho_solicitacao.endsWith('/Filial Norte/Cosern/Mudança de rateio (2600000002)'), 'troca de rateio → pasta Mudança de rateio')

const c = planoPastaCliente({ nome: 'Fulano', projeto: 'Sítio', documento: '11144477735', concessionaria: 'Outra' })
ok(c.ok && c.caminho_solicitacao === null && c.caminho_projeto === `${new Date().getFullYear()}/Fulano - 11144477735/Sítio`, 'sem protocolo: só cliente e concessionária, sem inventar número')
ok(c.concessionaria === 'Outra', 'concessionária configurável')
// Mesmo cliente e ano, projetos (endereços) diferentes: raiz do cliente comum, pastas de projeto distintas.
const p1 = planoPastaCliente({ nome: 'Fulano', projeto: 'Casa', documento: '11144477735', ano: 2026 })
const p2 = planoPastaCliente({ nome: 'Fulano', projeto: 'Sítio', documento: '11144477735', ano: 2026 })
ok(p1.caminho_cliente === p2.caminho_cliente && p1.caminho_projeto !== p2.caminho_projeto, 'dois projetos: mesma raiz do cliente, pastas de projeto diferentes')
ok(p1.caminho_projeto === '2026/Fulano - 11144477735/Casa', 'documentos do projeto ficam em ano/cliente/projeto (raiz = documentos pessoais)')

const d = planoPastaCliente({ nome: '', projeto: '', documento: '123' })
ok(!d.ok && d.faltando.includes('nome') && d.faltando.includes('cpf_cnpj') && d.faltando.includes('projeto'), 'sem nome/projeto/documento válido: não monta')

process.exit(falhas ? 1 : 0)
