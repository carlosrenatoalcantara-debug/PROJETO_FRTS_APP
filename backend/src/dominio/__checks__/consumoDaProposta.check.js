/** consumoDaProposta.check.js — histórico e média da proposta. Dados FICTÍCIOS. */
import { completarConsumo } from '../proposta/consumoDaProposta.js'
import { historicoDaFatura, montarDocumentoProposta } from '../proposta/documentoProposta.js'
import { enderecoDoNovoProjeto } from '../projeto/enderecoDoNovoProjeto.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

// A conta guarda do mês mais recente ao mais antigo.
const hist = [['MAR', 300], ['FEV', 200], ['JAN', 100]]
const conta = (uc) => ({ numero_cliente: uc, dados: { numero_cliente: uc, historico_12_meses: hist.map(([mes, k]) => ({ mes, consumo_kwh: k })) } })
const projeto = (fe) => ({ fatura_extracao: fe })

const a = completarConsumo({ projeto: projeto({ numero_cliente: '0012.345', consumo_mensal_kwh: 200 }), contas: [conta('99'), conta('12345')] })
ok(historicoDaFatura(a).map((h) => h.kwh).join() === '100,200,300', 'histórico vem da conta da mesma UC, em ordem cronológica')
ok(a.consumo_mensal_kwh === 200, 'média do projeto preservada')
const outra = completarConsumo({ projeto: projeto({ numero_cliente: '777', consumo_mensal_kwh: 200 }), contas: [conta('12345')] })
ok(!outra.historico_12meses, 'conta de outra UC não é usada')
const semUc = completarConsumo({ projeto: projeto({ consumo_mensal_kwh: 200 }), contas: [conta('12345')] })
ok(!semUc.historico_12meses, 'projeto sem UC não herda histórico')
const proprio = { numero_cliente: '12345', historico_12meses: [{ mes: 'JAN', consumo: 9 }] }
ok(completarConsumo({ projeto: projeto(proprio), contas: [conta('12345')] }) === proprio, 'histórico do projeto vence')
ok(completarConsumo({ projeto: projeto({}), consumoDeclarado: 450 }).consumo_mensal_kwh === 450, 'sem conta: usa o consumo declarado')
ok(completarConsumo({ projeto: projeto({ consumo_mensal_kwh: 200 }), consumoDeclarado: 450 }).consumo_mensal_kwh === 200, 'consumo da conta vence o declarado')
ok(completarConsumo({ projeto: {} }) === null, 'sem nada: continua sem dado (não inventa)')

const doc = montarDocumentoProposta({ opcoes: [{ projeto: { ...projeto(completarConsumo({ projeto: projeto({}), consumoDeclarado: 450 })), arranjos: [] }, orcamento: null }] })
ok(doc.diagnostico.consumo_kwh === 450 && doc.diagnostico.historico.length === 0, 'proposta mostra a média declarada, sem gráfico')

const novo = enderecoDoNovoProjeto({ origem: 'conta', conta: { numeroCliente: '12345', historico12Meses: hist.map(([mes, consumo]) => ({ mes, consumo })) } })
ok(novo.fatura.historico_12meses?.length === 3, 'projeto novo pela conta já nasce com os meses')
ok(!('historico_12meses' in enderecoDoNovoProjeto({ origem: 'conta', conta: { numeroCliente: '1' } }).fatura), 'conta sem histórico: campo omitido')

console.log(falhas ? `\n${falhas} falha(s)` : '\nTodas as verificações passaram.')
process.exit(falhas ? 1 : 0)
