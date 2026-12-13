/** Plano de pastas do cliente no OneDrive. Dados fictícios. */
import { planoPastaCliente } from '../homologacao/pastaCliente.js'

let falhas = 0
const ok = (c, m) => { if (!c) { falhas++; console.error('✗', m) } else console.log('✓', m) }

const a = planoPastaCliente({ nome: 'Fulano de Tal', documento: '111.444.777-35', motivo: 'modificacao_contratual_conexao', protocolo: '2600000001', ano: 2026 })
ok(a.ok && a.cliente === 'Fulano de Tal - 11144477735', 'cliente = nome - CPF só dígitos')
ok(a.caminho_solicitacao === '2026/Fulano de Tal - 11144477735/Cosern/Homologação (2600000001)', 'caminho ano/cliente/Cosern/Homologação (protocolo)')

const b = planoPastaCliente({ nome: 'Empresa S/A', documento: '11.222.333/0001-81', motivo: 'alteracao_modalidade', protocolo: '2600000002', ano: 2026 })
ok(b.cliente === 'Empresa S A - 11222333000181', 'nome sem caracteres proibidos; CNPJ só dígitos')
ok(b.caminho_solicitacao.endsWith('/Cosern/Mudança de rateio (2600000002)'), 'troca de rateio → pasta Mudança de rateio')

const c = planoPastaCliente({ nome: 'Fulano', documento: '11144477735', concessionaria: 'Outra' })
ok(c.ok && c.caminho_solicitacao === null && c.caminho_cliente === `${new Date().getFullYear()}/Fulano - 11144477735`, 'sem protocolo: só cliente e concessionária, sem inventar número')
ok(c.concessionaria === 'Outra', 'concessionária configurável')

const d = planoPastaCliente({ nome: '', documento: '123' })
ok(!d.ok && d.faltando.includes('nome') && d.faltando.includes('cpf_cnpj'), 'sem nome/documento válido: não monta')

process.exit(falhas ? 1 : 0)
