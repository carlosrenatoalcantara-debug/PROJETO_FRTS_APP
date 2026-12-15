/**
 * Cálculos e validações para Carregadores de Veículos Elétricos
 * Conforme ABNT NBR 17019:2022, NBR 5410:2004, NBR IEC 61851-1:2021
 * E requisitos do Corpo de Bombeiros do RN (RT-05-2025)
 */

const MODOS_OPERACAO = {
  1: {
    nome: 'Recarga Normal (Residencial)',
    descricao: 'Tomada convencional, proteção no quadro',
    tensao: '230V monofásico',
    corrente_max: 16,
    tipo_conector: 'Tomada convencional',
    aplicacao: 'Residências, carga lenta (6-8h)',
  },
  2: {
    nome: 'Recarga Portátil',
    descricao: 'Dispositivo de proteção portátil (CPSE)',
    tensao: '230V ou 400V',
    corrente_max: 32,
    tipo_conector: 'Conector específico com CPSE',
    aplicacao: 'Soluções temporárias ou emergenciais',
  },
  3: {
    nome: 'Recarga Dedicada com Wall Box',
    descricao: 'Wall box com comunicação bidirecional',
    tensao: '230V ou 400V (trifásico)',
    corrente_max: 32,
    tipo_conector: 'IEC 62196-2 (Type 2)',
    aplicacao: 'Garagens, estacionamentos, condomínios (6-8h)',
  },
  4: {
    nome: 'Recarga Rápida DC',
    descricao: 'Carregador DC com conversão AC/DC',
    tensao: '400V a 920V DC',
    corrente_max: 350,
    tipo_conector: 'CCS (Combined Charging System) ou CHAdeMO',
    aplicacao: 'Estações públicas de recarga rápida (20-30min)',
  },
}

/**
 * Valida e retorna informações do DR (Dispositivo de Proteção Diferencial)
 * Conforme NBR IEC 61851-1:2021
 * Obrigatório: 30mA máximo
 *
 * @returns {object} { corrente_fuga_max_ma, tipo_recomendado, norma }
 */
function obterEspecificacaoDRNBREIEC618511() {
  return {
    corrente_fuga_max_ma: 30,
    tipo_recomendado: 'Tipo A',
    tipos_disponiveis: ['Tipo A', 'Tipo B'],
    descricao:
      'Dispositivo de Proteção Diferencial Residual (DR) obrigatório para carregadores EV',
    norma: 'NBR IEC 61851-1:2021',
    observacao:
      'Tipo A (com detecção de CC 6 mA no carregador ou RDC-DD) obrigatório em recarga Modo 3 e 4 (Corpo de Bombeiros RN, RT-05-2025). Tipo B quando o fabricante exigir. Tipo AC não é aceito.',
  }
}

/**
 * Retorna informações sobre o modo de operação do carregador
 * Conforme NBR IEC 61851-1:2021
 *
 * @param {number} modo - Modo de operação (1, 2, 3 ou 4)
 * @returns {object} Especificações do modo
 */
function obterModoOperacao(modo) {
  return {
    ...MODOS_OPERACAO[modo],
    modo,
    norma: 'NBR IEC 61851-1:2021',
  }
}

/**
 * Retorna especificações do conector conforme NBR IEC 62196
 *
 * @param {string} tipo_conector - Tipo de conector (Type2, Tesla, CCS, CHAdeMO)
 * @returns {object} Especificações do conector
 */
function obterEspecificacaoConector(tipo_conector) {
  const conectores = {
    'IEC 62196-2 (Type 2)': {
      nome: 'IEC 62196-2 (Mennekes Type 2)',
      corrente_max_a: 32,
      tensao_max_v: 400,
      fase: 'Monofásico ou Trifásico',
      uso: 'Padrão europeu para Modo 3',
      norma: 'ABNT NBR IEC 62196-2:2021',
    },
    'Tesla Supercharger': {
      nome: 'Tesla Proprietary Connector',
      corrente_max_a: 250,
      tensao_max_v: 920,
      fase: 'DC (Modo 4)',
      uso: 'Recarga rápida DC exclusiva Tesla',
      norma: 'Especificação proprietária',
    },
    'CCS (Combined Charging System)': {
      nome: 'CCS Combo 2',
      corrente_max_a: 350,
      tensao_max_v: 920,
      fase: 'AC (Modo 3) + DC (Modo 4)',
      uso: 'Padrão internacional para AC+DC',
      norma: 'ABNT NBR IEC 62196-3:2021',
    },
    'CHAdeMO': {
      nome: 'CHAdeMO (CHArge de MOve)',
      corrente_max_a: 350,
      tensao_max_v: 500,
      fase: 'DC (Modo 4)',
      uso: 'Padrão asiático para recarga rápida',
      norma: 'ABNT NBR IEC 62196-3:2021',
    },
  }

  return conectores[tipo_conector] || conectores['IEC 62196-2 (Type 2)']
}

/**
 * Resistência de aterramento — 2026-12-15.
 * Referência ABNT: NBR 5419-3 recomenda ≈ 10 Ω para o eletrodo de aterramento;
 * a NBR 5410 exige o seccionamento automático (no TT: RA × IΔn ≤ 50 V), que um
 * DR de 30 mA atende com folga em 10 Ω. Projeto: ≤ 10 Ω (preferível < 5 Ω).
 *
 * @param {number} resistencia_medida_ohms - Resistência medida em Ohms
 * @returns {object} { resistencia_medida, max_permitida, conforme, recomendacao }
 */
function validarAteramentoNBR5410(resistencia_medida_ohms) {
  const max_permitida = 10
  const recomendada = 5

  return {
    resistencia_medida: resistencia_medida_ohms,
    max_permitida,
    recomendada,
    conforme: resistencia_medida_ohms <= max_permitida,
    conforme_recomendado: resistencia_medida_ohms <= recomendada,
    status:
      resistencia_medida_ohms <= recomendada
        ? '✓ Excelente'
        : resistencia_medida_ohms <= max_permitida
          ? '⚠ Aceitável (considere melhorar)'
          : '✗ Não conforme (aumentar eletrodos)',
    unidade: 'Ω',
    norma: 'ABNT NBR 5419-3 (≈ 10 Ω) e NBR 5410 (seccionamento automático)',
  }
}

/**
 * Gera checklist completo de conformidade com normas
 *
 * @param {object} dados_projeto - Dados do projeto EV
 * @returns {object} Checklist de conformidade
 */
function gerarChecklistConformidadeNormas(dados_projeto) {
  return {
    normas_aplicadas: [
      'ABNT NBR 17019:2022',
      'ABNT NBR 5410:2004',
      'ABNT NBR IEC 61851-1:2021',
      'ABNT NBR IEC 62196-1/2/3:2021',
      'ABNT NBR 5419:2026 (se SPDA)',
      'Corpo de Bombeiros RN - RT-05-2025 (Requisitos regionais)',
    ],
    checklist: {
      informacoes_gerais: {
        'Modo de operação definido': !!dados_projeto.modo_operacao,
        'Tensão de alimentação especificada': !!dados_projeto.tensao_sistema,
        'Potência do carregador definida': !!dados_projeto.carregadores?.[0]?.potencia_kw,
        'Comprimento da instalação informado': !!dados_projeto.comprimento_cabo_m,
      },
      calculos_dimensionamento: {
        'Corrente de projeto calculada (NBR 5410)': !!dados_projeto.calculos_nbr?.corrente_projeto_a,
        'Bitola do condutor definida (NBR 5410)': !!dados_projeto.calculos_nbr?.bitola_cabo_mm2,
        // Sem valor calculado não é "verificada" (antes `|| 0` contava como conforme).
        'Queda de tensão verificada (máx 3%)': Number.isFinite(Number(dados_projeto.calculos_nbr?.queda_tensao_pct))
          && dados_projeto.calculos_nbr?.queda_tensao_pct !== null && Number(dados_projeto.calculos_nbr.queda_tensao_pct) <= 3,
        'Disjuntor dimensionado (NBR 5410)': !!dados_projeto.calculos_nbr?.disjuntor_a,
      },
      protecoes: {
        'DR 30mA especificado (NBR IEC 61851-1)': dados_projeto.calculos_nbr?.dr_ma === 30,
        // Sem medição informada não está conforme (antes `|| 0` dava 0 Ω = conforme).
        'Aterramento ≤ 10 Ω (NBR 5419-3; NBR 5410 seccionamento automático)': Number(dados_projeto.resistencia_aterramento_ohms) > 0
          && Number(dados_projeto.resistencia_aterramento_ohms) <= 10,
        'Tipo de conector definido (NBR IEC 62196)': !!dados_projeto.tipo_conector,
        'SPDA especificado (se ao ar livre)': !dados_projeto.conformidade_norms?.spda_necessario || !!dados_projeto.conformidade_norms?.spda_necessario === false,
      },
      seguranca: {
        'Sinalização de segurança planejada': true, // TODO: Adicionar campo
        'Acesso restrito/seguro': true, // TODO: Adicionar campo
        'ART registrada': true, // TODO: Adicionar campo
        'Manual de operação disponível': true, // TODO: Adicionar campo
      },
    },
  }
}

/**
 * Determina o modo de operação recomendado baseado no tipo de carregador
 * Conforme NBR IEC 61851-1:2021
 *
 * @param {string} tipo_carregador - Tipo: AC_Mono, AC_Tri, DC
 * @param {number} potencia_kw - Potência em kW (opcional)
 * @returns {number} Modo (1, 2, 3 ou 4)
 */
export function determinarModoOperacao(tipo_carregador, potencia_kw = 0) {
  if (tipo_carregador === 'DC' || potencia_kw > 50) {
    return 4 // Modo 4: Recarga Rápida DC
  }
  if (tipo_carregador === 'AC_Tri' && potencia_kw > 11) {
    return 3 // Modo 3: Recarga Dedicada com Wall Box (Trifásico)
  }
  if (tipo_carregador === 'AC_Tri' || (tipo_carregador === 'AC_Mono' && potencia_kw > 7)) {
    return 3 // Modo 3: Recarga Dedicada com Wall Box
  }
  return 1 // Modo 1: Recarga Normal (padrão)
}

/**
 * Executa cálculos completos para um projeto EV
 * Retorna objeto com todos os cálculos e validações conforme normas
 *
 * @param {object} dados - Dados do projeto com potencia_kw, tensao_v, comprimento_m, resistencia_ohms
 * @returns {object} Objeto com cálculos_nbr e conformidade_norms
 */
// BUG-017: tabela de condutores (Cu 70°C, eletroduto — NBR 5410 Tab.36) IDÊNTICA ao
// motor do frontend (services/calculosNBR5410EV.js). Fonte de valores única entre os motores.
const TABELA_COBRE_NBR = [
  { bitola: 1.5, capacidade_a: 15.5 }, { bitola: 2.5, capacidade_a: 21 }, { bitola: 4, capacidade_a: 28 },
  { bitola: 6, capacidade_a: 36 }, { bitola: 10, capacidade_a: 50 }, { bitola: 16, capacidade_a: 68 },
  { bitola: 25, capacidade_a: 89 }, { bitola: 35, capacidade_a: 110 }, { bitola: 50, capacidade_a: 134 },
  { bitola: 70, capacidade_a: 171 }, { bitola: 95, capacidade_a: 207 }, { bitola: 120, capacidade_a: 239 },
]
const DISJUNTORES_NBR = [6, 10, 13, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160, 200]

/**
 * Dados que o cálculo de UM carregador teve de presumir por falta de informação.
 * Não bloqueia o cálculo (projetos existentes continuam funcionando), mas o memorial
 * passa a listar o que precisa ser confirmado antes da execução.
 */
function dadosPresumidosCarregador(carregador = {}, dados = {}) {
  const presumidos = []
  if (!Number(carregador.corrente_entrada_a)) {
    presumidos.push(Number(carregador.potencia_kw)
      ? 'corrente de entrada estimada pela potência com fp = 0,95 (informar a corrente do datasheet)'
      : 'potência presumida em 7 kW e corrente estimada com fp = 0,95 (informar o datasheet)')
  }
  if (!Number(carregador.tensao_entrada_v) && !Number(dados.tensao_sistema)) presumidos.push('tensão presumida em 220 V')
  if (!Number(carregador.numero_fases)) presumidos.push('número de fases deduzido pelo tipo do carregador')
  if (!Number(dados.comprimento_cabo_m)) presumidos.push('comprimento do circuito presumido em 30 m')
  return presumidos
}

/**
 * Projeto com mais de um ponto de recarga: cada ponto tem circuito dedicado
 * (NBR 17019) e o alimentador do quadro soma as correntes por fase, com fator de
 * demanda 1. Sem a distribuição das fases informada, todos os monofásicos são
 * somados na mesma fase (soma conservadora).
 */
function calcularCircuitosEAlimentador(dados) {
  const pontos = []
  dados.carregadores.forEach((c, i) => {
    const qtd = Math.max(1, Math.floor(Number(c?.quantidade) || 1))
    for (let k = 0; k < qtd; k++) pontos.push({ carregador: c, indice: i })
  })
  const circuitos = pontos.map((p, n) => {
    const r = calcularCircuitoEV(p.carregador, dados)
    return {
      ponto: n + 1,
      carregador: [p.carregador?.marca, p.carregador?.modelo].filter(Boolean).join(' ') || `Carregador ${p.indice + 1}`,
      numero_fases: r.numero_fases,
      corrente_projeto_a: r.calculos_nbr.corrente_projeto_a,
      disjuntor_a: r.calculos_nbr.disjuntor_a,
      bitola_cabo_mm2: r.calculos_nbr.bitola_cabo_mm2,
      queda_tensao_pct: r.calculos_nbr.queda_tensao_pct,
      dr_ma: r.calculos_nbr.dr_ma,
      conforme: r.conformidade_norms.conforme,
    }
  })
  if (circuitos.length < 2) return { circuitos, alimentador: null }

  const porFase = { L1: 0, L2: 0, L3: 0 }
  for (const c of circuitos) {
    if (c.numero_fases === 3) { porFase.L1 += c.corrente_projeto_a; porFase.L2 += c.corrente_projeto_a; porFase.L3 += c.corrente_projeto_a }
    else porFase.L1 += c.corrente_projeto_a
  }
  const corrente = Math.max(porFase.L1, porFase.L2, porFase.L3)
  const usaTresFases = circuitos.some(c => c.numero_fases === 3)
  const sel = selecionarProtecaoECabo(corrente)
  return {
    circuitos,
    alimentador: {
      corrente_por_fase_a: {
        L1: +porFase.L1.toFixed(2), L2: +porFase.L2.toFixed(2), L3: +porFase.L3.toFixed(2),
      },
      corrente_projeto_a: +corrente.toFixed(2),
      fator_demanda: 1,
      disjuntor_a: sel.disjuntor_a,
      bitola_cabo_mm2: sel.bitola_cabo_mm2,
      numero_fases: usaTresFases ? 3 : 1,
      queda_tensao: 'nao_avaliada',
      observacao: 'Fases dos monofásicos não informadas: correntes somadas na mesma fase (critério conservador). '
        + 'Comprimento do alimentador não informado: queda de tensão não avaliada.',
    },
  }
}

/** Disjuntor (margem de 5%) e cabo (1,25 · Ib / 0,87, nunca abaixo do disjuntor) para uma corrente. */
function selecionarProtecaoECabo(Ib) {
  const corrigida = (Ib * 1.25) / 0.87
  let bitola = TABELA_COBRE_NBR.find(c => c.capacidade_a >= corrigida)?.bitola ?? null
  let idx = DISJUNTORES_NBR.findIndex(d => d >= Ib)
  if (idx === -1) return { disjuntor_a: null, bitola_cabo_mm2: null }
  if ((DISJUNTORES_NBR[idx] - Ib) / Ib < 0.05 && idx < DISJUNTORES_NBR.length - 1) idx += 1
  const disjuntor_a = DISJUNTORES_NBR[idx]
  if (bitola === null) return { disjuntor_a, bitola_cabo_mm2: null }
  const cabo = TABELA_COBRE_NBR.find(c => c.bitola >= bitola && c.capacidade_a >= disjuntor_a)
  return { disjuntor_a, bitola_cabo_mm2: cabo ? cabo.bitola : null }
}

export function executarCalculosProjetoEV(dados) {
  if (!dados.carregadores || dados.carregadores.length === 0) {
    return { erro: 'Nenhum carregador definido' }
  }

  // O resultado principal continua sendo o do PRIMEIRO carregador (compatível com a
  // tela, o PDF e os projetos salvos). Os demais pontos e o alimentador vêm à parte.
  const principal = calcularCircuitoEV(dados.carregadores[0], dados)
  const { circuitos, alimentador } = calcularCircuitosEAlimentador(dados)
  const dados_presumidos = [...new Set(dados.carregadores.flatMap(c => dadosPresumidosCarregador(c, dados)))]
  const avisos = []
  if (circuitos.length > 1) {
    avisos.push(`Projeto com ${circuitos.length} pontos de recarga: cada ponto exige circuito dedicado com disjuntor e DR próprios (NBR 17019).`)
  }
  for (const d of dados_presumidos) avisos.push(`Dado presumido: ${d}.`)
  const { numero_fases: _nf, ...resultado } = principal
  return { ...resultado, circuitos, alimentador, dados_presumidos, avisos }
}

function calcularCircuitoEV(carregador, dados) {
  const potencia_kw = carregador.potencia_kw || 7
  // BUG-017: MESMOS inputs e MESMA metodologia do motor do frontend (elimina divergência).
  const tensao_v = carregador.tensao_entrada_v || dados.tensao_sistema || 220
  const numero_fases = Number(carregador.numero_fases) || (String(carregador.tipo || '').includes('Tri') ? 3 : 1)
  const comprimento_m = dados.comprimento_cabo_m || 30
  const resistencia_ohms = dados.resistencia_aterramento_ohms

  // Ib (corrente de projeto) = nominal do CATÁLOGO, ou P/(V·√3(tri)·fp). Nunca inflada por
  // arredondamento comercial nem por fator de segurança (o 1,25 é SÓ para o condutor).
  const fator_potencia = 0.95
  const fator_raiz3 = numero_fases === 3 ? Math.sqrt(3) : 1
  const corrente_calculada = (potencia_kw * 1000) / (tensao_v * fator_raiz3 * fator_potencia)
  const Ib = carregador.corrente_entrada_a ? Number(carregador.corrente_entrada_a) : corrente_calculada
  const corrente_projeto_a = parseFloat(Ib.toFixed(2))

  // Condutor: Iz ≥ Ib·1,25 (folga para carga contínua) corrigido por temperatura:
  // k1 = 0,87 para 40 °C ambiente, PVC (NBR 5410 Tab. 40). MESMO fator do frontend.
  const FATOR_TEMPERATURA_40C = 0.87
  const corrente_maxima_a = Ib * 1.25
  const corrente_corrigida = corrente_maxima_a / FATOR_TEMPERATURA_40C
  let bitola_cabo_mm2 = 2.5
  for (const c of TABELA_COBRE_NBR) { if (c.capacidade_a >= corrente_corrigida) { bitola_cabo_mm2 = c.bitola; break } }

  // Queda de tensão: ΔU = k_f · ρ · L · Ib / S, k_f = 2 (mono) ou √3 (tri), ρ Cu PVC 70 °C
  // = 0,0206 Ω·mm²/m. Limite de PROJETO 3% (NBR 5410: máx. 4% no terminal). MESMA fórmula do frontend.
  const resistividade = 0.0206
  const fator_circuito = numero_fases === 3 ? Math.sqrt(3) : 2
  const quedaPct = (S) => ((fator_circuito * resistividade * comprimento_m * Ib) / S / tensao_v) * 100
  let queda_tensao_pct = quedaPct(bitola_cabo_mm2)
  if (queda_tensao_pct > 3) {
    for (const c of TABELA_COBRE_NBR) { if (c.bitola > bitola_cabo_mm2 && quedaPct(c.bitola) <= 3) { bitola_cabo_mm2 = c.bitola; queda_tensao_pct = quedaPct(c.bitola); break } }
  }

  // Disjuntor: menor comercial ≥ Ib (Ib ≤ In ≤ Iz), com folga mínima de 5% —
  // um disjuntor igual (ou quase igual) a Ib pode desarmar em uso contínuo
  // (ex.: carregador de 32A caindo exatamente num disjuntor de 32A = 0% de
  // folga); nesse caso usa-se o próximo valor comercial da série. MESMA
  // metodologia do frontend (calculosNBR5410EV.js).
  const MARGEM_MINIMA_DISJUNTOR = 0.05
  let idx_disjuntor = DISJUNTORES_NBR.length - 1
  for (let i = 0; i < DISJUNTORES_NBR.length; i++) { if (DISJUNTORES_NBR[i] >= Ib) { idx_disjuntor = i; break } }
  if ((DISJUNTORES_NBR[idx_disjuntor] - Ib) / Ib < MARGEM_MINIMA_DISJUNTOR && idx_disjuntor < DISJUNTORES_NBR.length - 1) {
    idx_disjuntor += 1
  }
  const disjuntor_a = DISJUNTORES_NBR[idx_disjuntor]
  // Carga contínua (EV): o cabo nunca fica abaixo do disjuntor (In ≤ Iz). Só sobe seção.
  for (const c of TABELA_COBRE_NBR) {
    if (c.bitola > bitola_cabo_mm2 && (TABELA_COBRE_NBR.find(x => x.bitola === bitola_cabo_mm2)?.capacidade_a || 0) < disjuntor_a) {
      bitola_cabo_mm2 = c.bitola
      queda_tensao_pct = quedaPct(c.bitola)
    }
  }
  const capacidade_cabo_a = TABELA_COBRE_NBR.find(c => c.bitola === bitola_cabo_mm2)?.capacidade_a || 0

  const dr_data = obterEspecificacaoDRNBREIEC618511()
  const dr_ma = dr_data.corrente_fuga_max_ma
  const dps_capacidade_a = Math.round(Ib + 20)
  // NBR 5410 Tab. 25 (TN): tempo pela tensão fase-neutro U0, não pela tensão de linha.
  const U0 = numero_fases === 3 ? tensao_v / Math.sqrt(3) : tensao_v
  let tempo_seccionamento_s = U0 <= 127 ? 0.8 : U0 <= 220 ? 0.4 : U0 <= 380 ? 0.2 : 0.1
  // DPS classe II: Uc ≥ 1,1 · U0 (NBR 5410 6.3.5) — MESMA regra do frontend.
  const dps_kv = 1.1 * U0 <= 275 ? 275 : 420

  const aterramento_data = resistencia_ohms ? validarAteramentoNBR5410(resistencia_ohms) : null
  const conformidade = {
    corrente_ok: true,
    bitola_ok: queda_tensao_pct <= 3,
    queda_tensao_ok: queda_tensao_pct <= 3,
    disjuntor_ok: disjuntor_a <= capacidade_cabo_a,   // In ≤ Iz
    dr_ok: dr_ma <= 30,
    aterramento_ok: aterramento_data ? aterramento_data.conforme : null,
    spda_necessario: false,
    conforme: queda_tensao_pct <= 3 && disjuntor_a <= capacidade_cabo_a && (!aterramento_data || aterramento_data.conforme),
  }

  return {
    numero_fases,
    calculos_nbr: {
      corrente_projeto_a,
      corrente_maxima_a: parseFloat(corrente_maxima_a.toFixed(2)),
      bitola_cabo_mm2,
      disjuntor_a,
      dr_ma,
      dps_kv,
      dps_capacidade_a,
      tempo_seccionamento_s,
      queda_tensao_pct: parseFloat(queda_tensao_pct.toFixed(2)),
    },
    conformidade_norms: conformidade,
    detalhes: {
      corrente: { corrente_calculada: parseFloat(corrente_calculada.toFixed(2)), Ib: corrente_projeto_a, norma: 'NBR 5410:2004' },
      bitola: { bitola_mm2: bitola_cabo_mm2, capacidade_cabo_a, queda_tensao_real: parseFloat(queda_tensao_pct.toFixed(2)) },
      disjuntor: { disjuntor_a, norma: 'NBR 5410:2004' },
      dr: dr_data,
      aterramento: aterramento_data,
    },
  }
}

export {
  obterEspecificacaoDRNBREIEC618511,
  obterModoOperacao,
  obterEspecificacaoConector,
  validarAteramentoNBR5410,
  gerarChecklistConformidadeNormas,
  MODOS_OPERACAO,
}
