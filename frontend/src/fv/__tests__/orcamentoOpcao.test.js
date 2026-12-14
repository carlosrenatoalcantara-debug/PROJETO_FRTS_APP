import { describe, it, expect } from 'vitest'
import {
  precoDaOpcao, itensDoPreco, kitDoOrcamento, composicaoParaCotacao, planoDeGravacao,
  lerDesconto, textoDoDesconto, precificacaoDoPreco, lerCustosExtras, linhaDeCustoExtra,
  PREFIXO_KIT, DESCRICAO_PACOTE,
} from '../orcamentoOpcao'

/** FV-COM-001 F1c — preço da opção. Valores fictícios, conferidos à mão. */
const PROJETO = {
  arranjos: [{
    tipo: 'principal',
    paineis: [{ equipamento_id: 'm1', quantidade: 16, potencia_w: 575 }],
    inversores: [{ equipamento_id: 'i1', quantidade: 1 }],
  }],
  equipamentos: { estrutura: { tipo: 'Solo' } },
}
const POLITICA = {
  pacote_pct: 60,
  extra_estrutura_r_por_modulo: { Solo: 125 },
  pagador_extra_estrutura: 'forte_solar',
  custos_adicionais: [
    { descricao: 'Mão de obra', base: 'por_modulo', valor: 80 },
    { descricao: 'Material elétrico', base: 'fixo', valor: 1500 },
    { descricao: 'Impostos', base: 'pct', valor: 6 },
  ],
}

describe('precoDaOpcao', () => {
  it('kit 20.000 + Solo 16×125 + 60% + custos = 39.300', () => {
    const p = precoDaOpcao({ projeto: PROJETO, valorKitR: '20000', politica: POLITICA })
    // extra 2.000; base 22.000; 60% = 13.200; custos 1.280 + 1.500 + 1.320 = 4.100
    expect(p.linhas.map((l) => l.valor_r)).toEqual([20000, 2000, 17300])
    expect(p.total_r).toBe(39300)
    expect(p.lacunas).toEqual([])
  })
  it('sem kit: total é lacuna, nenhum item gerado', () => {
    const p = precoDaOpcao({ projeto: PROJETO, valorKitR: '', politica: POLITICA })
    expect(p.total_r).toBeNull()
    expect(itensDoPreco(p)).toBeNull()
  })
  it('ajuste da opção sobrescreve o % sem tocar na política', () => {
    const p = precoDaOpcao({ projeto: PROJETO, valorKitR: 20000, politica: POLITICA, ajustes: { pacote_pct: 50 } })
    expect(p.linhas[2].valor_r).toBe(15100) // 50% de 22.000 = 11.000 + custos 4.100
    expect(POLITICA.pacote_pct).toBe(60)
  })
})

describe('custos extras da opção', () => {
  const sem = () => precoDaOpcao({ projeto: PROJETO, valorKitR: 20000, politica: POLITICA })
  it('somam à política, entram no preço do cliente e não mexem no lucro', () => {
    const extras = [{ descricao: 'Hospedagem', base: 'fixo', valor: 800 }, { descricao: 'Madeira', base: 'por_modulo', valor: 10 }]
    const p = precoDaOpcao({ projeto: PROJETO, valorKitR: 20000, politica: POLITICA, ajustes: { custos_extras: extras } })
    expect(p.linhas[2].valor_r).toBe(17300 + 800 + 160)
    expect(p.total_r).toBe(39300 + 960)
    expect(p.memoria.custos_adicionais).toHaveLength(5)
    expect(p.margem.lucro_r).toBe(sem().margem.lucro_r)
    expect(POLITICA.custos_adicionais).toHaveLength(3)
  })
  it('lerCustosExtras: ignora linha vazia, aceita vírgula, separa inválidas', () => {
    const r = lerCustosExtras([
      { descricao: '', valor: '', base: 'fixo' },
      { descricao: 'Deslocamento', valor: '1.250,50', base: 'fixo' },
      { descricao: 'Sem valor', valor: '', base: 'fixo' },
      { descricao: '', valor: '10', base: 'fixo' },
      { descricao: 'Muito %', valor: '100', base: 'pct' },
      { descricao: 'Negativo', valor: '-5', base: 'fixo' },
    ])
    expect(r.custos).toEqual([{ descricao: 'Deslocamento', base: 'fixo', valor: 1250.5 }])
    expect(r.invalidos).toEqual([2, 3, 4, 5])
  })
  it('grava na memória e reabre igual', () => {
    const custos = [{ descricao: 'Hospedagem', base: 'fixo', valor: 800 }]
    const mem = precificacaoDoPreco(sem(), { valorKitR: 20000, custosExtras: custos })
    expect(mem.custos_extras).toEqual(custos)
    expect(kitDoOrcamento({ precificacao: mem }).custosExtras).toEqual(custos)
    expect(precificacaoDoPreco(sem(), { valorKitR: 20000 }).custos_extras).toBeNull()
    expect(kitDoOrcamento({ precificacao: { valor_kit_r: 1 } }).custosExtras).toEqual([])
    expect(linhaDeCustoExtra(custos[0])).toEqual({ descricao: 'Hospedagem', base: 'fixo', valor: '800' })
  })
})

describe('itens e reabertura', () => {
  it('linhas viram itens tipados; o kit leva o distribuidor', () => {
    const p = precoDaOpcao({ projeto: PROJETO, valorKitR: 20000, politica: POLITICA })
    const itens = itensDoPreco(p, { fornecedor: 'Distribuidora X' })
    expect(itens).toEqual([
      { descricao: `${PREFIXO_KIT} — Distribuidora X`, tipo: 'material', quantidade: 1, valor_unitario_r: 20000 },
      { descricao: 'Estrutura Solo', tipo: 'material', quantidade: 1, valor_unitario_r: 2000 },
      { descricao: DESCRICAO_PACOTE, tipo: 'servico', quantidade: 1, valor_unitario_r: 17300 },
    ])
    expect(kitDoOrcamento({ itens })).toMatchObject({ valorKitR: 20000, fornecedor: 'Distribuidora X', desconto: null, comissaoAtiva: true })
  })
  it('orçamento sem kit reconhecível: nada inventado', () => {
    expect(kitDoOrcamento({ itens: [{ descricao: 'Outro', valor_unitario_r: 5, quantidade: 1 }] }))
      .toMatchObject({ valorKitR: null, fornecedor: '' })
  })
  it('composição da cotação: só itens de catálogo com quantidade', () => {
    expect(composicaoParaCotacao({
      paineis: [{ equipamento_id: 'm1', quantidade: 16 }, { equipamento_id: null, quantidade: 2 }],
      inversores: [{ equipamento_id: 'i1', quantidade: 1 }, { equipamento_id: 'i2', quantidade: null }],
    })).toEqual([
      { equipamento_ref: 'm1', quantidade: 16, papel: 'modulo' },
      { equipamento_ref: 'i1', quantidade: 1, papel: 'inversor' },
    ])
  })
})

describe('planoDeGravacao', () => {
  const ITENS = [{ descricao: PREFIXO_KIT, tipo: 'material', quantidade: 1, valor_unitario_r: 1 }]
  const COMP = [{ equipamento_ref: 'm1', quantidade: 16, papel: 'modulo' }]
  const NECESSIDADE = { _id: 'c1', createdAt: '2026-11-28', tecnologia: 'a_definir', composicao: [], premissas: { consumo_kwh_mes: 1100 } }
  const PRONTA = { _id: 'c2', createdAt: '2026-11-29', tecnologia: 'string', composicao: COMP, premissas: { consumo_kwh_mes: 1100 } }

  it('primeira vez: cotação da opção (herda a necessidade) + orçamento novo', () => {
    const p = planoDeGravacao({ vigente: null, cotacoes: [NECESSIDADE], tecnologia: 'string', composicao: COMP, itens: ITENS })
    expect(p.map((x) => x.tipo)).toEqual(['criar_cotacao', 'criar_orcamento'])
    expect(p[0].dados).toMatchObject({ tecnologia: 'string', composicao: COMP, premissas: { consumo_kwh_mes: 1100 } })
    expect(p[1].cotacaoRef).toBeNull()
  })
  it('mesmo equipamento, rascunho da mesma cotação: só atualiza os itens', () => {
    const p = planoDeGravacao({ vigente: { _id: 'o1', estado: 'RASCUNHO', cotacao_ref: 'c2' }, cotacoes: [NECESSIDADE, PRONTA], tecnologia: 'string', composicao: COMP, itens: ITENS })
    expect(p).toEqual([{ tipo: 'atualizar_orcamento', id: 'o1', itens: ITENS, precificacao: null }])
  })
  it('equipamento mudou: nova cotação, rascunho antigo cancelado (não apagado)', () => {
    const outra = [{ equipamento_ref: 'm2', quantidade: 18, papel: 'modulo' }]
    const p = planoDeGravacao({ vigente: { _id: 'o1', estado: 'RASCUNHO', cotacao_ref: 'c2' }, cotacoes: [PRONTA], tecnologia: 'string', composicao: outra, itens: ITENS })
    expect(p.map((x) => x.tipo)).toEqual(['criar_cotacao', 'cancelar_orcamento', 'criar_orcamento'])
  })
  it('emitido ao cliente e preço mudou: cancela o emitido e cria outro', () => {
    const p = planoDeGravacao({ vigente: { _id: 'o1', estado: 'EMITIDO', cotacao_ref: 'c2' }, cotacoes: [PRONTA], tecnologia: 'string', composicao: COMP, itens: ITENS })
    expect(p.map((x) => x.tipo)).toEqual(['cancelar_orcamento', 'criar_orcamento'])
    expect(p[1].cotacaoRef).toBe('c2')
  })
  it('bloqueios: aprovado, sem equipamento, sem necessidade, sem preço', () => {
    expect(planoDeGravacao({ vigente: { estado: 'APROVADO' }, cotacoes: [PRONTA], composicao: COMP, itens: ITENS })[0].tipo).toBe('bloqueado')
    expect(planoDeGravacao({ vigente: null, cotacoes: [PRONTA], composicao: [], itens: ITENS })[0].motivo).toMatch(/equipamentos/)
    expect(planoDeGravacao({ vigente: null, cotacoes: [], composicao: COMP, itens: ITENS })[0].motivo).toMatch(/Necessidade/)
    expect(planoDeGravacao({ vigente: null, cotacoes: [PRONTA], composicao: COMP, itens: null })[0].motivo).toMatch(/Preço incompleto/)
  })
})

describe('desconto, comissão e memória do preço (FV-COM-001)', () => {
  const POL = { ...POLITICA, comissao_pct: 3, impostos_pct: 6, lucro_minimo_pct: 20,
    custos_adicionais: POLITICA.custos_adicionais.filter((c) => c.descricao !== 'Impostos') }

  it('campo único de desconto: % ou R$, formato brasileiro aceito', () => {
    expect(lerDesconto('')).toBeNull()
    expect(lerDesconto('10%')).toEqual({ tipo: 'pct', valor: 10 })
    expect(lerDesconto('10,5 %')).toEqual({ tipo: 'pct', valor: 10.5 })
    expect(lerDesconto('500')).toEqual({ tipo: 'r', valor: 500 })
    expect(lerDesconto('R$ 1.000,50')).toEqual({ tipo: 'r', valor: 1000.5 })
    expect(Number.isNaN(lerDesconto('abc'))).toBe(true)
    expect(Number.isNaN(lerDesconto('120%'))).toBe(true)
    expect(textoDoDesconto({ tipo: 'pct', valor: 10 })).toBe('10%')
  })

  it('itens: desconto e comissão entram no item Forte Solar; soma = total; nada interno vira item', () => {
    const p = precoDaOpcao({ projeto: PROJETO, valorKitR: 20000, politica: POL, ajustes: { desconto: { tipo: 'pct', valor: 10 } } })
    const itens = itensDoPreco(p)
    expect(itens.map((i) => i.descricao)).toEqual([PREFIXO_KIT, 'Estrutura Solo', DESCRICAO_PACOTE])
    const soma = itens.reduce((s, i) => s + Math.round(i.valor_unitario_r * 100), 0) / 100
    expect(soma).toBe(p.total_r)
  })

  it('memória grava insumos e margem; reabre igual', () => {
    const desconto = { tipo: 'r', valor: 500 }
    const p = precoDaOpcao({ projeto: PROJETO, valorKitR: 20000, politica: POL, ajustes: { desconto, comissao_ativa: false } })
    const mem = precificacaoDoPreco(p, { valorKitR: '20000', fornecedor: 'TVI', desconto, comissaoAtiva: false, em: new Date('2026-11-29T15:00:00Z') })
    expect(mem).toMatchObject({ valor_kit_r: 20000, fornecedor: 'TVI', desconto, comissao_ativa: false, calculado_em: '2026-11-29T15:00:00.000Z' })
    expect(mem.resultado.faixa).toBe(p.margem.faixa)
    expect(mem.resultado.comissao_r).toBeNull()
    expect(kitDoOrcamento({ itens: [], precificacao: mem })).toEqual({
      valorKitR: 20000, fornecedor: 'TVI', desconto, comissaoAtiva: false, ajustePacotePct: null, custosExtras: [],
    })
  })

  it('plano de gravação leva a memória ao orçamento novo', () => {
    const COMP = [{ equipamento_ref: 'm1', quantidade: 16, papel: 'modulo' }]
    const cot = { _id: 'c2', createdAt: '2026-11-29', tecnologia: 'string', composicao: COMP, premissas: {} }
    const mem = { valor_kit_r: 1 }
    const p = planoDeGravacao({ vigente: null, cotacoes: [cot], tecnologia: 'string', composicao: COMP,
      itens: [{ descricao: PREFIXO_KIT, tipo: 'material', quantidade: 1, valor_unitario_r: 1 }], precificacao: mem })
    expect(p).toEqual([expect.objectContaining({ tipo: 'criar_orcamento', precificacao: mem, cotacaoRef: 'c2' })])
  })
})
