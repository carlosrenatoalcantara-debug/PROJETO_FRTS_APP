/**
 * propostaGrupoPdf.check.js — FV-ORC-001 (b). Dados FICTÍCIOS.
 *
 * Gera o PDF de um grupo com 3 opções (string, string multi-inversor, micro) e
 * confere que é PDF válido, com o número de páginas esperado.
 *
 *   node backend/src/dominio/__checks__/propostaGrupoPdf.check.js [saida.pdf]
 */
import { writeFileSync } from 'fs'
import { montarDocumentoProposta } from '../proposta/documentoProposta.js'
import { gerarPropostaGrupoPdf } from '../../services/propostaGrupoPdf.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

const MESES = ['NOV', 'DEZ', 'JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT']
const CONSUMO = [930, 1020, 1100, 560, 860, 760, 750, 1000, 500, 1160, 1500, 1850]
const hist = MESES.map((mes, i) => ({ mes, ano: i < 2 ? '25' : '26', consumo: CONSUMO[i] })).reverse()
const fatura = {
  nome: 'Cliente Exemplo da Silva', cidade: 'Cidade Teste', estado: 'RN', endereco: 'Sítio Fictício, s/n',
  concessionaria: 'Distribuidora Exemplo', grupo_tarifario: 'B', classificacao: 'B2', subgrupo: 'Rural irrigante',
  tipo_ligacao: 'Trifásico 380V', valor_total_r: 1276.31, valor_kwh: 0.97, consumo_mensal_kwh: 1850,
  historico_12meses: hist.map(({ mes, consumo }) => ({ mes, consumo })),
  dados_brutos: { historico12Meses: hist, tarifas_postos: [
    { posto: 'Fora de ponta', consumo_kwh: 1378, tusd: 0.63946, te: 0.38901 },
    { posto: 'Reservado', consumo_kwh: 472, tusd: 0.17266, te: 0.10503 },
  ] },
}
const base = (n, rotulo, arranjo, extra = {}) => ({
  opcao_numero: n, opcao_rotulo: rotulo, fatura_extracao: fatura,
  localizacao: { irradiancia_kwh_kwp_dia: 5.67 }, dimensionamento: { performance_ratio: 0.78 },
  arranjos: [arranjo], ...extra,
})
const itens = (kit, est, forte) => [
  { descricao: 'Kit fotovoltaico — Fornecedor', tipo: 'material', quantidade: 1, valor_unitario_r: kit },
  ...(est ? [{ descricao: 'Estrutura Solo', tipo: 'material', quantidade: 1, valor_unitario_r: est }] : []),
  { descricao: 'Forte Solar (projeto, execução e material elétrico)', tipo: 'servico', quantidade: 1, valor_unitario_r: forte },
]

const opcoes = [
  { projeto: base(1, 'Fornecedor A', {
    topologia: 'string', paineis: [{ marca: 'ModX', modelo: 'M620', potencia_w: 620, quantidade: 20 }],
    inversores: [{ marca: 'InvY', modelo: 'S10K', potencia_kw: 10, quantidade: 1 }],
  }, { engenharia_eletrica: { arranjo: { mppts: [
    { mppt: 1, entradas: [{ entrada: 1, strings: [{ modulos: 10 }] }] },
    { mppt: 2, entradas: [{ entrada: 1, strings: [{ modulos: 10 }] }] },
  ] }, compatibilidade: { compativel: true } } }), orcamento: { itens: itens(16000, 2500, 7400) } },
  { projeto: base(2, 'Fornecedor B', {
    topologia: 'string', paineis: [{ marca: 'ModZ', modelo: 'Z630', potencia_w: 630, quantidade: 24 }],
    inversores: [{ marca: 'InvW', modelo: 'W6K', potencia_kw: 6, quantidade: 2 }],
  }, { engenharia_eletrica: { arranjo: { mppts: [{ mppt: 1, strings_paralelo: 1, modulos_por_string: 12 }] }, compatibilidade: { compativel: true } } }),
  orcamento: { itens: itens(15800, 3000, 7300) } },
  { projeto: base(3, 'Fornecedor C', {
    topologia: 'micro', paineis: [{ marca: 'ModX', modelo: 'M620', potencia_w: 620, quantidade: 16 }],
    inversores: [{ marca: 'MicroK', modelo: 'MK2250', potencia_kw: 2.25, quantidade: 4 }],
    configuracao_eletrica: { micros: [{ marca: 'MicroK', modelo: 'MK2250', quantidade: 4, entradas_por_micro: 4, modulos_por_entrada: 1,
      distribuicao: [4, 4, 4, 4], arranjos: [{ micros: [1, 2], fase: 'L1' }, { micros: [3, 4], fase: 'L2' }] }] },
  }), orcamento: { itens: itens(15500, null, 7200) } },
]

const doc = montarDocumentoProposta({
  opcoes, cliente: { nome: 'Cliente Exemplo da Silva' },
  empresa: { empresa_config: { nomeFantasia: 'Forte Solar', razaoSocial: 'Empresa Exemplo Ltda.', cnpj: '00.000.000/0001-00', endereco: 'Rua Exemplo, 1', cidade: 'Cidade', uf: 'RN', telefone: '(84) 0000-0000', email: 'contato@exemplo.com' } },
  hoje: new Date(2026, 10, 30),
})
const buf = await gerarPropostaGrupoPdf(doc)
ok(buf.subarray(0, 5).toString() === '%PDF-', 'é PDF')
const paginas = (buf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length
// capa + diagnóstico + 3 opções + comparativo + condições + monitoramento = 8
ok(paginas === 8, `8 páginas (veio ${paginas})`)
// Foto aérea na página 2: cabe sem criar página nova; imagem inválida não derruba o PDF.
const { FOTO } = await import('../../services/fotoDoLocalService.js')
const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AN//Z', 'base64')
const comFoto = await gerarPropostaGrupoPdf(doc, { fotoLocal: process.argv[3] ? (await import('fs')).readFileSync(process.argv[3]) : jpeg })
const paginasFoto = (comFoto.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length
ok(paginasFoto === 8 && comFoto.toString('latin1').includes('/DCTDecode'), `com foto continua em 8 páginas (veio ${paginasFoto}), ${FOTO.largura}x${FOTO.altura}`)
const semImagem = await gerarPropostaGrupoPdf(doc, { fotoLocal: Buffer.from('nao e imagem') })
ok(semImagem.subarray(0, 5).toString() === '%PDF-', 'imagem inválida: PDF sai sem foto')
ok(doc.opcoes[1].arranjo.nivel === 'detalhado' && doc.opcoes[1].arranjo.por_inversor === 2,
  'opção 2: 2 inversores iguais × 12 módulos = 24 → detalhado, por inversor × 2')
ok(doc.opcoes[2].arranjo.blocos.length === 2, 'opção 3 micro com 2 ramais')
if (process.argv[2]) { writeFileSync(process.argv[2], process.argv[3] ? comFoto : buf); console.log(`→ ${process.argv[2]}`) }

console.log(falhas ? `\n${falhas} falha(s)` : '\nTodos os checks passaram.')
process.exit(falhas ? 1 : 0)
