import { describe, it, expect } from 'vitest'
import {
  precoDaOpcao, itensDoPreco, kitDoOrcamento, composicaoParaCotacao, planoDeGravacao,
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

describe('itens e reabertura', () => {
  it('linhas viram itens tipados; o kit leva o distribuidor', () => {
    const p = precoDaOpcao({ projeto: PROJETO, valorKitR: 20000, politica: POLITICA })
    const itens = itensDoPreco(p, { fornecedor: 'Distribuidora X' })
    expect(itens).toEqual([
      { descricao: `${PREFIXO_KIT} — Distribuidora X`, tipo: 'material', quantidade: 1, valor_unitario_r: 20000 },
      { descricao: 'Estrutura Solo', tipo: 'material', quantidade: 1, valor_unitario_r: 2000 },
      { descricao: DESCRICAO_PACOTE, tipo: 'servico', quantidade: 1, valor_unitario_r: 17300 },
    ])
    expect(kitDoOrcamento({ itens })).toEqual({ valorKitR: 20000, fornecedor: 'Distribuidora X' })
  })
  it('orçamento sem kit reconhecível: nada inventado', () => {
    expect(kitDoOrcamento({ itens: [{ descricao: 'Outro', valor_unitario_r: 5, quantidade: 1 }] }))
      .toEqual({ valorKitR: null, fornecedor: '' })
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
    expect(p).toEqual([{ tipo: 'atualizar_orcamento', id: 'o1', itens: ITENS }])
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
