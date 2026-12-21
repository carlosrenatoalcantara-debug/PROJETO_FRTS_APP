/**
 * 🔌 Motor de Compatibilidade Elétrica FV (string-based)
 *
 * Funções puras, sem dependência de banco. Recebe specs de módulo e inversor e
 * calcula:
 *   - quantidade ideal de módulos
 *   - configuração de strings (série × paralelo)
 *   - validação elétrica (Voc, Isc, faixa MPPT, potência)
 *   - sugestão de acessórios (DPS, disjuntores, bitola, conectores)
 *
 * Referências:
 *  - NBR 5410:2004 — instalações elétricas baixa tensão
 *  - NBR 16690:2019 — instalações fotovoltaicas
 *  - NBR 16612:2020 — cabos solares (CC)
 *  - IEC 60269 — fusíveis CC
 */

import { lerInversor, paraDimensionamento } from '../equipamentos/inversores/index.js'
import { lerModulo } from '../equipamentos/modulos/index.js'
import { valorCampo } from '@fortesolar/fv-shared/inversores/dicionario'
import { caboSolarCC, fusivelDeString, calcularTemperaturas, coefParaFracao } from '@fortesolar/fv-shared/engenharia/normativa'
import { correnteMinimaCondutorCC, CIRCUITO_CC } from '@fortesolar/fv-shared/engenharia/condutor-cc'
import { protecaoCoordenada } from '@fortesolar/fv-shared/engenharia/corrente-micro'

// ─── Constantes elétricas e de segurança ─────────────────────────────────────
// Fator FIXO só quando a ficha não declara o coeficiente de Voc (2026-12-15):
// conservador (equivale a Tmín ≈ −28 °C com −0,28 %/°C) e sempre com aviso.
// Com o coeficiente, vale o real: Voc × [1 + α × (Tmín da UF − 25)].
const FATOR_TEMPERATURA_VOC = 1.15
const FATOR_SOBRE_CORRENTE = 1.25       // NBR 5410 — proteção contra sobrecorrente
const FAIXA_DC_AC_RATIO_MIN = 0.8       // P_DC / P_AC mínimo (sub-dimensionado)
const FAIXA_DC_AC_RATIO_MAX = 1.25      // máximo (oversize aceitável em latitude baixa)
const TENSAO_REDE_MONOFASICA = 220
const TENSAO_REDE_TRIFASICA = 380

// NBR 5410 Tab. 36 — método B1 (eletroduto embutido em alvenaria), Cu/PVC 70 °C,
// 30 °C, coluna de 3 condutores carregados (a mais restritiva: vale também para 2).
const TABELA_BITOLA_NBR_5410 = [
  { ate_amps: 15,   mm2: 1.5 },
  { ate_amps: 21,   mm2: 2.5 },
  { ate_amps: 28,   mm2: 4 },
  { ate_amps: 36,   mm2: 6 },
  { ate_amps: 50,   mm2: 10 },
  { ate_amps: 68,   mm2: 16 },
  { ate_amps: 89,   mm2: 25 },
  { ate_amps: 110,  mm2: 35 },
  { ate_amps: 134,  mm2: 50 },
  { ate_amps: 171,  mm2: 70 },
  { ate_amps: 207,  mm2: 95 },
  { ate_amps: 239,  mm2: 120 },
  { ate_amps: 999,  mm2: 150 },
]

// ─── Helpers ─────────────────────────────────────────────────────────────────

function round(n, casas = 2) { return Number(n.toFixed(casas)) }

/** Número finito ou `null`. Nunca 0 por omissão, nunca NaN. */
function _num(v) {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/** Campos do módulo sem os quais `montarStrings` não tem o que calcular. */
const CAMPOS_MODULO_EXIGIDOS = ['potencia_w', 'voc', 'vmpp', 'isc']

/**
 * Extrai specs de um módulo — leitura pela SSOT (`fv-shared/modulos`).
 *
 * ── P0-MOD-SSOT-01: por que esta função deixou de traduzir nomes ─────────────
 * Havia aqui um leitor PARALELO ao dicionário canônico, com a sua própria lista
 * de aliases, e ela estava incompleta no campo mais importante:
 *
 *     potencia_w: equipamento.potencia_w || esp.potencia_w || esp.potencia || 0
 *
 * Os 54 módulos do catálogo gravam `especificacoes.potencia_wp` — 100% deles,
 * porque é o que `ModalNovoModulo` e a extração por datasheet escrevem. Nenhum
 * grava as três grafias acima. Medido em produção: `potencia_w === 0` em 54/54,
 * e `potencia_array_w = n_serie × n_paralelo × 0` zerava a potência do arranjo e
 * o DC/AC ratio de TODO projeto que passasse por aqui — o sintoma "24 módulos →
 * Potência CC real: 0 kWp".
 *
 * `CAMPOS_MODULO.potencia_w` (SSOT) já lista `potencia_wp` em primeiro lugar,
 * junto com `potenciaW` e `potencia_pico`, que esta lista também não conhecia.
 * A correção não é acrescentar mais um alias local: é parar de ter lista local.
 * Mesma disciplina que a P0-INV-SSOT-01 aplicou ao inversor.
 *
 * ── Os três defaults FABRICADOS também saíram ───────────────────────────────
 * `coef_temp_voc ?? -0.27` cobria 50 dos 54 módulos e o valor nem chegava a ser
 * usado (`montarStrings` aplica a constante `FATOR_TEMPERATURA_VOC`);
 * `largura_mm ?? 1134` e `altura_mm ?? 2278` cobriam 54 de 54 — um módulo
 * imaginário, em 100% dos casos, sem aviso. Ausência agora é `null` e viaja
 * declarada em `lacunas`, como a FV-DOM-029 já fazia do lado do inversor.
 *
 * `eficiencia_pct` perdeu o `|| 0` pelo mesmo motivo: nenhum consumidor o lê, e
 * um zero é indistinguível de um módulo de 0% de eficiência.
 */
export function extrairSpecsModulo(equipamento) {
  if (!equipamento) return null
  const esp = equipamento.especificacoes || {}
  const c = lerModulo(equipamento)
  const specs = {
    fabricante: equipamento.fabricante || null,
    modelo: equipamento.modelo || null,
    potencia_w: c.potencia_w,
    voc: c.voc,
    isc: c.isc,
    vmpp: c.vmpp,
    impp: c.impp,
    eficiencia_pct: _num(esp.eficiencia ?? esp.eficiencia_pct),
    coef_temp_voc: c.coef_temp_voc,
    largura_mm: _num(esp.largura_mm ?? esp.dimensoes_largura_mm),
    altura_mm: _num(esp.altura_mm ?? esp.dimensoes_altura_mm),
  }
  /** Campos exigidos que o catálogo não declarou. Vazio = pode calcular. */
  specs.lacunas = CAMPOS_MODULO_EXIGIDOS.filter((k) => specs[k] === null)
  return specs
}

/**
 * Extrai specs de inversor de forma defensiva.
 */
export function extrairSpecsInversor(equipamento) {
  if (!equipamento) return null
  const esp = equipamento.especificacoes || {}
  // P0-INV-SSOT-01: dimensionamento lê o MESMO objeto persistido via SSOT
  // (sem aliases locais). `paraDimensionamento` já aplica os defaults físicos.
  const d = paraDimensionamento(esp, equipamento)
  const c = lerInversor(esp)
  const iac = Number(valorCampo(esp, 'corrente_ac_saida'))
  return {
    equipamento_id: equipamento._id ? String(equipamento._id) : null,
    fabricante: equipamento.fabricante || null,
    modelo: equipamento.modelo || null,
    potencia_kw: d.potencia_kw,
    // Corrente CA MÁXIMA da ficha (2026-12-06) — nunca estimada por P/V.
    corrente_ac_saida: iac > 0 ? iac : null,
    fases: c.fases ?? 1,
    tensao_nominal_v: d.tensao_nominal_v,
    voc_max_dc: d.voc_max_dc,
    mppt_min_v: d.mppt_min_v,
    mppt_max_v: d.mppt_max_v,
    isc_max_mppt: d.isc_max_mppt,
    n_mppts: d.n_mppts,
    eficiencia_pct: Number(c.eficiencia_maxima) || 97,
    tipo: esp.tipo_inversor || equipamento.tipo_inversor || esp.subtipo || 'string',
    // P1-INV-TOPOLOGY-01: limite FÍSICO do equipamento (consumido pelo dimensionamento).
    tipo_topologia: d.tipo_topologia,
    entradas_por_mppt: d.entradas_por_mppt,
    max_entradas_total: d.max_entradas_total,
    // FV-DOM-029: a lista do que o catálogo NÃO declarou viaja junto. Sem ela,
    // quem recebe estas specs não distingue ausência de valor.
    lacunas: d.lacunas,
  }
}

// ─── 1. Montagem de strings ──────────────────────────────────────────────────

// Acima de qualquer usina atendida (20 mil módulos ≈ 12 MWp; string de 1500 V
// com módulo de ~15 V dá 100) e baixo o bastante para o laço terminar logo.
export const LIMITES_STRINGS = Object.freeze({ modulos_total: 20000, modulos_serie: 100 })

/**
 * Dado um módulo, inversor e quantidade total desejada, calcula a melhor
 * configuração de strings (série × paralelo) respeitando limites elétricos.
 *
 * @param {Object} input
 * @param {Object} input.modulo   — specs (saída de extrairSpecsModulo)
 * @param {Object} input.inversor — specs (saída de extrairSpecsInversor)
 * @param {number} input.qtd_modulos_total
 * @returns {Object} { configuracao, alertas, ok }
 */
export function montarStrings({ modulo, inversor, qtd_modulos_total, uf = null }) {
  const alertas = []

  // P0-MOD-SSOT-01: o guard checava só `voc` e `isc` porque os outros dois campos
  // eram fechados com `|| 0` no extrator — `potencia_w` ausente virava zero e o
  // cálculo seguia, produzindo `potencia_array_kw = 0` e `dc_ac_ratio = 0` como
  // se fossem resultado. `vmpp` ausente era pior: `mppt_min_v / null` dá
  // Infinity, e o veredito saía como INCOMPATIVEL — culpando a combinação por
  // uma falta de cadastro.
  //
  // Agora cada campo exigido é nomeado, na mesma disciplina do lado do inversor
  // (FV-DOM-029): ausência bloqueia e diz o que falta; nenhum valor é assumido.
  const faltandoModulo = Array.isArray(modulo?.lacunas)
    ? modulo.lacunas
    : CAMPOS_MODULO_EXIGIDOS.filter((k) => modulo?.[k] === null || modulo?.[k] === undefined || modulo?.[k] === 0)

  if (!modulo || faltandoModulo.length > 0) {
    return {
      ok: false,
      configuracao: null,
      alertas: [{
        nivel: 'erro',
        codigo: 'MODULO_SEM_SPECS',
        mensagem: `Módulo sem especificação para: ${faltandoModulo.join(', ') || 'dados elétricos'}. ` +
          'Preencher no catálogo antes de montar strings — nenhum valor é assumido.',
        campos_faltantes: faltandoModulo,
      }],
    }
  }
  // FV-DOM-029: o guard checava só `voc_max_dc` porque `paraDimensionamento`
  // preenchia os demais com defaults (100 / 550 / 13 / 2). Sem eles, cada limite
  // ausente precisa aparecer — senão o cálculo seguiria contra `null` e produziria
  // veredito sem base. A lista nomeia o que falta; nenhum valor é assumido.
  const faltando = Array.isArray(inversor?.lacunas) && inversor.lacunas.length > 0
    ? inversor.lacunas
    : [
        ['tensao_max_entrada', inversor?.voc_max_dc],
        ['tensao_mppt_min', inversor?.mppt_min_v],
        ['tensao_mppt_max', inversor?.mppt_max_v],
        ['corrente_isc_max', inversor?.isc_max_mppt],
        ['n_mppts', inversor?.n_mppts],
      ].filter(([, v]) => v === null || v === undefined).map(([k]) => k)

  if (!inversor || faltando.length > 0) {
    return {
      ok: false,
      configuracao: null,
      alertas: [{
        nivel: 'erro',
        codigo: 'INVERSOR_SEM_SPECS',
        mensagem: `Inversor sem especificação para: ${faltando.join(', ') || 'dados elétricos'}. ` +
          'Preencher no catálogo antes de montar strings — nenhum limite é assumido.',
        campos_faltantes: faltando,
      }],
    }
  }
  if (!qtd_modulos_total || qtd_modulos_total <= 0) {
    return {
      ok: false,
      configuracao: null,
      alertas: [{ nivel: 'erro', codigo: 'QTD_INVALIDA', mensagem: 'qtd_modulos_total deve ser > 0.' }],
    }
  }

  // Limite de módulos em série (Voc corrigido por temperatura)
  // Voc a frio pelo coeficiente REAL da ficha e a Tmín da UF (mesma regra do motor
  // do unifilar). Sem coeficiente: fator fixo conservador + aviso.
  const coefNum = Number(modulo.coef_temp_voc)
  const coefAbs = Number.isFinite(coefNum) && coefNum < 0 ? coefParaFracao(coefNum) : null
  const tmin = calcularTemperaturas(uf).tmin
  const fatorVoc = coefAbs !== null ? 1 + coefAbs * (tmin - 25) : FATOR_TEMPERATURA_VOC
  if (coefAbs === null) {
    alertas.push({ nivel: 'aviso', codigo: 'VOC_SEM_COEFICIENTE',
      mensagem: `Ficha do módulo sem coeficiente de temperatura do Voc: usado fator conservador ${FATOR_TEMPERATURA_VOC} no Voc a frio. Cadastre o coeficiente para o cálculo real.` })
  }
  const voc_corrigido = modulo.voc * fatorVoc
  const max_modulos_serie = Math.floor(inversor.voc_max_dc / voc_corrigido)
  const min_modulos_serie = Math.ceil(inversor.mppt_min_v / modulo.vmpp || 1)

  // Teto do laço abaixo: Voc minúsculo (ex.: 1e-9) ou quantidade gigante faziam
  // o laço rodar bilhões de vezes e travavam o servidor inteiro com um só POST.
  if (!Number.isInteger(Number(qtd_modulos_total)) || qtd_modulos_total > LIMITES_STRINGS.modulos_total
    || !(modulo?.voc > 0) || !(modulo?.vmpp > 0)
    || !Number.isFinite(max_modulos_serie) || max_modulos_serie > LIMITES_STRINGS.modulos_serie) {
    return {
      ok: false,
      configuracao: null,
      alertas: [{
        nivel: 'erro',
        codigo: 'ENTRADA_FORA_DO_LIMITE',
        mensagem: `Entrada fora do limite: até ${LIMITES_STRINGS.modulos_total} módulos no total, ` +
          `até ${LIMITES_STRINGS.modulos_serie} em série, Voc e Vmpp do módulo > 0.`,
      }],
    }
  }

  if (max_modulos_serie < min_modulos_serie) {
    return {
      ok: false,
      configuracao: null,
      alertas: [{
        nivel: 'erro',
        codigo: 'INCOMPATIVEL',
        mensagem: `Combinação inviável: módulo de Voc=${modulo.voc}V não cabe na faixa MPPT do inversor (${inversor.mppt_min_v}-${inversor.mppt_max_v}V).`,
      }],
    }
  }

  // Heurística: maximizar módulos por string (menos paralelismo = menos cabeamento)
  // Aceita configurações onde o paralelo cabe nos MPPTs.
  let melhor = null
  for (let n_serie = max_modulos_serie; n_serie >= min_modulos_serie; n_serie--) {
    if (qtd_modulos_total % n_serie !== 0) continue
    const n_paralelo = qtd_modulos_total / n_serie
    // Cada MPPT aceita 1 string em paralelo (configuração simples); n_mppts strings totais
    if (n_paralelo > inversor.n_mppts) continue

    melhor = { n_serie, n_paralelo }
    break
  }

  // Se não achou divisão exata, aceitar quantidade não divisível com strings desiguais
  if (!melhor) {
    const n_serie = Math.min(max_modulos_serie, qtd_modulos_total)
    const n_strings_completas = Math.floor(qtd_modulos_total / n_serie)
    const resto = qtd_modulos_total % n_serie
    melhor = { n_serie, n_paralelo: n_strings_completas, resto }
    alertas.push({
      nivel: 'aviso',
      codigo: 'QTD_NAO_DIVISIVEL',
      mensagem: `Quantidade ${qtd_modulos_total} não divide igualmente em strings de ${n_serie} módulos. ${n_strings_completas} string(s) completa(s) + ${resto} módulo(s) restante(s). Considere ajustar a quantidade.`,
    })
  }

  // Cálculos por string
  const voc_string = round(modulo.voc * melhor.n_serie)
  const voc_string_corrigido = round(voc_corrigido * melhor.n_serie)
  const vmpp_string = round(modulo.vmpp * melhor.n_serie)
  const isc_string = round(modulo.isc)  // série não soma Isc
  const potencia_array_w = melhor.n_serie * melhor.n_paralelo * modulo.potencia_w
  const potencia_array_kw = round(potencia_array_w / 1000)

  // Validações finais
  if (voc_string_corrigido > inversor.voc_max_dc) {
    alertas.push({
      nivel: 'erro',
      codigo: 'VOC_EXCEDE',
      mensagem: `Voc corrigido por temperatura (${voc_string_corrigido}V) excede Voc max DC do inversor (${inversor.voc_max_dc}V). Reduzir módulos em série.`,
    })
  }
  if (vmpp_string < inversor.mppt_min_v) {
    alertas.push({
      nivel: 'aviso',
      codigo: 'MPPT_ABAIXO',
      mensagem: `Vmpp da string (${vmpp_string}V) abaixo do mínimo MPPT do inversor (${inversor.mppt_min_v}V). Risco de baixa eficiência em dias nublados.`,
    })
  }
  if (isc_string > inversor.isc_max_mppt) {
    alertas.push({
      nivel: 'erro',
      codigo: 'ISC_EXCEDE',
      mensagem: `Isc da string (${isc_string}A) excede corrente máxima do MPPT (${inversor.isc_max_mppt}A).`,
    })
  }

  // Faixa DC/AC ratio
  const dc_ac_ratio = round(potencia_array_kw / inversor.potencia_kw, 3)
  if (dc_ac_ratio < FAIXA_DC_AC_RATIO_MIN) {
    alertas.push({
      nivel: 'aviso',
      codigo: 'INVERSOR_SUPERDIMENSIONADO',
      mensagem: `Inversor superdimensionado (DC/AC = ${dc_ac_ratio}). Recomendado entre ${FAIXA_DC_AC_RATIO_MIN} e ${FAIXA_DC_AC_RATIO_MAX}.`,
    })
  } else if (dc_ac_ratio > FAIXA_DC_AC_RATIO_MAX) {
    alertas.push({
      nivel: 'aviso',
      codigo: 'INVERSOR_SUBDIMENSIONADO',
      mensagem: `Inversor subdimensionado (DC/AC = ${dc_ac_ratio}). Risco de clipping em horários de pico. Recomendado entre ${FAIXA_DC_AC_RATIO_MIN} e ${FAIXA_DC_AC_RATIO_MAX}.`,
    })
  }

  const ok = !alertas.some(a => a.nivel === 'erro')

  return {
    ok,
    configuracao: {
      n_modulos_serie: melhor.n_serie,
      n_strings_paralelo: melhor.n_paralelo,
      modulos_resto: melhor.resto || 0,
      voc_string,
      voc_string_corrigido,
      vmpp_string,
      isc_string,
      potencia_array_kw,
      dc_ac_ratio,
      total_modulos_usados: (melhor.n_serie * melhor.n_paralelo) + (melhor.resto || 0),
    },
    limites_inversor: {
      voc_max_dc: inversor.voc_max_dc,
      mppt_min_v: inversor.mppt_min_v,
      mppt_max_v: inversor.mppt_max_v,
      isc_max_mppt: inversor.isc_max_mppt,
      n_mppts: inversor.n_mppts,
    },
    alertas,
  }
}

// ─── 2. Sugestão de acessórios ───────────────────────────────────────────────

/**
 * Sugere bitola de cabo pela NBR 5410 (tabela simplificada B1).
 */
export function sugerirBitola(corrente_a) {
  const corrente_proj = corrente_a * FATOR_SOBRE_CORRENTE
  for (const linha of TABELA_BITOLA_NBR_5410) {
    if (corrente_proj <= linha.ate_amps) return linha.mm2
  }
  return 150  // máximo na tabela
}

/**
 * Sugere disjuntor (valor comercial padrão acima da corrente de projeto).
 */
export function sugerirDisjuntor(corrente_a) {
  const corrente_proj = corrente_a * FATOR_SOBRE_CORRENTE
  const valores_comerciais = [10, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400]
  return valores_comerciais.find(v => v >= corrente_proj) || 400
}

/**
 * Dado o resultado de montarStrings + inversor, sugere lista completa de acessórios.
 *
 * @param {Object} input
 * @param {Object} input.configuracao  — saída de montarStrings.configuracao
 * @param {Object} input.inversor      — specs
 * @param {number} [input.comprimento_cabo_cc_m=10]
 * @param {number} [input.comprimento_cabo_ca_m=15]
 * @returns {Object} acessórios + alertas
 */
export function sugerirAcessorios({
  configuracao,
  inversor,
  comprimento_cabo_cc_m = 10,
  comprimento_cabo_ca_m = 15,
}) {
  if (!configuracao || !inversor) {
    return { ok: false, alertas: [{ nivel: 'erro', codigo: 'SEM_ENTRADA', mensagem: 'configuracao e inversor são obrigatórios.' }] }
  }

  const alertas = []
  const tensao_ac = inversor.fases === 3 ? TENSAO_REDE_TRIFASICA : TENSAO_REDE_MONOFASICA

  // ─── CC (lado dos módulos) ───
  const isc_string = configuracao.isc_string || 0
  const voc_string = configuracao.voc_string_corrigido || configuracao.voc_string || 0

  // 2026-12-06 — mesmas regras do motor canônico (NBR 16690 / 16612):
  //  · cabo da string pela corrente mínima da NBR 16690, Tabela 5 (depende da
  //    proteção), a 80 °C: ambiente de 40 °C + 40 °C junto ao módulo;
  //  · não há disjuntor CC: a proteção é a integrada ao inversor;
  //  · fusível gPV só com 3+ strings em paralelo no MPPT (fusivelDeString).
  // Antes, cabo e "fusível" saíam da regra do disjuntor CA (×1,25 sobre a
  // tabela já com margem) — o fator entrava duas vezes.
  const strings_por_mppt = Math.max(1, Number(configuracao.strings_por_mppt) || 1)
  const disjuntor_cc_a = null
  const fusivel = isc_string > 0
    ? fusivelDeString({ isc: isc_string, stringsParalelo: strings_por_mppt, fusivelSerieMax: configuracao.fusivel_serie_max ?? null })
    : null
  const fusivel_cc_a = fusivel?.exigido ? fusivel.corrente_a : null
  const condutor_cc = isc_string > 0 ? correnteMinimaCondutorCC({
    circuito: CIRCUITO_CC.SERIE, isc: isc_string, stringsParalelo: strings_por_mppt,
    protegido: fusivel.exigido, correnteProtecaoA: fusivel.corrente_a,
  }) : null
  const cabo_cc = condutor_cc?.corrente_a ? caboSolarCC(condutor_cc.corrente_a, 80) : null
  const cabo_cc_mm2 = cabo_cc ? Number(cabo_cc.secao) : null

  // ─── CA (lado da rede) ───
  // Corrente máxima DA FICHA. Sem ela, nada é estimado: avisa com o link.
  const corrente_ac = Number(inversor.corrente_ac_saida) > 0 ? Number(inversor.corrente_ac_saida) : null
  const protAC = corrente_ac !== null
    ? protecaoCoordenada(corrente_ac, { condutores: inversor.fases === 3 ? 3 : 2 }) : null
  const cabo_ca_mm2 = protAC?.cabo_mm2 ?? null
  const disjuntor_ca_a = protAC?.disjuntor_a ?? null
  if (corrente_ac === null) {
    alertas.push({
      nivel: 'erro', codigo: 'FICHA_INVERSOR_INCOMPLETA',
      mensagem: 'Corrente CA máxima de saída não cadastrada na ficha do inversor — cabo e disjuntor CA não dimensionados.',
      link_edicao: inversor.equipamento_id ? `/equipamentos/inversores?editar=${inversor.equipamento_id}` : null,
    })
  }

  // ─── Conectores ───
  const n_conectores_mc4 = (configuracao.n_strings_paralelo || 1) * 2  // par +/- por string

  // ─── DPS ───
  const dps_cc = {
    classe: 'II',
    tensao_v: Math.ceil(voc_string * 1.2 / 50) * 50,  // arredonda para múltiplo de 50V acima
    corrente_descarga_ka: 20,  // 20 kA padrão residencial/comercial
  }
  const dps_ca = {
    classe: inversor.potencia_kw > 30 ? 'I+II' : 'II',
    tensao_v: tensao_ac,
    corrente_descarga_ka: inversor.potencia_kw > 30 ? 25 : 20,
  }

  // ─── Aterramento ───
  const aterramento = {
    tipo: 'TN-S ou TT',
    haste_min_m: 2.4,
    qtd_hastes_min: inversor.potencia_kw > 10 ? 3 : 1,
    resistencia_max_ohms: 25,
    bitola_cabo_terra_mm2: cabo_ca_mm2 ? Math.max(6, cabo_ca_mm2 / 2) : null,
  }

  // ─── Estrutura ───
  const estrutura = {
    qtd_modulos: configuracao.total_modulos_usados || 0,
    tipo_sugerido: 'Telhado metálico (perfil em alumínio)',
    obs: 'Verificar tipo do telhado real (cerâmico, fibrocimento, laje, solo) e ajustar.',
  }

  // ─── Alertas operacionais ───
  if (cabo_cc_mm2 !== null && cabo_cc_mm2 >= 16) {
    alertas.push({
      nivel: 'aviso',
      codigo: 'BITOLA_GROSSA_CC',
      mensagem: `Bitola CC ${cabo_cc_mm2}mm² é grossa — considere strings menores ou conectar mais inversores menores para reduzir corrente.`,
    })
  }
  if (corrente_ac !== null && corrente_ac > 100) {
    alertas.push({
      nivel: 'info',
      codigo: 'CORRENTE_ALTA_CA',
      mensagem: `Corrente CA ${round(corrente_ac, 1)}A. Disjuntor ${disjuntor_ca_a}A. Considerar quadro de proteção dedicado.`,
    })
  }

  return {
    ok: true,
    acessorios: {
      cc: {
        cabo_mm2: cabo_cc_mm2,
        comprimento_estimado_m: comprimento_cabo_cc_m,
        disjuntor_a: disjuntor_cc_a,
        fusivel_a: fusivel_cc_a,
        conectores_mc4_pares: n_conectores_mc4,
        dps: dps_cc,
      },
      ca: {
        cabo_mm2: cabo_ca_mm2,
        comprimento_estimado_m: comprimento_cabo_ca_m,
        corrente_calculada_a: corrente_ac,
        corrente_origem: corrente_ac !== null ? 'ficha' : null,
        disjuntor_a: disjuntor_ca_a,
        dps: dps_ca,
      },
      aterramento,
      estrutura,
    },
    alertas,
  }
}

export default {
  extrairSpecsModulo,
  extrairSpecsInversor,
  montarStrings,
  sugerirAcessorios,
  sugerirBitola,
  sugerirDisjuntor,
}
