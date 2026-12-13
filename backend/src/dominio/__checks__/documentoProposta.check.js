/**
 * documentoProposta.check.js — FV-ORC-001 (b). Dados FICTÍCIOS.
 *
 *   node backend/src/dominio/__checks__/documentoProposta.check.js
 */
import {
  montarDocumentoProposta, investimentoDosItens, historicoDaFatura, tarifasDaFatura,
} from '../proposta/documentoProposta.js'
import { textoDoPagamento, resolverTextos, validarTextosProposta } from '../proposta/textosProposta.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const secao = (t) => console.log(`\n── ${t}`)

const MESES = ['NOV', 'DEZ', 'JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT']
// Extrator grava do mais recente ao mais antigo.
const historicoBruto = MESES.map((mes, i) => ({ mes, ano: i < 2 ? '25' : '26', consumo: i === 11 ? 1500 : 1000 })).reverse()

const fatura = {
  nome: 'Cliente Exemplo', cidade: 'Cidade Teste', estado: 'RN', endereco: 'Rua Fictícia, 100',
  concessionaria: 'DISTRIBUIDORA X', grupo_tarifario: 'B', classificacao: 'B1', subgrupo: 'Residencial',
  tipo_ligacao: 'Monofásico 220V', valor_total_r: 1234.56, valor_kwh: 0.98, consumo_mensal_kwh: 1500,
  historico_12meses: historicoBruto.map(({ mes, consumo }) => ({ mes, consumo })),
  dados_brutos: { historico12Meses: historicoBruto },
}

const projeto = (n, qtd, extra = {}) => ({
  nome: `Opção ${n}`, opcao_numero: n, opcao_rotulo: `Fornecedor ${n}`,
  fatura_extracao: fatura,
  localizacao: { irradiancia_kwh_kwp_dia: 5.5 },
  dimensionamento: { performance_ratio: 0.8 },
  arranjos: [{
    topologia: 'string',
    paineis: [{ marca: 'ModX', modelo: 'M600', potencia_w: 600, quantidade: qtd }],
    inversores: [{ marca: 'InvY', modelo: 'S8K', potencia_kw: 8, quantidade: 1 }],
  }],
  ...extra,
})

const itens = (kit, estrutura, forte) => [
  { descricao: 'Kit fotovoltaico — Fornecedor', tipo: 'material', quantidade: 1, valor_unitario_r: kit },
  ...(estrutura ? [{ descricao: 'Estrutura Solo', tipo: 'material', quantidade: 1, valor_unitario_r: estrutura }] : []),
  { descricao: 'Forte Solar (projeto, execução e material elétrico)', tipo: 'servico', quantidade: 1, valor_unitario_r: forte },
]

secao('1 · Investimento: 3 ou 4 colunas')
{
  const a = investimentoDosItens(itens(10000, null, 4000))
  ok(a.estrutura_r === null && a.total_r === 14000, 'sem estrutura → 3 colunas')
  const b = investimentoDosItens(itens(10000, 1250, 4000))
  ok(b.estrutura_r === 1250 && b.total_r === 15250, 'com estrutura → 4 colunas')
  ok(investimentoDosItens([]) === null, 'sem itens → null')
}

secao('2 · Histórico cronológico com ano')
{
  const h = historicoDaFatura(fatura)
  ok(h[0].mes === 'Nov/25' && h[11].mes === 'Out/26', `ordem ${h[0].mes} … ${h[11].mes}`)
  ok(h[11].kwh === 1500, 'último = 1500')
}

secao('3 · Tarifas')
{
  ok(tarifasDaFatura(fatura).tipo === 'unica', 'grupo B → única')
  const t = tarifasDaFatura({ dados_brutos: { tarifas_postos: [
    { posto: 'Fora de ponta', consumo_kwh: 1000, tusd: 0.6, te: 0.4 },
    { posto: 'Reservado', consumo_kwh: 500, tusd: 0.17, te: 0.1 },
  ] } })
  ok(t.tipo === 'postos' && t.linhas[0].total === 1 && t.consumo_total_kwh === 1500, 'postos: total por linha e soma')
}

secao('4 · Documento com 2 opções')
{
  const d = montarDocumentoProposta({
    opcoes: [
      { projeto: projeto(1, 20), orcamento: { itens: itens(10000, null, 4000) } },
      { projeto: projeto(2, 24), orcamento: { itens: itens(12000, 1500, 4500) } },
    ],
    cliente: { nome: 'Cliente Exemplo' },
    empresa: { empresa_config: { nomeFantasia: 'Forte Solar', cnpj: '00.000.000/0001-00' } },
    hoje: new Date(2026, 10, 30),
  })
  ok(d.capa.data === '30 de novembro de 2026', 'data por extenso')
  ok(d.opcoes[0].titulo === 'Sugestão de kit fotovoltaico 01', 'título 01')
  ok(d.opcoes[1].titulo === 'Sugestão de kit fotovoltaico 02', 'título 02')
  // 12 kWp × 5,5 × 30 × 0,8 = 1584
  ok(Math.round(d.opcoes[0].kit.geracao_kwh) === 1584, `geração opção 1 = ${Math.round(d.opcoes[0].kit.geracao_kwh)}`)
  ok(d.opcoes[0].comentario.includes('132 kWh/kWp/mês'), 'comentário usa produtividade local (132), não 130 fixo')
  ok(d.opcoes[0].kit.potencia_cc === '20 × 600 Wp = 12,00 kWp', d.opcoes[0].kit.potencia_cc)
  ok(d.comparativo && d.comparativo.linhas.length === 2 && d.comparativo.com_estrutura === true, 'comparativo com coluna de estrutura')
  ok(d.aceite.alternativas[1] === '2 · Fornecedor 2', 'alternativas do aceite')
  ok(d.textos.find((t) => t.id === 'entrega').texto.includes('Rua Fictícia, 100, Cidade Teste/RN'), 'entrega = endereço da conta')
  ok(d.textos.find((t) => t.id === 'gerais').texto.includes('DISTRIBUIDORA X'), 'distribuidora preenchida')
  ok(d.diagnostico.tarifas.tipo === 'unica', 'diagnóstico com tarifa única')
}

secao('5 · Uma opção: sem comparativo')
{
  const d = montarDocumentoProposta({ opcoes: [{ projeto: projeto(1, 20), orcamento: null }], hoje: new Date(2026, 0, 2) })
  ok(d.comparativo === null, 'sem comparativo')
  ok(d.opcoes[0].investimento === null && d.lacunas.some((l) => l.includes('sem orçamento')), 'lacuna de orçamento declarada')
}

secao('6 · Grupo A sem postos extraídos → lacuna')
{
  const p = projeto(1, 20, { fatura_extracao: { ...fatura, grupo_tarifario: 'A' } })
  const d = montarDocumentoProposta({ opcoes: [{ projeto: p, orcamento: null }] })
  ok(d.lacunas.some((l) => l.includes('por posto')), 'lacuna de postos')
}

secao('6b · Fatura incompleta: sem histórico, sem HSP, cidade só na localização')
{
  const p = {
    opcao_numero: 1, nome: 'Opção 1',
    fatura_extracao: { concessionaria: 'DIST X', consumo_mensal_kwh: 989, valor_kwh: 1.03, historico_12meses: [] },
    localizacao: { cidade: 'Cidade Teste', estado: 'RN', endereco_completo: 'Rua Fictícia, 10, Cidade Teste - RN' },
    dimensionamento: { potencia_kwp: 8.1, geracao_mensal_kwh: 1038.83 },
    arranjos: [{ topologia: 'string', paineis: [{ marca: 'M', modelo: 'X', potencia_w: 575, quantidade: 16 }],
      inversores: [{ marca: 'I', modelo: 'Y', potencia_kw: 9.1 }] }],
  }
  const d = montarDocumentoProposta({ opcoes: [{ projeto: p, orcamento: null }], cliente: { nome: 'Cliente Teste' } })
  ok(d.capa.unidade === 'Cidade Teste/RN', 'unidade vem da localização')
  ok(d.diagnostico.titular === 'Cliente Teste', 'titular cai no cliente')
  // 9,2 kWp × (1038,83 / 8,1)
  ok(Math.round(d.opcoes[0].kit.geracao_kwh) === Math.round(9.2 * 1038.83 / 8.1), `geração pela produtividade do dimensionamento (${Math.round(d.opcoes[0].kit.geracao_kwh)})`)
  ok(d.opcoes[0].comentario.includes('do dimensionamento do projeto') && d.opcoes[0].comentario.includes('(989 kWh/mês)'), 'comentário honesto sobre a origem')
  ok(!d.opcoes[0].comentario.includes('null') && d.opcoes[0].barra.referencias.length === 1, 'sem "pico" inventado')
  ok(d.textos.find((t) => t.id === 'entrega').texto.includes('Rua Fictícia, 10'), 'entrega = endereço da localização')
  ok(d.lacunas.some((l) => l.includes('sem histórico')), 'lacuna de histórico declarada')
  ok(d.emissor.endereco === null, 'UF sozinha não vira endereço do emissor')
}

secao('7 · Textos e pagamento')
{
  ok(textoDoPagamento({ entrada_r: 1000, marcos: [{ descricao: 'na entrega das placas', pct: 50 }, { descricao: 'na conclusão da instalação', pct: 50 }] })
    === 'R$ 1.000,00 de entrada na assinatura do contrato; o saldo restante será pago em duas etapas iguais, sendo 50% na entrega das placas e 50% na conclusão da instalação.',
  'texto de pagamento do modelo')
  ok(textoDoPagamento({ entrada_r: 0, marcos: [{ pct: 60 }, { pct: 30 }] }) === null, 'marcos ≠ 100% → inválido')
  const r = resolverTextos({ secoes: { kit: 'Texto próprio.' } }, {})
  ok(r.secoes[0].texto === 'Texto próprio.', 'seção gravada substitui o padrão')
  ok(r.faltando.includes('distribuidora'), 'marcador sem valor é declarado')
  ok(validarTextosProposta({ secoes: { inexistente: 'x' } }).ok === false, 'seção desconhecida recusada')
  ok(validarTextosProposta({ secoes: { kit: 'ok' }, pagamento: { entrada_r: 500, marcos: [{ pct: 100 }] } }).ok, 'válido')
  ok(validarTextosProposta({ secoes: { gerais: 'Aprovação da {distribuidora} e {entrega}.' } }).ok, 'marcadores conhecidos aceitos')
  ok(validarTextosProposta({ secoes: { gerais: 'Veja {cliente_nome}.' } }).ok === false, 'marcador desconhecido recusado')
  ok(validarTextosProposta({ secoes: { gerais: null } }).ok, 'seção null (voltar ao padrão) aceita')
}

console.log(falhas ? `\n${falhas} falha(s)` : '\nTodos os checks passaram.')
process.exit(falhas ? 1 : 0)
