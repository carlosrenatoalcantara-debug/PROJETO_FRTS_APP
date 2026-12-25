/**
 * Fatura do Grupo A (A4 horo-sazonal verde, cliente com demanda) — fixture SINTÉTICA.
 * O layout veio de uma fatura real da Cosern (15/12/2026); nenhum dado real entra aqui.
 */
import { describe, it, expect } from 'vitest'
import { extrairDadosDoTexto } from '../../../backend/src/dominio/fatura/textoFatura.js'
import { parsearFatura } from '../../../backend/src/utils/fatura/faturaParser.js'
import { contaParaCadastro } from '../../../backend/src/dominio/projeto/enderecoDoNovoProjeto.js'
import { faturaDoCliente } from '../../../backend/src/dominio/projeto/faturaDoCliente.js'
import { montarFolha } from '../../../backend/src/dominio/homologacao/folhaHomologacao.js'
import { FATURA_COSERN_A4_VERDE, FATURA_COSERN_NOVA } from '../../../backend/src/dominio/fatura/__fixtures__/faturasSinteticas.js'

const d = extrairDadosDoTexto(FATURA_COSERN_A4_VERDE)

describe('cliente e UC (armadilhas do layout Grupo A)', () => {
  it('UC de 4 blocos é a UC; o falso CPF dentro dela não vira documento', () => {
    expect(d.numeroCliente).toBe('7.654.321.098-76')
    expect(d.cpfCnpj).toBeNull()
  })
  it('CNPJ do cliente mascarado vai para cpfCnpjMascarado (não o CNPJ da distribuidora)', () => {
    expect(d.cpfCnpjMascarado).toBe('12.345.***/****-**')
  })
  it('UF vem da linha do CEP, não do "-PR" do logradouro', () => {
    expect(d.estado).toBe('RN')
    expect(d.cidade).toBe('CIDADE TESTE')
    expect(d.cep).toBe('59000-000')
  })
  it('classe na linha seguinte: Industrial (não "Comercial" do rodapé)', () => {
    expect(d.classificacao).toBe('A4')
    expect(d.subgrupo).toBe('Industrial')
    expect(d.modalidadeTarifaria).toBe('verde')
  })
  it('A4 é média tensão', () => {
    expect(d.grupoTarifario).toMatch(/Média Tensão/)
  })
  it('trifásico sem tensão na fatura: NÃO chuta 380 V', () => {
    expect(d.tipoLigacao).toBe('Trifásico')
    expect(d.fase).toBe('Trifásico')
    expect(d.tensao).toBeNull()
    expect(d.avisos.join(' ')).toMatch(/tensão de atendimento/)
  })
})

describe('dados do Grupo A', () => {
  const g = d.grupoA
  it('demanda: contratada, medida por posto, faturada e ultrapassagem', () => {
    expect(d.demandaContratadaKw).toBe(80)
    expect(g.demandaMedidaPontaKw).toBe(80)
    expect(g.demandaMedidaForaPontaKw).toBe(90)
    expect(g.demandaCorrigidaForaPontaKw).toBe(92.6)
    expect(g.demandaFaturadaKw).toBe(92.25)
    expect(g.demandaRealKw).toBe(92.6)   // a maior medida/corrigida do ciclo, não a contratada (80)
    expect(g.ultrapassagemKw).toBe(12.25)
    expect(g.ultrapassagemValorR).toBe(980)
  })
  it('consumo ativo MEDIDO por posto (não o faturado com perda de transformação)', () => {
    expect(g.consumoAtivoPontaKwh).toBe(200)
    expect(g.consumoAtivoForaPontaKwh).toBe(20000)
    expect(g.consumoAtivoTotalKwh).toBe(20200)
    expect(g.consumoFaturadoForaPontaKwh).toBe(20500)
    expect(g.perdaTransformacaoPct).toBe(2.5)
    expect(d.consumoKwh).toBe(20200)
    expect(d.consumoOrigem).toBe('ciclo_fatura')
  })
  it('histórico só em gráfico: não inventa média; avisa', () => {
    expect(d.mediaAnual).toBeNull()
    expect(d.historico12Meses).toBeNull()
    expect(d.avisos.join(' ')).toMatch(/histórico de 12 meses/)
  })
  it('reativo e fator de potência derivado do medido', () => {
    expect(g.reativoPontaKvarh).toBe(80)
    expect(g.reativoForaPontaKvarh).toBe(9000)
    expect(g.reativoExcedenteForaPontaKvarh).toBe(700)
    expect(g.fatorPotenciaMedido).toBeCloseTo(0.912, 3)
  })
  it('tarifas com tributos por posto; valorKwh = fora da ponta', () => {
    expect(g.tarifaForaPontaKwh).toBeCloseTo(0.52, 5)
    expect(g.tarifaPontaKwh).toBeCloseTo(3.2, 5)
    expect(d.valorKwh).toBeCloseTo(0.52, 5)
  })
  it('ciclo, referência, vencimento, medidor e total', () => {
    expect(g.referencia).toBe('10/2026')
    expect(g.vencimento).toBe('11/11/2026')
    expect(g.diasCiclo).toBe(31)
    expect(g.medidor).toBe('1111222233')
    expect(d.valorR).toBe(15000)
  })
  it('Grupo B não ganha bloco de Grupo A', () => {
    const b = extrairDadosDoTexto(FATURA_COSERN_NOVA)
    expect(b.grupoA).toBeNull()
    expect(b.modalidadeTarifaria).toBeNull()
    expect(b.tipoLigacao).toBe('Trifásico 380V')
  })
})

describe('segundo leitor (análise inteligente) no mesmo layout', () => {
  const r = parsearFatura(FATURA_COSERN_A4_VERDE, { concessionaria: 'COSERN' })
  it('UC e documento corretos', () => {
    expect(r.unidade_consumidora.numero_uc.valor).toBe('7.654.321.098-76')
    expect(r.cliente.cpf_cnpj.valor).toBeNull()
  })
  it('demanda medida não é o eixo do gráfico; reativo não é a leitura do medidor', () => {
    const a = r.grupo_a
    expect(a.demanda_contratada.valor).toBe(80)
    expect(a.demanda_medida.valor).toBe(90)
    expect(a.demanda_ponta.valor).toBe(80)
    expect(a.demanda_fora_ponta.valor).toBe(90)
    expect(a.energia_reativa.valor).toBe(705)
    expect(a.ultrapassagem.valor).toBe(12.25)
    expect(a.modalidade.valor).toBe('verde')
    expect(r.consumo_atual_kwh.valor).toBe(20200)
  })
})

describe('persistência: conta lida → fatura_extracao', () => {
  const conta = contaParaCadastro(d)
  const fatura = faturaDoCliente(conta)
  it('leva demanda, modalidade, UC e consumo do ciclo', () => {
    expect(fatura.demanda_contratada_kw).toBe(80)
    expect(fatura.modalidade_tarifaria).toBe('verde')
    expect(fatura.numero_cliente).toBe('7.654.321.098-76')
    expect(fatura.consumo_mensal_kwh).toBe(20200)
    expect(fatura.grupo_a.ultrapassagem_kw).toBe(12.25)
    expect(fatura.grupo_a.fator_potencia_medido).toBeCloseTo(0.912, 3)
  })
  it('conta de Grupo B não ganha campos de Grupo A', () => {
    const f = faturaDoCliente(contaParaCadastro(extrairDadosDoTexto(FATURA_COSERN_NOVA)))
    expect(f.demanda_contratada_kw).toBeUndefined()
    expect(f.grupo_a).toBeUndefined()
  })
})

describe('Folha de Homologação — cliente Grupo A', () => {
  const projeto = { fatura_extracao: { ...faturaDoCliente(contaParaCadastro(d)), nome: d.nome, subgrupo: 'A4',
    classificacao: 'A4', tipo_ligacao: d.tipoLigacao, cidade: d.cidade, cep: d.cep, endereco: d.endereco } }
  const f = montarFolha({ projeto, dados: { motivo: 'modificacao_contratual_conexao' }, potenciaCaKw: 75 })
  const campo = (k) => f.blocos.flatMap((b) => b.campos).find((x) => x.chave === k)
  it('potência disponibilizada = demanda contratada', () => {
    expect(campo('an_potencia_disponibilizada').valor).toBe('93')   // real (92,6 → 93), não a contratada (80)
  })
  it('modalidade tarifária e demanda contratada aparecem, preenchidas pela fatura', () => {
    expect(campo('modalidade_tarifaria').valor).toBe('Horo-sazonal Verde')
    expect(campo('demanda_contratada_kw').valor).toBe('93')
  })
  it('tensão de atendimento NÃO é 380 V deduzido: fica faltando, com nota', () => {
    expect(campo('tensao_atendimento').valor).toBeNull()
    expect(campo('tensao_atendimento').nota).toMatch(/média tensão/i)
    expect(f.faltando.map((x) => x.chave)).toContain('tensao_atendimento')
  })
  it('nível de tensão: média', () => {
    expect(campo('nivel_tensao').valor).toBe('Média tensão')
  })
  it('usina × demanda e ultrapassagem viram nota da análise', () => {
    expect(campo('an_aumento_carga').nota).toMatch(/demanda 93/)
    expect(campo('an_aumento_carga').nota).toMatch(/ultrapassagem/)
  })
  it('fator de potência: padrão 0,92 mantido com o medido na nota', () => {
    expect(campo('fator_potencia').nota).toMatch(/0,91/)
  })
  it('disjuntor e bitola de entrada vêm da tabela Cosern pela potência da usina (75 kW → T12)', () => {
    expect(campo('disjuntor_entrada_a').valor).toBe('125')
    expect(campo('disjuntor_entrada_a').origem).toBe('tabela')
    expect(campo('ramal_bitola_mm2').valor).toBe('50')
  })
  it.each([['sem inversor definido', null], ['usina acima da maior categoria', 200]])('%s: disjuntor e bitola ficam vazios', (_, potenciaCaKw) => {
    const s = montarFolha({ projeto, dados: { motivo: 'modificacao_contratual_conexao' }, potenciaCaKw })
    const valor = (k) => s.blocos.flatMap((b) => b.campos).find((x) => x.chave === k).valor
    expect(valor('disjuntor_entrada_a')).toBeNull()
    expect(valor('ramal_bitola_mm2')).toBeNull()
  })
  it('Grupo B não ganha os campos de Grupo A', () => {
    const b = montarFolha({ projeto: { fatura_extracao: { subgrupo: 'B1', classificacao: 'B1', tipo_ligacao: 'Trifásico 380V' } }, dados: { motivo: 'ligacao_nova' }, potenciaCaKw: 10 })
    expect(b.blocos.flatMap((x) => x.campos).some((x) => x.chave === 'demanda_contratada_kw')).toBe(false)
  })
})
