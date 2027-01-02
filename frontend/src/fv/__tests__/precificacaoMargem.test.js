import { describe, it, expect } from 'vitest'
import { precificarOpcao } from '@fortesolar/fv-shared/financeiro/precificacao-opcao'

/**
 * FV-COM-001 — imposto sobre a parte Forte Solar, desconto, comissão e piso.
 * Valores fictícios, conferidos à mão.
 */
const BASE = {
  valorKitR: 10000,
  quantidadeModulos: 10,
  tipoEstrutura: 'Fibrocimento',
}
const POL = {
  pacote_pct: 20,                                   // P = 2.000
  custos_adicionais: [
    { descricao: 'Mão de obra', base: 'fixo', valor: 1000 },
    { descricao: 'Material', base: 'fixo', valor: 400 },
  ],
}

describe('sem imposto nem comissão: regra original intacta', () => {
  it('Forte Solar = P + custos', () => {
    const r = precificarOpcao({ ...BASE, politica: POL })
    expect(r.linhas.map((l) => l.valor_r)).toEqual([10000, 3400])
    expect(r.total_r).toBe(13400)
    expect(r.margem.lucro_r).toBe(2000)
  })
})

describe('imposto sobre o que a Forte Solar recebe (gross-up)', () => {
  it('sem desconto, o lucro é exatamente o pacote base', () => {
    const r = precificarOpcao({ ...BASE, politica: { ...POL, impostos_pct: 6 } })
    // L = 3.400 / 0,94 = 3.617,02; imposto = 6% × 3.617,02 = 217,02
    expect(r.linhas[1].valor_r).toBe(3617.02)
    expect(r.memoria.impostos_r).toBe(217.02)
    expect(r.margem.lucro_r).toBe(2000)
  })
  it('o kit não paga imposto: kit maior não muda a linha Forte Solar sem %', () => {
    const pol = { ...POL, pacote_pct: 0, impostos_pct: 6 }
    const a = precificarOpcao({ ...BASE, politica: pol })
    const b = precificarOpcao({ ...BASE, valorKitR: 50000, politica: pol })
    expect(a.linhas[1].valor_r).toBe(b.linhas[1].valor_r)
  })
})

describe('comissão', () => {
  it('% sobre kit + Forte Solar; total = croqui do operador', () => {
    // croqui: kit 20.000 + Forte 11.680 → comissão 3% = 950,40 → 32.630,40
    const r = precificarOpcao({
      valorKitR: 20000, quantidadeModulos: 10, tipoEstrutura: 'Fibrocimento',
      politica: { pacote_valor_r: 11680, comissao_pct: 3 },
    })
    expect(r.linhas.map((l) => l.categoria)).toEqual(['kit', 'pacote_forte_solar', 'comissao'])
    expect(r.memoria.comissao_r).toBe(950.4)
    expect(r.total_r).toBe(32630.4)
  })
  it('entra e sai: não muda o lucro', () => {
    const sem = precificarOpcao({ ...BASE, politica: { ...POL, impostos_pct: 6 } })
    const com = precificarOpcao({ ...BASE, politica: { ...POL, impostos_pct: 6, comissao_pct: 3 } })
    expect(com.margem.lucro_r).toBeCloseTo(sem.margem.lucro_r, 1)
  })
  it('desligada na opção: some', () => {
    const r = precificarOpcao({ ...BASE, politica: { ...POL, comissao_pct: 3 }, ajustes: { comissao_ativa: false } })
    expect(r.linhas.some((l) => l.categoria === 'comissao')).toBe(false)
  })
  it('cliente nunca vê a comissão: vem embutida na linha Forte Solar', () => {
    const r = precificarOpcao({
      valorKitR: 20000, quantidadeModulos: 10, tipoEstrutura: 'Fibrocimento',
      politica: { pacote_valor_r: 11680, comissao_pct: 3 },
    })
    expect(r.visao_cliente).toEqual({
      kit_r: 20000, estrutura_r: null, forte_solar_r: 12630.4, desconto_r: 0, total_r: 32630.4,
    })
  })
})

describe('desconto: só sobre a linha Forte Solar', () => {
  it('Forte 10.000, 10% → 9.000; comissão cai junto', () => {
    const r = precificarOpcao({
      valorKitR: 0, quantidadeModulos: 10, tipoEstrutura: 'Fibrocimento',
      politica: { pacote_valor_r: 10000, comissao_pct: 3 },
      ajustes: { desconto: { tipo: 'pct', valor: 10 } },
    })
    expect(r.memoria.desconto_r).toBe(1000)
    expect(r.memoria.comissao_r).toBe(270)
    expect(r.total_r).toBe(9270)
  })
  it('em R$; o kit não é tocado', () => {
    const r = precificarOpcao({ ...BASE, politica: POL, ajustes: { desconto: { tipo: 'r', valor: 500 } } })
    expect(r.linhas.map((l) => l.valor_r)).toEqual([10000, 3400, -500])
    expect(r.total_r).toBe(12900)
  })
  it('maior que a linha Forte Solar: lacuna, sem total', () => {
    const r = precificarOpcao({ ...BASE, politica: POL, ajustes: { desconto: { tipo: 'r', valor: 5000 } } })
    expect(r.total_r).toBeNull()
    expect(r.lacunas.join()).toMatch(/Desconto maior/)
  })
})

describe('margem: piso = custo × (1 + lucro mínimo)', () => {
  // custo = kit 10.000 + custos 1.400 = 11.400 (sem imposto); 20% → piso 13.680
  const pol = { ...POL, lucro_minimo_pct: 20, pacote_pct: 25 }   // P = 2.500 ≥ 2.280
  it('acima do piso: ok', () => {
    const r = precificarOpcao({ ...BASE, politica: pol })
    expect(r.margem).toMatchObject({ faixa: 'ok', lucro_r: 2500, custo_base_r: 11400, piso_r: 13680 })
  })
  it('abaixo do piso mas acima do custo: laranja', () => {
    const r = precificarOpcao({ ...BASE, politica: pol, ajustes: { desconto: { tipo: 'r', valor: 1000 } } })
    expect(r.margem).toMatchObject({ faixa: 'laranja', lucro_r: 1500 })
  })
  it('no custo ou abaixo: vermelho — e mesmo assim tem total (não trava)', () => {
    const r = precificarOpcao({ ...BASE, politica: pol, ajustes: { desconto: { tipo: 'pct', valor: 100 } } })
    expect(r.margem.faixa).toBe('vermelho')
    expect(r.total_r).toBe(10000)
  })
})

describe('salvaguardas', () => {
  it('imposto no campo e também na lista de custos: avisa', () => {
    const r = precificarOpcao({ ...BASE, politica: {
      ...POL, impostos_pct: 6, custos_adicionais: [...POL.custos_adicionais, { descricao: 'Impostos', base: 'pct', valor: 6 }],
    } })
    expect(r.lacunas.join()).toMatch(/duas vezes/)
  })
  it('imposto + comissão ≥ 100%: lacuna, sem divisão por zero', () => {
    const r = precificarOpcao({ ...BASE, politica: { ...POL, impostos_pct: 99, comissao_pct: 50 } })
    expect(r.total_r).toBeNull()
    expect(r.lacunas.join()).toMatch(/impossível|inválido/)
  })
})

describe('margem sobre o kit, repassada pelo distribuidor', () => {
  const com = (ajustes, politica = POL) => precificarOpcao({ ...BASE, politica, ajustes })
  it('soma no preço do kit; o distribuidor desconta a parte dele; o % Forte Solar não incide sobre ela', () => {
    const r = com({ kit_margem: { tipo: 'pct', valor: 10 }, kit_retencao_pct: 20 })
    expect(r.linhas.map((l) => l.valor_r)).toEqual([11000, 3400]); expect(r.total_r).toBe(14400)
    expect(r.memoria.kit_margem).toEqual({ kit_distribuidor_r: 10000, margem_r: 1000, retencao_pct: 20, retido_r: 200, liquida_r: 800 })
    expect(r.margem.lucro_r).toBe(2800); expect(r.margem.custo_base_r).toBe(11600)   // 11.600 + 2.800 = 14.400
    expect(r.visao_cliente.kit_r).toBe(11000)
  })
  it('em reais, sem desconto do distribuidor', () => { expect(com({ kit_margem: { tipo: 'r', valor: 500 } }).margem.lucro_r).toBe(2500) })
  it('com imposto e comissão, lucro + custo + comissão fecham o total', () => {
    const r = com({ kit_margem: { tipo: 'pct', valor: 7.5 }, kit_retencao_pct: 12 }, { ...POL, impostos_pct: 8, comissao_pct: 3 })
    expect(Math.abs(r.margem.custo_base_r + r.margem.lucro_r + r.memoria.comissao_r - r.total_r)).toBeLessThan(0.011)
    expect(Math.abs(r.margem.lucro_r - 2000 - r.memoria.kit_margem.liquida_r)).toBeLessThan(0.03)
  })
  it('zero ou ausente: igual a antes', () => {
    const antes = JSON.stringify(com({})); expect(JSON.stringify(com({ kit_margem: { tipo: 'pct', valor: 0 }, kit_retencao_pct: 20 }))).toBe(antes); expect(JSON.stringify(com({ kit_margem: null }))).toBe(antes)
  })
  it('inválida: sem preço, com o motivo', () => {
    for (const a of [{ kit_margem: { tipo: 'pct', valor: -1 } }, { kit_margem: { tipo: 'pct', valor: 10 }, kit_retencao_pct: 120 }]) { const r = com(a); expect(r.total_r).toBeNull(); expect(r.lacunas.length).toBeGreaterThan(0) }
  })
})
