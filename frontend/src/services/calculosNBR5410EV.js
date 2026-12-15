// Cálculos segundo NBR 5410 para instalações de carregadores EV

/**
 * Calcula todos os parâmetros elétricos de uma instalação EV.
 *
 * SELEÇÃO DO DISJUNTOR (NBR 5410 — Ib ≤ In ≤ Iz):
 *  - Prioridade 1: corrente_nominal_a (informada pelo fabricante no catálogo)
 *  - Prioridade 2: corrente_projeto_a (calculada pela potência quando catálogo
 *                  não informa corrente_entrada_a)
 *  - Critério: menor valor comercial normalizado >= Ib, com folga MÍNIMA de 5%
 *    (se o disjuntor imediatamente acima de Ib tiver menos de 5% de margem —
 *    ex.: carregador de 32A caindo num disjuntor de exatos 32A —, usa-se o
 *    próximo valor comercial, para evitar desarme por uso contínuo).
 *  - O fator 125% (carga contínua) aplica-se EXCLUSIVAMENTE ao dimensionamento
 *    dos condutores (Iz), nunca à seleção do disjuntor.
 *
 * CONDUTORES:
 *  A bitola é selecionada para suportar In × 1,25 (carga contínua) corrigida
 *  por temperatura. A queda de tensão é verificada sobre corrente_projeto_a.
 */
export function calcularParametrosNBR5410({
  potencia_kw,
  tensao_entrada_v,
  numero_fases,
  comprimento_cabo_m,
  tipo_carregador,
  corrente_nominal_a,   // corrente do fabricante (catálogo) — prioridade para disjuntor
  incluir_mob_box = false,
  tipo_conector,
}) {
  const potencia_w = potencia_kw * 1000

  // BUG-017: corrente de PROJETO (Ib) = corrente nominal do CATÁLOGO quando informada
  // (é a corrente real de entrada AC do carregador). Só quando ausente derivamos da
  // potência: Ib = P / (V · √3(tri) · fp). Antes usava-se sempre P/(V·fp0,95), o que
  // inflava a corrente ACIMA da nominal do catálogo → corrente_projeto > disjuntor.
  const fator_potencia = 0.95
  const fator_raiz3 = Number(numero_fases) === 3 ? Math.sqrt(3) : 1
  const corrente_calculada_a = potencia_w / (tensao_entrada_v * fator_raiz3 * fator_potencia)
  const corrente_projeto_a = corrente_nominal_a ? Number(corrente_nominal_a) : corrente_calculada_a

  // In_cabo: corrente de dimensionamento dos condutores
  // NBR 5410 9.5.1.1 — carga contínua (>3h): fator 1,25
  const fator_carga_continua = 1.25
  const corrente_maxima_a = corrente_projeto_a * fator_carga_continua

  // Tabela de bitolas — cobre 70°C, instalação em eletroduto (NBR 5410 Tab.36)
  const tabelaCobre = [
    { bitola: 1.5,  capacidade_a: 15.5 },
    { bitola: 2.5,  capacidade_a: 21   },
    { bitola: 4,    capacidade_a: 28   },
    { bitola: 6,    capacidade_a: 36   },
    { bitola: 10,   capacidade_a: 50   },
    { bitola: 16,   capacidade_a: 68   },
    { bitola: 25,   capacidade_a: 89   },
    { bitola: 35,   capacidade_a: 110  },
    { bitola: 50,   capacidade_a: 134  },
    { bitola: 70,   capacidade_a: 171  },
    { bitola: 95,   capacidade_a: 207  },
    { bitola: 120,  capacidade_a: 239  },
    { bitola: 150,  capacidade_a: 272  },
    { bitola: 185,  capacidade_a: 309  },
    { bitola: 240,  capacidade_a: 360  },
  ]

  // Fator de correção de temperatura k1 para 40 °C ambiente, isolação PVC
  // (NBR 5410 Tab. 40): 0,87. Garagem/abrigo no Nordeste chega a 40 °C.
  const fator_temperatura = 0.87
  const corrente_corrigida_a = corrente_maxima_a / fator_temperatura

  // Iz >= corrente_corrigida_a: seleciona bitola mínima adequada
  let bitola_cabo_mm2 = 2.5
  for (const cabo of tabelaCobre) {
    if (cabo.capacidade_a >= corrente_corrigida_a) {
      bitola_cabo_mm2 = cabo.bitola
      break
    }
  }

  // Verificação da queda de tensão: ΔU = k_f · ρ · L · Ib / S
  // k_f = 2 (monofásico: ida e volta) ou √3 (trifásico); ρ do cobre na temperatura
  // máxima do condutor PVC 70 °C = 0,0206 Ω·mm²/m. Limite de PROJETO 3% — mais
  // restritivo que o máximo da NBR 5410 (4% no circuito terminal, 6.2.7).
  const resistividade = 0.0206
  const fator_circuito = Number(numero_fases) === 3 ? Math.sqrt(3) : 2
  const quedaV = (S) => (fator_circuito * resistividade * comprimento_cabo_m * corrente_projeto_a) / S
  let queda_tensao_v = quedaV(bitola_cabo_mm2)
  let queda_tensao_pct = (queda_tensao_v / tensao_entrada_v) * 100

  // Se queda > 3%, aumentar bitola até atender o limite (só sobe seção)
  if (queda_tensao_pct > 3) {
    for (const cabo of tabelaCobre) {
      if (cabo.bitola > bitola_cabo_mm2 && (quedaV(cabo.bitola) / tensao_entrada_v) * 100 <= 3) {
        bitola_cabo_mm2 = cabo.bitola
        queda_tensao_v = quedaV(bitola_cabo_mm2)
        queda_tensao_pct = (queda_tensao_v / tensao_entrada_v) * 100
        break
      }
    }
  }

  // ── SELEÇÃO DO DISJUNTOR ─────────────────────────────────────────────────
  // Ib = corrente de projeto (= nominal do catálogo, ou calculada).
  // Critério: menor disjuntor comercial >= Ib (NBR 5410: Ib ≤ In ≤ Iz), com
  // folga mínima de 5% — um disjuntor igual (ou quase igual) a Ib pode desarmar
  // em uso contínuo (ex.: carregador de 32A caindo exatamente num disjuntor de
  // 32A = 0% de folga); nesse caso usa-se o próximo valor comercial da série.
  const Ib = corrente_projeto_a
  const disjuntores_normalizados = [6, 10, 13, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160, 200]
  const MARGEM_MINIMA_DISJUNTOR = 0.05
  let idx_disjuntor = disjuntores_normalizados.length - 1
  for (let i = 0; i < disjuntores_normalizados.length; i++) {
    if (disjuntores_normalizados[i] >= Ib) { idx_disjuntor = i; break }
  }
  if (
    (disjuntores_normalizados[idx_disjuntor] - Ib) / Ib < MARGEM_MINIMA_DISJUNTOR &&
    idx_disjuntor < disjuntores_normalizados.length - 1
  ) {
    idx_disjuntor += 1
  }
  const disjuntor_a = disjuntores_normalizados[idx_disjuntor]

  // Capacidade do cabo selecionado (Iz) para verificação Ib ≤ In ≤ Iz
  // Carga contínua (EV): o cabo nunca fica abaixo do disjuntor (In ≤ Iz). Só sobe seção.
  for (const cabo of tabelaCobre) {
    if (cabo.bitola > bitola_cabo_mm2 && (tabelaCobre.find(x => x.bitola === bitola_cabo_mm2)?.capacidade_a || 0) < disjuntor_a) {
      bitola_cabo_mm2 = cabo.bitola
      queda_tensao_v = quedaV(bitola_cabo_mm2)
      queda_tensao_pct = (queda_tensao_v / tensao_entrada_v) * 100
    }
  }
  const capacidade_cabo_a = tabelaCobre.find(c => c.bitola === bitola_cabo_mm2)?.capacidade_a || 0

  // DR: 30 mA para todos os circuitos EV (NBR 5410 obrigatório — áreas úmidas/externas)
  const dr_ma = 30


  // Tempo de seccionamento automático
  // NBR 5410 Tab. 25 (TN): tempo pela tensão fase-neutro U0, não pela tensão de linha.
  const U0 = Number(numero_fases) === 3 ? Number(tensao_entrada_v) / Math.sqrt(3) : Number(tensao_entrada_v)
  const tempo_seccionamento_s = U0 <= 127 ? 0.8 : U0 <= 220 ? 0.4 : U0 <= 380 ? 0.2 : 0.1

  // DPS classe II: Uc ≥ 1,1 · U0 (NBR 5410 6.3.5). 275 V atende U0 até 250 V
  // (127/220 e 220/380 V); 420 V só quando a fase-neutro passa disso.
  const dps_kv = 1.1 * U0 <= 275 ? 275 : 420

  return {
    corrente_projeto_a:  parseFloat(corrente_projeto_a.toFixed(2)),
    corrente_maxima_a:   parseFloat(corrente_maxima_a.toFixed(2)),
    Ib_disjuntor:        parseFloat(Ib.toFixed(2)),
    bitola_cabo_mm2,
    capacidade_cabo_a,
    disjuntor_a,
    dr_ma,
    dps_kv,
    dps_capacidade_a:    Math.round(Ib + 20),   // BUG-017: completa o calc (evita recálculo no GET)
    queda_tensao_pct:    parseFloat(queda_tensao_pct.toFixed(2)),
    tempo_seccionamento_s,
    materiais: gerarListaMateriais({ potencia_kw, tipo_carregador, numero_fases, bitola_mm2: bitola_cabo_mm2, disjuntor_a, dr_ma, dps_kv, comprimento_m: comprimento_cabo_m, incluir_mob_box, tipo_conector }),
  }
}

// EV-BUGFIX-02: delegado para o helper puro em utils/bomMateriaisEV.js
import { gerarBOM as _gerarBOM } from '../utils/bomMateriaisEV'

function gerarListaMateriais(args) {
  return _gerarBOM(args)
}

// Validar se a instalação atende NBR 5410
export function validarNBR5410(calculos) {
  const erros = []
  const avisos = []

  if (calculos.queda_tensao_pct > 3) {
    erros.push(`Queda de tensão (${calculos.queda_tensao_pct}%) excede o limite de projeto de 3% (NBR 5410: máx. 4% no circuito terminal)`)
  }

  if (calculos.tempo_seccionamento_s > 0.5) {
    avisos.push(`Tempo de seccionamento (${calculos.tempo_seccionamento_s}s) próximo ao limite`)
  }

  // Verificação Ib ≤ In ≤ Iz
  if (calculos.disjuntor_a > calculos.capacidade_cabo_a) {
    erros.push(`Disjuntor (${calculos.disjuntor_a}A) excede capacidade do cabo (${calculos.capacidade_cabo_a}A) — violação NBR 5410 In ≤ Iz`)
  }

  return { valido: erros.length === 0, erros, avisos }
}
