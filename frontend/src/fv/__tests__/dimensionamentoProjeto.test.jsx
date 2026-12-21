import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

/**
 * FV-UX-020 — dimensionamento na nova UX.
 *
 * O que estes testes protegem:
 *
 *  1. o cálculo roda no SERVIDOR, pelo motor existente — nenhuma fórmula aqui;
 *  2. o bloco financeiro que o motor devolve junto (payback, VPL, TIR, economia,
 *     custo) é DESCARTADO. A FV-DOM-008 mediu oito motores divergindo; deixar
 *     este entrar na tela recriaria a segunda verdade que o contrato V1 fechou;
 *  3. nenhuma premissa de engenharia é sugerida — HSP, perdas e margem são
 *     entradas obrigatórias, e vão sempre explícitas para o motor, senão os
 *     defaults internos dele decidiriam sozinhos;
 *  4. `num_strings` e `num_inversores` continuam sem fonte e sem invenção.
 */

const salvarEtapa = vi.fn()
const calcularDimensionamento = vi.fn()

vi.mock('../api/agregadosFvApi', () => ({
  calcularDimensionamento: (...a) => calcularDimensionamento(...a),
}))

/** Resposta real do motor: técnico + financeiro no mesmo objeto. */
const RESPOSTA = {
  sucesso: true,
  input_normalizado: {
    consumo_mensal_kwh: 1500, cidade: 'Natal', estado: 'RN',
    irradiancia_kwh_m2_dia: 5.42, perdas_pct: 18, margem_pct: 10,
    tarifa_kwh: 0.85, pot_modulo_w: 550, custo_kwp_instalado_r: 4200, tipo_sistema: 'string',
  },
  resultado: {
    potencia_kwp: 12.35, geracao_mensal_kwh: 1646.5, geracao_anual_kwh: 19758,
    geracao_25anos_kwh: 463000, qtd_modulos_estimada: 23, area_ocupacao_m2: 77.28,
    // Bloco do motor ANTIGO — nada disto pode aparecer nem ser gravado.
    custo_total_r: 51870, economia_anual_r: 16794.3, economia_25anos_r: 900000,
    payback_anos: 3.1, vpl_r: 250000, tir_aa: 0.42, tipo_sistema: 'string',
  },
  metadados: { versao_motor: '1.0.0', calculado_em: '2026-08-17T10:00:00.000Z', anos_projeto: 25 },
}

const PROJETO = {
  _id: 'p1',
  nome: 'Projeto E2E',
  fatura_extracao: { consumo_mensal_kwh: 1500 },
  equipamentos: { paineis: [{ potencia_w: 550, quantidade: 23 }], inversor: {} },
  localizacao: { cidade: 'Natal', estado: 'RN', irradiancia_kwh_kwp_dia: null },
  local_resolvido: { cidade: 'Natal', estado: 'RN' },
  dimensionamento: null,
}

// FV-COM-001: fora do provider (null) a seção não grava cotação; com ele, grava.
let cotacoesAtual = null
vi.mock('../providers/CotacoesProvider', () => ({
  useCotacoesOpcional: () => cotacoesAtual,
}))

let projetoAtual = PROJETO
vi.mock('../providers/ProjetoProvider', () => ({
  useProjeto: () => ({
    projetoId: 'p1', projeto: projetoAtual, carregando: false, erro: null,
    recarregar: vi.fn(), acoes: { salvarEtapa },
  }),
}))

import EtapaDimensionamento from '../paginas/etapas/EtapaDimensionamento'

const preencher = (rotulo, valor) =>
  fireEvent.change(screen.getByLabelText(rotulo), { target: { value: valor } })
const premissasPadrao = () => {
  preencher('HSP (kWh/m²·dia)', '5.42')
  preencher('Perdas totais (%)', '18')
  preencher('Folga sobre o consumo (%)', '10')
}
// 2026-12-01: o cálculo é automático (pausa de 400 ms) — não há botão.
const calcular = () => {}
const esperar = (ms) => new Promise((r) => setTimeout(r, ms))
const salvar = () => fireEvent.click(screen.getByText(/^Salvar necessidade/))
const enviado = () => salvarEtapa.mock.calls.find(([e]) => e === 'dimensionamento')?.[1]

describe('FV-UX-020 · o cálculo é do servidor', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    projetoAtual = PROJETO
    calcularDimensionamento.mockResolvedValue(RESPOSTA)
    salvarEtapa.mockResolvedValue(undefined)
  })

  it('1 · chama o motor existente com entradas e premissas explícitas', async () => {
    render(<EtapaDimensionamento />)
    premissasPadrao()
    calcular()
    await waitFor(() => expect(calcularDimensionamento).toHaveBeenCalled())
    expect(calcularDimensionamento).toHaveBeenCalledWith({
      consumo_mensal_kwh: 1500, pot_modulo_w: 550, cidade: 'Natal', estado: 'RN',
      irradiancia_kwh_m2_dia: 5.42, perdas_pct: 18, margem_pct: 10,
    })
  })

  it('2 · as três premissas vão sempre — o default interno do motor não decide', async () => {
    render(<EtapaDimensionamento />)
    premissasPadrao()
    calcular()
    await waitFor(() => expect(calcularDimensionamento).toHaveBeenCalled())
    const corpo = calcularDimensionamento.mock.calls[0][0]
    for (const p of ['irradiancia_kwh_m2_dia', 'perdas_pct', 'margem_pct']) {
      expect(corpo[p], p).not.toBeUndefined()
      expect(corpo[p], p).not.toBeNull()
    }
  })

  it('3 · HSP e perdas nascem vazios; só a folga vem sugerida (10%) e é editável', async () => {
    render(<EtapaDimensionamento />)
    for (const r of ['HSP (kWh/m²·dia)', 'Perdas totais (%)']) {
      expect(screen.getByLabelText(r).value, r).toBe('')
    }
    expect(screen.getByLabelText('Folga sobre o consumo (%)').value).toBe('10')
    preencher('HSP (kWh/m²·dia)', '5.42')
    preencher('Perdas totais (%)', '18')
    preencher('Folga sobre o consumo (%)', '0')
    await waitFor(() => expect(calcularDimensionamento).toHaveBeenCalled())
    expect(calcularDimensionamento.mock.calls.at(-1)[0].margem_pct).toBe(0)
  })

  it('3c · salvar leva para Equipamentos; com aviso para ler, fica', async () => {
    const rolar = vi.fn()
    const alvo = document.createElement('div')
    alvo.id = 'secao-equipamentos'
    alvo.scrollIntoView = rolar
    document.body.appendChild(alvo)
    try {
      render(<EtapaDimensionamento />)
      premissasPadrao()
      await screen.findByText(/^Salvar necessidade/)
      expect(rolar).not.toHaveBeenCalled()
      salvarEtapa.mockResolvedValueOnce({ grupo: { congeladas: ['Opção 02'] } })
      salvar()
      await screen.findByTestId('aviso-grupo')
      expect(rolar).not.toHaveBeenCalled()
      premissasPadrao()
      await screen.findByText(/^Salvar necessidade/)
      salvar()
      await waitFor(() => expect(rolar).toHaveBeenCalledTimes(1))
    } finally { alvo.remove() }
  })

  it('3b · HSP já persistido no projeto é leitura, não sugestão', () => {
    projetoAtual = { ...PROJETO, localizacao: { ...PROJETO.localizacao, irradiancia_kwh_kwp_dia: 5.42 } }
    render(<EtapaDimensionamento />)
    expect(screen.getByLabelText('HSP (kWh/m²·dia)').value).toBe('5.42')
  })

  it('4 · sem as três premissas, não calcula', async () => {
    render(<EtapaDimensionamento />)
    preencher('HSP (kWh/m²·dia)', '5.42')
    await esperar(600)
    expect(calcularDimensionamento).not.toHaveBeenCalled()
    expect(screen.getByTestId('estado-necessidade').textContent).toMatch(/Preencha HSP, perdas e folga/)
  })

  // Sprint A/B: Dimensionamento passou a vir ANTES de Equipamentos, então a
  // potência do módulo NÃO pode mais bloquear — ela ainda não foi escolhida. O
  // motor já tem referência de 550 W para estimar a quantidade mínima, e a tela
  // declara que está usando referência em vez de travar o cálculo.
  it('5 · sem módulo escolhido o cálculo segue, declarando a referência', async () => {
    projetoAtual = { ...PROJETO, equipamentos: { paineis: [], inversor: {} } }
    render(<EtapaDimensionamento />)
    premissasPadrao()
    expect(document.body.textContent).toContain('Potência do módulo')
    expect(document.body.textContent).toContain('550 W de referência')
    await waitFor(() => expect(calcularDimensionamento).toHaveBeenCalled())
  })

  // A intenção original do teste 5 — entrada obrigatória ausente bloqueia e diz
  // qual é — continua verificada, agora sobre o consumo, que é de fato exigido.
  // FV-COM-001: o consumo que dimensiona é o A ATENDER. Sem conta e sem valor
  // digitado, bloqueia e diz o que falta.
  it('5b · consumo ausente bloqueia e diz o que falta', async () => {
    projetoAtual = { ...PROJETO, fatura_extracao: {} }
    render(<EtapaDimensionamento />)
    premissasPadrao()
    expect(document.body.textContent).toContain('A conta não trouxe o consumo')
    expect(document.body.textContent).toContain('Faltam entradas obrigatórias: Consumo a atender')
    await esperar(600)
    expect(calcularDimensionamento).not.toHaveBeenCalled()
  })
})

describe('FV-UX-020 · o financeiro do motor é descartado', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    projetoAtual = PROJETO
    calcularDimensionamento.mockResolvedValue(RESPOSTA)
    salvarEtapa.mockResolvedValue(undefined)
  })

  it('6 · nenhum indicador financeiro do motor aparece na tela', async () => {
    render(<EtapaDimensionamento />)
    premissasPadrao()
    calcular()
    await screen.findByText('12.35 kWp')
    for (const proibido of ['3.1', '250000', '51870', '16794', '900000', '0.42']) {
      expect(document.body.textContent.includes(proibido), `exibiu \`${proibido}\``).toBe(false)
    }
    expect(document.body.textContent).toContain('contrato V1')
  })

  it('7 · nenhum indicador financeiro é gravado', async () => {
    render(<EtapaDimensionamento />)
    premissasPadrao()
    calcular()
    await screen.findByText('12.35 kWp')
    salvar()
    await waitFor(() => expect(salvarEtapa).toHaveBeenCalled())
    const d = enviado()
    for (const campo of ['payback_anos', 'vpl_r', 'tir_aa', 'custo_total_r',
      'economia_anual_r', 'economia_25anos_r']) {
      expect(d[campo], campo).toBeUndefined()
    }
  })

  it('8 · grava exatamente os campos técnicos do schema', async () => {
    render(<EtapaDimensionamento />)
    premissasPadrao()
    calcular()
    await screen.findByText('12.35 kWp')
    salvar()
    await waitFor(() => expect(salvarEtapa).toHaveBeenCalled())
    // 2026-11-30: além do dimensionamento, grava o HSP usado e a fonte dele.
    expect(salvarEtapa.mock.calls.map(([e]) => e)).toEqual(['dimensionamento', 'localizacao'])
    const loc = salvarEtapa.mock.calls.find(([e]) => e === 'localizacao')[1]
    expect([loc.irradiancia_kwh_kwp_dia, loc.fonte_irradiancia]).toEqual([5.42, 'manual'])
    expect(enviado()).toEqual({
      potencia_kwp: 12.35, geracao_mensal_kwh: 1646.5, geracao_anual_kwh: 19758,
      num_paineis: 23, area_total_m2: 77.28,
      // FV-ORC-000 D1: a eficiência usada (1 − perdas) e de onde veio.
      performance_ratio: 0.82, performance_ratio_origem: 'manual',
      metodo: 'automatico', calculado_em: '2026-08-17T10:00:00.000Z',
    })
  })

  it('9 · strings e inversores não são inventados', async () => {
    render(<EtapaDimensionamento />)
    premissasPadrao()
    calcular()
    await screen.findByText('12.35 kWp')
    salvar()
    await waitFor(() => expect(salvarEtapa).toHaveBeenCalled())
    expect(enviado().num_strings).toBeUndefined()
    expect(enviado().num_inversores).toBeUndefined()
  })

  it('10 · o que o motor não produz e já estava gravado não é apagado', async () => {
    projetoAtual = {
      ...PROJETO,
      dimensionamento: { num_strings: 3, num_inversores: 1, performance_ratio: 0.8, potencia_kwp: 9 },
    }
    render(<EtapaDimensionamento />)
    premissasPadrao()
    calcular()
    await screen.findByText('12.35 kWp')
    salvar()
    await waitFor(() => expect(salvarEtapa).toHaveBeenCalled())
    const d = enviado()
    expect(d.num_strings).toBe(3)
    expect(d.num_inversores).toBe(1)
    // FV-ORC-000 D1: a eficiência passou a ser produzida pelo cálculo — a do
    // cálculo novo substitui a antiga.
    expect(d.performance_ratio).toBe(0.82)
    expect(d.potencia_kwp).toBe(12.35)   // este, sim, foi recalculado
  })
})

describe('FV-UX-020 · leitura, proveniência e erros', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    projetoAtual = PROJETO
    calcularDimensionamento.mockResolvedValue(RESPOSTA)
    salvarEtapa.mockResolvedValue(undefined)
  })

  it('11 · o dimensionamento persistido é exibido no reload', () => {
    projetoAtual = {
      ...PROJETO,
      dimensionamento: { potencia_kwp: 12.35, geracao_anual_kwh: 19758, num_paineis: 23, num_strings: null },
    }
    render(<EtapaDimensionamento />)
    expect(document.body.textContent).toContain('19758 kWh')
    expect(document.body.textContent).toContain('12.35 kWp')
  })

  it('12 · a proveniência de cada entrada é declarada', () => {
    render(<EtapaDimensionamento />)
    expect(screen.getByTestId('consumo-conta').textContent).toBe('1500 kWh/mês')
    expect(document.body.textContent).toContain('Potência do módulo: 550 W (placa da opção)')
  })

  it('13 · as premissas efetivamente usadas voltam declaradas', async () => {
    render(<EtapaDimensionamento />)
    premissasPadrao()
    calcular()
    await screen.findByText('12.35 kWp')
    expect(document.body.textContent).toContain('HSP 5.42')
    expect(document.body.textContent).toContain('perdas 18%')
    expect(document.body.textContent).toContain('módulo de 550 W')
  })

  it('14 · erro do servidor é propagado sem reinterpretação', async () => {
    const e = new Error('consumo_mensal_kwh é obrigatório e deve ser > 0')
    e.codigo = 'INPUT_INVALIDO'
    calcularDimensionamento.mockRejectedValue(e)
    render(<EtapaDimensionamento />)
    premissasPadrao()
    calcular()
    const alerta = await screen.findByRole('alert')
    expect(alerta.textContent).toContain('INPUT_INVALIDO')
  })

  it('15 · erro ao salvar é propagado', async () => {
    const e = new Error('Projeto congelado — alteração de "dimensionamento" bloqueada.')
    e.codigo = 'PROJETO_CONGELADO'
    salvarEtapa.mockRejectedValue(e)
    render(<EtapaDimensionamento />)
    premissasPadrao()
    calcular()
    await screen.findByText('12.35 kWp')
    salvar()
    const alerta = await screen.findByRole('alert')
    expect(alerta.textContent).toContain('PROJETO_CONGELADO')
  })
})

describe('FV-UX-020 · nenhuma fórmula no cliente', () => {
  const ler = async (rel) => {
    const { readFileSync } = await import('node:fs')
    const path = await import('node:path')
    const { fileURLToPath } = await import('node:url')
    return readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), rel), 'utf8')
  }
  const semComentarios = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

  it('16 · nenhuma fórmula de dimensionamento nem financeira', async () => {
    const fonte = semComentarios(await ler('../paginas/etapas/EtapaDimensionamento.jsx'))
    for (const p of ['Math.pow', 'Math.ceil', 'Math.floor', 'Math.sqrt',
      'dimensionarFV', 'calcularPotenciaKwp', 'calcularGeracao', 'calcularVPL', 'calcularTIR',
      'calcularPayback', '@fortesolar/fv-shared', '* 30', '* 12', '/ 1000']) {
      expect(fonte.includes(p), `encontrou \`${p}\``).toBe(false)
    }
  })

  it('17 · nenhum default de premissa', async () => {
    const fonte = semComentarios(await ler('../paginas/etapas/EtapaDimensionamento.jsx'))
    for (const p of ['?? 18', '|| 18', '?? 10', '|| 10', '?? 5.0', '|| 5.0', '?? 5.55',
      '?? 550', '|| 550', '?? 0.8', "useState('18')", "useState('10')"]) {
      expect(fonte.includes(p), `encontrou \`${p}\``).toBe(false)
    }
    expect(fonte.includes("perdas_pct: ''")).toBe(true)
    expect(fonte.includes('margem_pct: String(FOLGA_SUGERIDA_PCT)')).toBe(true)
  })

  it('18 · nenhuma chamada HTTP direta e nenhuma cópia do agregado', async () => {
    const fonte = await ler('../paginas/etapas/EtapaDimensionamento.jsx')
    for (const p of ['fetch(', 'apiFetch', 'axios', 'createContext', 'localStorage', 'buscarProjeto']) {
      expect(fonte.includes(p), `encontrou \`${p}\``).toBe(false)
    }
    expect(fonte.includes('acoes.salvarEtapa')).toBe(true)
  })

  it('19 · o cliente da API usa a rota existente do motor', async () => {
    const api = await ler('../api/agregadosFvApi.js')
    expect(api.includes("'/api/dimensionamento/calcular'")).toBe(true)
    expect(api.includes('/api/dimensionamento/strings')).toBe(false)   // stringing é MPPT
  })
})

// ═══ FV-COM-001 · necessidade do cliente ════════════════════════════════════
describe('FV-COM-001 · consumo a atender', () => {
  const criarCotacao = vi.fn()
  beforeEach(() => {
    vi.clearAllMocks()
    projetoAtual = { ...PROJETO, fatura_extracao: { consumo_mensal_kwh: 400, valor_kwh: 1.05 } }
    calcularDimensionamento.mockResolvedValue(RESPOSTA)
    salvarEtapa.mockResolvedValue(undefined)
    criarCotacao.mockResolvedValue({ cotacao: { _id: 'c-nova' } })
    cotacoesAtual = { lista: [], acoes: { criar: criarCotacao } }
  })

  it('14 · nasce com o consumo da conta; o operador pede mais e o motor recebe o pedido', async () => {
    render(<EtapaDimensionamento />)
    expect(screen.getByLabelText('Consumo a atender').value).toBe('400')
    preencher('Consumo a atender', '1000')
    expect(screen.getByTestId('acrescimo-consumo').textContent).toBe('+150% em relação à conta.')
    premissasPadrao()
    calcular()
    await waitFor(() => expect(calcularDimensionamento).toHaveBeenCalled())
    expect(calcularDimensionamento.mock.calls[0][0].consumo_mensal_kwh).toBe(1000)
  })

  it('15 · salvar grava a necessidade como cotação (sem topologia: a_definir)', async () => {
    render(<EtapaDimensionamento />)
    preencher('Consumo a atender', '1000')
    premissasPadrao()
    calcular()
    await screen.findByText(/^Salvar necessidade/)
    salvar()
    await waitFor(() => expect(criarCotacao).toHaveBeenCalled())
    expect(criarCotacao.mock.calls[0][0]).toMatchObject({
      rotulo: 'Necessidade do cliente',
      tecnologia: 'a_definir',
      premissas: { consumo_kwh_mes: 1000, tarifa_kwh: 1.05, hsp_kwh_m2_dia: 5.42 },
      // 2026-12-01: a necessidade é do grupo — o servidor replica nas opções.
      necessidade_do_grupo: true,
    })
  })

  it('16 · necessidade já decidida reabre com o valor decidido e não duplica a cotação', async () => {
    cotacoesAtual = {
      lista: [{ _id: 'c1', createdAt: '2026-11-28T10:00:00Z',
        premissas: { consumo_kwh_mes: 1000, tarifa_kwh: 1.05, hsp_kwh_m2_dia: 5.42, performance_ratio: null, inflacao_energia_aa_pct: null } }],
      acoes: { criar: criarCotacao },
    }
    render(<EtapaDimensionamento />)
    expect(screen.getByLabelText('Consumo a atender').value).toBe('1000')
    premissasPadrao()
    calcular()
    await screen.findByText(/^Salvar necessidade/)
    salvar()
    await waitFor(() => expect(salvarEtapa).toHaveBeenCalled())
    expect(criarCotacao).not.toHaveBeenCalled()
  })
})
