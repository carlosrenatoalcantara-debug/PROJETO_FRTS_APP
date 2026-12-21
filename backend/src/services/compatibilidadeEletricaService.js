/**
 * compatibilidadeEletricaService.js — S2.10.1 rev. clima dinâmico + S2.11 diagnósticos
 *
 * Motor de compatibilidade elétrica fotovoltaica com adaptação climática por região.
 *
 * ── Responsabilidade ────────────────────────────────────────────────────────
 * Validar matematicamente se uma combinação de:
 *   módulo + inversor + arranjo elétrico + clima local
 * é eletricamente segura.
 *
 * ── Garantias arquiteturais ──────────────────────────────────────────────────
 *  ✔ 100% read-only — zero escrita em banco, zero I/O externo
 *  ✔ Zero side-effects — função pura, saída determinística
 *  ✔ Zero acoplamento — sem mongoose, express, controller, frontend
 *  ✔ Additive only — não altera nenhum módulo existente
 *  ✔ Stateless — nenhum estado global mutável
 *  ✔ Nunca quebra — fallback climático conservador se dados ausentes/inválidos
 *
 * ── Estrutura de diagnósticos (S2.11) ────────────────────────────────────────
 * Todos os objetos em erros[] e warnings[] seguem o contrato:
 *   {
 *     codigo:          string   — identificador único do diagnóstico
 *     severidade:      'critico' | 'alerta' | 'recomendacao'
 *     nivel:           string   — mantido para retrocompatibilidade
 *     mensagem:        string   — descrição técnica completa
 *     explicacao_curta: string  — frase curta para painel visual
 *     valores:         object   — dados numéricos do cálculo
 *   }
 *
 * ── Física aplicada ─────────────────────────────────────────────────────────
 * Normas seguidas:
 *  - IEC 61215:  Módulos FV — coeficientes térmicos e condições de teste
 *  - IEC 62109-1: Segurança de conversores FV (dimensionamento CC)
 *  - NBR 16690:  Instalações elétricas de sistemas FV — ABNT, Brasil
 *
 * Temperatura de célula em campo — modelo NOCT (IEC 61215 §11.6):
 *   T_cel = T_amb + (NOCT − 20°C) × (G_campo / G_NOCT_ref)
 *   G_NOCT_ref = 800 W/m²;  a G = 1000 W/m² (STC):
 *   → T_cel = T_amb + (NOCT − 20) × 1.25
 *
 * Correção térmica de tensão (linear, IEC 61215):
 *   V_corr(T) = V_STC × [1 + α × (T_cel − T_STC)]
 *   T_STC = 25 °C
 *
 * Estratégia de temperatura — pior caso por grandeza:
 *   Voc_max  → T_cel mínima ≈ T_amb_min  (frio → Voc sobe → risco sobretensão)
 *   Vmpp_min → T_cel máxima via NOCT       (calor → Vmpp cai → risco MPPT_min)
 */

// ─── Fonte única das regras elétricas (FV-DOM-025) ───────────────────────────
//
// As fórmulas normativas deixaram de viver aqui. Este service passou a ser
// ADAPTER: resolve clima, valida entradas, compõe as primitivas canônicas e
// traduz o resultado em diagnósticos. Nenhuma correção térmica é escrita neste
// arquivo — a FV-DOM-023 mediu três implementações discordando entre si, e esta
// era uma delas.
import {
  TEMP_STC_C,
  NOCT_PADRAO_C,
  FATOR_ISC_NBR16690,
  correnteProjeto,
} from '@fortesolar/fv-shared/engenharia/normativa'
// F1: a classificação de corrente CC é uma implementação só, no domínio — este
// service e o wizard legado a consomem, em vez de cada um ter a sua.
import { classificarCorrenteCC } from '@fortesolar/fv-shared/engenharia/classificacao-corrente-cc'
// 2026-12-19: condutores e proteções são grupos próprios, fora da compatibilidade.
import { avaliarCircuitosCC, GRUPO_DIAGNOSTICO } from '@fortesolar/fv-shared/engenharia/circuitos-cc'
// F2: tensao e oversizing seguem o mesmo caminho da corrente — uma
// implementacao no dominio, consumida pelo motor e pelo wizard legado.
import { classificarTensaoCC, MARGEM_ATENCAO_TENSAO } from '@fortesolar/fv-shared/engenharia/classificacao-tensao-cc'
import { classificarOversizing, LIMITE_CRITICO_CC_CA } from '@fortesolar/fv-shared/engenharia/classificacao-oversizing'

// ─── Constantes normativas ────────────────────────────────────────────────────

/** Limite oversizing CC/CA → WARNING */
/**
 * Vocabulário de classificação, único no sistema.
 *
 * `ok_parcial` existe para não empatar dois estados diferentes: um arranjo sem
 * nenhuma ressalva e um arranjo que passou em tudo o que era avaliável mas teve
 * critério sem dado. Chamar os dois de `ok` é como a ausência de limite de
 * curto-circuito virava aprovação silenciosa.
 */
export const STATUS_CRITERIO = Object.freeze({
  OK:           'ok',
  OK_PARCIAL:   'ok_parcial',
  ATENCAO:      'atencao',
  INCOMPATIVEL: 'incompativel',
  NAO_AVALIADO: 'nao_avaliado',
})

/**
 * F2 — os limites deixaram de ser declarados aqui. Cada número passou a morar
 * junto da regra que o usa, no domínio, e este módulo apenas o reexporta para
 * quem já o consumia (`optimizerArranjoFVService`, painéis, testes).
 *
 * `OVERSIZING_LIMITE_WARNING` (1,30×) sumiu por não ter dono: era um default de
 * fabricante que nenhum fabricante declarou. Ver `classificacaoOversizing`.
 */
const OVERSIZING_LIMITE_ERRO = LIMITE_CRITICO_CC_CA

/** Margem de atenção para Voc e Vmpp próximos do limite (5 %) — do domínio. */
const VOC_MARGEM_ATENCAO_PCT  = MARGEM_ATENCAO_TENSAO
const MPPT_MARGEM_ATENCAO_PCT = MARGEM_ATENCAO_TENSAO

// ─── Fallback climático conservador ──────────────────────────────────────────
/**
 * Fallback normativo brasileiro.
 * Usado quando `dados_climaticos_regiao` está ausente, incompleto ou inválido.
 *
 * Valores conservadores:
 *  - Tmin = 10 °C → cobre a maioria das regiões sul/sudeste no inverno
 *  - Tmax = 40 °C → cobre o nordeste e interior no verão
 *
 * Garante que o motor NUNCA quebra e SEMPRE usa validação segura.
 */
export const CLIMA_FALLBACK_BRASIL = Object.freeze({
  temperatura_min_historica_c: 10,
  temperatura_max_historica_c: 40,
  cidade:  null,
  uf:      null,
  fonte:   'fallback_normativo_br',
})

// ─── Helpers matemáticos ──────────────────────────────────────────────────────

/**
 * Arredonda para N casas decimais.
 * @param {number} v
 * @param {number} [n=3]
 */
/**
 * F-01 — uma CONTAGEM declarada: inteiro positivo, ou ausência.
 * Zero e negativo não são contagens de arranjo; viram ausência e o motor cai
 * no fallback homogêneo em vez de calcular sobre um número impossível.
 */
function _contagem(v) {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : null
}

function r(v, n = 3) {
  // F3: `Math.round(null * f)` é 0. Arredondar ausência devolvia zero como se
  // fosse medida — o mesmo defeito que o `_n` do catálogo tinha na fronteira.
  if (v === null || v === undefined || !Number.isFinite(v)) return null
  const f = 10 ** n
  return Math.round(v * f) / f
}

// FV-DOM-025 (Q4): `normalizarCoefTemp` e `tCelula` viviam aqui, duplicando o
// que `fv-shared/engenharia/normativa` já fazia. Foram substituídas por
// `coefParaFracao` e `temperaturaCelula`, importadas no topo. A heurística de
// unidade é a MESMA (|coef| > 0,1 → %/°C), agora num ponto só do sistema.
//
// Única mudança de comportamento: o NOCT padrão passou de 45 para 44 °C — Q5,
// alinhado ao canônico. Afeta apenas módulos que não declaram NOCT.

// ─── Validação e normalização do clima ───────────────────────────────────────

/**
 * Valida e normaliza os dados climáticos da região.
 * Retorna o clima a ser usado e um flag indicando se foi necessário fallback.
 *
 * Um clima é considerado inválido/incompleto quando:
 *  - O objeto está ausente ou não é um objeto
 *  - temperatura_min_historica_c ou temperatura_max_historica_c ausente / não-finito
 *  - min >= max (fisicamente impossível)
 *  - Valores fora do intervalo razoável para o Brasil (-30 °C a 55 °C)
 *
 * @param {object|null|undefined} dadosClimaticos
 * @returns {{ clima: object, usou_fallback: boolean, motivo_fallback: string|null }}
 */
function resolverClima(dadosClimaticos) {
  const d = dadosClimaticos

  const invalido = (motivo) => ({
    clima: { ...CLIMA_FALLBACK_BRASIL },
    usou_fallback:   true,
    motivo_fallback: motivo,
  })

  if (!d || typeof d !== 'object' || Array.isArray(d)) {
    return invalido('dados_climaticos_regiao ausente ou não é um objeto')
  }

  const min = d.temperatura_min_historica_c
  const max = d.temperatura_max_historica_c

  if (min === undefined || min === null || !isFinite(min)) {
    return invalido('temperatura_min_historica_c ausente ou inválida')
  }
  if (max === undefined || max === null || !isFinite(max)) {
    return invalido('temperatura_max_historica_c ausente ou inválida')
  }
  if (min >= max) {
    return invalido(`temperatura_min (${min}) deve ser menor que temperatura_max (${max})`)
  }
  if (min < -30 || max > 55) {
    return invalido(`temperaturas fora do intervalo razoável para o Brasil (${min}–${max} °C)`)
  }

  return {
    clima: {
      temperatura_min_historica_c: min,
      temperatura_max_historica_c: max,
      cidade: d.cidade   || null,
      uf:     d.uf       || null,
      fonte:  'dados_regiao',
    },
    usou_fallback:   false,
    motivo_fallback: null,
  }
}

// ─── Validação de inputs elétricos ───────────────────────────────────────────

/**
 * Valida parâmetros elétricos obrigatórios.
 * @returns {string[]} Lista de problemas (vazio = ok)
 */
function validarInputsEletricos(modulo, inversor, arranjo) {
  const problemas = []

  const pos = (obj, nome, campos) => {
    for (const c of campos) {
      const v = obj?.[c]
      if (v === undefined || v === null || !isFinite(v) || v <= 0) {
        problemas.push(`${nome}.${c} deve ser número positivo (recebido: ${v})`)
      }
    }
  }
  /**
   * F3 — AUSÊNCIA não é INVÁLIDO.
   *
   * Campo ausente é lacuna de cadastro: o critério que depende dele fica
   * `nao_avaliado` e o resto da análise segue. Campo PRESENTE com lixo dentro
   * (texto, NaN, Infinity) continua sendo entrada inválida, porque aí não há
   * nada a avaliar nem a declarar — há um erro de dado.
   *
   * A distinção só apareceu agora porque, até a F2, `coef_temp_voc` chegava
   * aqui preenchido pelo default `?? -0.0028` da fronteira do catálogo. Com o
   * default removido, 49 dos 54 módulos cadastrados passam a chegar sem o
   * coeficiente — e reprovar o arranjo por isso seria trocar uma aprovação
   * fabricada por uma reprovação fabricada.
   */
  const opcional = (obj, nome, campos) => {
    for (const c of campos) {
      const v = obj?.[c]
      if (v === undefined || v === null || v === '') continue   // lacuna, não erro
      if (!isFinite(v)) problemas.push(`${nome}.${c} deve ser número finito (recebido: ${v})`)
    }
  }

  pos(modulo,  'dados_eletricos_modulo',   ['voc', 'vmpp', 'isc', 'impp', 'potencia_w'])
  opcional(modulo, 'dados_eletricos_modulo', ['coef_temp_voc', 'coef_temp_vmpp', 'temp_noct'])
  /**
   * F-06 — o envelope de TENSÃO do inversor virou lacuna, não erro de entrada.
   *
   * A F3 já tinha feito isso para o coeficiente térmico do módulo, e a razão é
   * a mesma: ausência de dado não é dado inválido. Um inversor sem
   * `tensao_max_entrada` ou sem faixa MPPT fazia o motor devolver
   * `INPUT_INVALIDO` com `compativel: false` — ou seja, a falta de cadastro
   * era apresentada como INCOMPATIBILIDADE, que é uma afirmação de engenharia
   * que ninguém fez.
   *
   * Agora `classificarTensaoCC` recebe os nulos e declara `nao_avaliado` nos
   * três critérios de tensão, como já fazia quando faltava o coeficiente. O
   * arranjo segue avaliado no que for possível — corrente, oversizing — e o
   * que não pôde ser verificado é dito por extenso.
   *
   * 2026-12-19: os limites de corrente seguem a mesma regra — cadastro
   * incompleto é "não avaliado", nunca reprovação.
   */
  pos(inversor,'dados_eletricos_inversor', ['potencia_ca_kw'])
  opcional(inversor, 'dados_eletricos_inversor', ['tensao_max_entrada', 'mppt_min', 'mppt_max',
    'corrente_max_mppt', 'corrente_isc_max_mppt', 'corrente_max_entrada', 'corrente_max_por_entrada',
    'corrente_isc_max_entrada', 'strings_max_mppt', 'entradas_mppt', 'potencia_max_entrada_kwp'])
  pos(arranjo, 'arranjo_proposto',         ['quantidade_modulos_por_string',
                                             'quantidade_strings_paralelo'])
  // F-01: os totais do arranjo são OPCIONAIS — ausentes ⇒ fallback homogêneo.
  // Presentes, precisam ser contagens de verdade: número finito e positivo.
  for (const c of ['total_modulos_arranjo', 'total_strings_arranjo', 'num_mppt_usados']) {
    const v = arranjo?.[c]
    if (v === undefined || v === null || v === '') continue
    if (!isFinite(v) || v <= 0) {
      problemas.push(`arranjo_proposto.${c} deve ser contagem positiva (recebido: ${v})`)
    }
  }

  if (modulo && modulo.vmpp >= modulo.voc) {
    problemas.push('dados_eletricos_modulo.vmpp deve ser menor que voc (relação física)')
  }
  // F-06: a relação física só se verifica quando os DOIS lados existem. Com um
  // deles ausente não há relação a violar — há faixa a declarar como lacuna.
  if (inversor && isFinite(inversor.mppt_min) && isFinite(inversor.mppt_max)
      && inversor.mppt_min >= inversor.mppt_max) {
    problemas.push('dados_eletricos_inversor.mppt_min deve ser menor que mppt_max')
  }

  return problemas
}

// ─── Motor principal ──────────────────────────────────────────────────────────

/**
 * Analisa a compatibilidade elétrica de uma combinação FV com clima regional.
 *
 * Realiza 4 verificações em cascata, usando o pior caso de temperatura para cada:
 *  1. Sobretensão Voc (T_min → Voc máximo → risco inversor)
 *  2. Janela MPPT    (T_min → Vmpp_frio_max; T_max+NOCT → Vmpp_quente_min)
 *  3. Correntes      (Isc × strings paralelas ≤ corrente_max_MPPT)
 *  4. Oversizing     (P_CC / P_CA ≤ limites normativos)
 *
 * Se dados climáticos estiverem ausentes/inválidos, aplica CLIMA_FALLBACK_BRASIL
 * automaticamente (Tmin=10°C, Tmax=40°C) para garantir validação conservadora.
 *
 * @param {object} params
 * @param {ModuloEletrico}    params.dados_eletricos_modulo
 * @param {InversorEletrico}  params.dados_eletricos_inversor
 * @param {ArranjoConfig}     params.arranjo_proposto
 * @param {ClimaRegiao}       params.dados_climaticos_regiao
 * @returns {ResultadoCompatibilidade}
 *
 * @typedef {object} ModuloEletrico
 * @property {number}  voc              Tensão circuito aberto STC (V)
 * @property {number}  vmpp             Tensão máx. potência STC (V)
 * @property {number}  isc              Corrente curto-circuito STC (A)
 * @property {number}  impp             Corrente máx. potência STC (A)
 * @property {number}  potencia_w       Potência pico STC (W)
 * @property {number}  coef_temp_voc    Coef. temp. Voc (%/°C ou 1/°C)
 * @property {number}  [coef_temp_vmpp] Coef. temp. Vmpp — default: coef_temp_voc
 * @property {number}  [temp_noct]      NOCT do módulo (°C) — default: 45
 *
 * @typedef {object} InversorEletrico
 * @property {number}  tensao_max_entrada     Tensão CC máxima (V)
 * @property {number}  mppt_min               Tensão mínima MPPT (V)
 * @property {number}  mppt_max               Tensão máxima MPPT (V)
 * @property {number}  corrente_max_mppt      Corrente máxima por MPPT (A)
 * @property {number}  [corrente_max_entrada] Corrente CC total máxima (A)
 * @property {number}  potencia_ca_kw         Potência CA nominal (kW)
 * @property {number}  [oversizing_max_fabricante] Oversizing máx. fabricante
 *
 * @typedef {object} ArranjoConfig
 *
 * ── Dois níveis, e a distinção é o objeto da F-01 ───────────────────────────
 * Os três primeiros campos descrevem UM MPPT — o pior caso do arranjo. São eles
 * que decidem os critérios POR ENTRADA: tensão de string e corrente de MPPT.
 *
 * Os dois últimos descrevem o ARRANJO INTEIRO. São eles que decidem os
 * critérios de SISTEMA: relação CC/CA e corrente total de entrada.
 *
 * Sem os dois últimos, o motor assume que o arranjo é HOMOGÊNEO e replica o
 * pior caso em cada MPPT usado — `strings_paralelo × num_mppt_usados`. Essa
 * suposição é o que produzia 42 módulos onde havia 14: o chamador mandava um
 * pior caso que já agregava o arranjo todo (2 strings × 7 módulos) junto com o
 * número de MPPTs do INVERSOR (3), e o motor multiplicava os dois.
 *
 * Layout heterogêneo não tem pior caso multiplicável. Quem conhece a topologia
 * real informa os totais e o motor não infere nada.
 *
 * @property {number}  quantidade_modulos_por_string  Módulos em série por string (pior MPPT)
 * @property {number}  quantidade_strings_paralelo    Strings em paralelo DESSE MPPT
 * @property {number}  [num_mppt_usados]              MPPTs efetivamente OCUPADOS (≥1 módulo).
 *                                                    NÃO é o número de MPPTs do inversor.
 *                                                    Só replica o pior caso no fallback homogêneo. Default: 1
 * @property {number}  [total_modulos_arranjo]        Total REAL de módulos do arranjo, somado da
 *                                                    topologia. Quando presente, é a verdade.
 * @property {number}  [total_strings_arranjo]        Total REAL de strings do arranjo. Idem.
 *
 * @typedef {object} ClimaRegiao
 * @property {number}  temperatura_min_historica_c
 * @property {number}  temperatura_max_historica_c
 * @property {string}  [cidade]
 * @property {string}  [uf]
 *
 * @typedef {object} ResultadoCompatibilidade
 * @property {boolean}          compativel
 * @property {Diagnostico[]}    warnings
 * @property {Diagnostico[]}    erros
 * @property {object}           grupos          compatibilidade_inversor | condutores | protecoes
 * @property {object[]}         nao_avaliados
 * @property {object}           limites
 * @property {object}           calculos
 * @property {object}           clima_utilizado
 *
 * @typedef {object} Diagnostico
 * @property {string}  codigo
 * @property {string}  severidade    'critico' | 'alerta' | 'recomendacao'
 * @property {string}  nivel         retrocompatibilidade
 * @property {string}  mensagem
 * @property {string}  explicacao_curta
 * @property {object}  valores
 */
export function analisarCompatibilidade({
  dados_eletricos_modulo,
  dados_eletricos_inversor,
  arranjo_proposto,
  dados_climaticos_regiao,
  dados_condutor = null,
}) {

  // ── 1. Resolve clima (com fallback automático) ──────────────────────────────
  const { clima, usou_fallback, motivo_fallback } = resolverClima(dados_climaticos_regiao)

  // ── 2. Valida inputs elétricos ──────────────────────────────────────────────
  const inputProblemas = validarInputsEletricos(
    dados_eletricos_modulo,
    dados_eletricos_inversor,
    arranjo_proposto,
  )

  if (inputProblemas.length > 0) {
    return {
      compativel: false,
      warnings:   [],
      erros: [{
        codigo:           'INPUT_INVALIDO',
        severidade:       'critico',
        nivel:            'critico',
        mensagem:         `Parâmetros elétricos inválidos: ${inputProblemas.join('; ')}`,
        explicacao_curta: 'Parâmetros elétricos ausentes ou inválidos impedem a análise.',
        valores:          { problemas: inputProblemas },
      }],
      limites:  {},
      calculos: {},
      clima_utilizado: {
        ...clima,
        usou_fallback,
        motivo_fallback,
      },
    }
  }

  const erros    = []
  const warnings = []
  /**
   * Critérios que NÃO puderam ser avaliados por falta de dado declarado.
   * Terceiro estado, ao lado de erro e aviso: sem ele, "não sei" viraria "ok" —
   * que é exatamente o que a ausência do limite de curto-circuito produzia.
   */
  const naoAvaliados = []

  // ── 3. Extrai parâmetros normalizados ───────────────────────────────────────

  const {
    voc, vmpp, isc, impp, potencia_w,
    coef_temp_voc:  _coefVoc,
    coef_temp_vmpp: _coefVmpp,
    temp_noct = NOCT_PADRAO_C,   // Q5 (FV-DOM-024): 44 °C canônico, era 45
  } = dados_eletricos_modulo

  const {
    tensao_max_entrada,
    mppt_min,
    mppt_max,
    /**
     * Limite de corrente de TRABALHO da entrada MPPT (`corrente_max_por_mppt`
     * no SSOT). É o quanto a entrada opera continuamente — NÃO é o limite de
     * curto-circuito, e a distinção é o objeto desta correção.
     */
    corrente_max_mppt: _corrente_max_mppt,
    /**
     * Limite de corrente de CURTO-CIRCUITO da entrada (`corrente_isc_max` no
     * SSOT). Grandeza diferente da anterior e declarada separadamente pelo
     * fabricante: dos 19 inversores do catálogo que declaram as duas, os 19
     * têm valores diferentes (ex.: Kehua SP13000-B2 → trabalho 13 A, curto
     * 16,9 A). Ausente ⇒ o critério de curto fica `nao_avaliado`; nunca se
     * substitui um limite pelo outro.
     */
    corrente_isc_max_mppt: _corrente_isc_max_mppt,
    corrente_max_entrada: _corrente_max_entrada,
    potencia_ca_kw,
    oversizing_max_fabricante,
    corrente_max_herdada = false,
    isc_max_herdada = false,
  } = dados_eletricos_inversor

  /**
   * Revisão do produto: quando o fabricante declara limites por revisão e o
   * cadastro não diz qual, NENHUM limite de corrente é usado — escolher um
   * seria inferir. Os critérios saem como não avaliados, com o motivo.
   */
  const revisaoPendente = dados_eletricos_inversor.revisao_pendente === true
  const limite = (v) => (revisaoPendente ? null : _contagem(v))
  const corrente_max_mppt        = limite(_corrente_max_mppt)
  const corrente_isc_max_mppt    = limite(_corrente_isc_max_mppt)
  const corrente_max_entrada     = limite(_corrente_max_entrada)
  const corrente_max_por_entrada = limite(dados_eletricos_inversor.corrente_max_por_entrada)
  const corrente_isc_max_entrada = limite(dados_eletricos_inversor.corrente_isc_max_entrada)
  const strings_max_mppt         = limite(dados_eletricos_inversor.strings_max_mppt)
  const entradas_mppt            = _contagem(dados_eletricos_inversor.entradas_mppt)
  const potencia_max_entrada_kwp = _contagem(dados_eletricos_inversor.potencia_max_entrada_kwp)

  const {
    quantidade_modulos_por_string: modulos_por_string,
    quantidade_strings_paralelo:   strings_paralelo,
    num_mppt_usados = 1,
    total_modulos_arranjo = null,
    total_strings_arranjo = null,
  } = arranjo_proposto

  /**
   * F-01 — quantidades do SISTEMA, separadas das quantidades POR MPPT.
   *
   * Informadas ⇒ são a verdade, vindas da topologia real. Ausentes ⇒ o motor
   * cai no arranjo homogêneo, que é o contrato histórico e o que todos os
   * chamadores que passam um MPPT só continuam exercitando.
   *
   * A derivação é feita UMA vez, aqui, e alimenta os dois critérios de sistema
   * (corrente total de entrada e relação CC/CA). Nenhum deles remultiplica.
   */
  const total_strings = _contagem(total_strings_arranjo)
    ?? (strings_paralelo * num_mppt_usados)
  const total_modulos = _contagem(total_modulos_arranjo)
    ?? (modulos_por_string * total_strings)

  const { temperatura_min_historica_c: t_min, temperatura_max_historica_c: t_max } = clima

  // F2: a conversão de unidade (Q4) e o fallback de `coef_temp_vmpp` (Q2)
  // passaram para `classificarTensaoCC`, que recebe os coeficientes crus.

  // Limites do inversor (para o output). F2: `null` quando o catálogo não
  // declara o limite do fabricante — sem default, o critério vira `nao_avaliado`.
  const limiteOversizing = oversizing_max_fabricante ?? null

  const limites = {
    tensao_max_inversor: tensao_max_entrada,
    faixa_mppt_min:      mppt_min,
    faixa_mppt_max:      mppt_max,
    corrente_max_mppt,
    corrente_isc_max_mppt,
    corrente_max_entrada,
    corrente_max_por_entrada,
    corrente_isc_max_entrada,
    strings_max_mppt,
    potencia_max_entrada_kwp,
    oversizing_max:      limiteOversizing,
  }

  // ── Warning global se usou fallback climático ───────────────────────────────
  if (usou_fallback) {
    warnings.push({
      codigo:           'CLIMA_FALLBACK_APLICADO',
      severidade:       'recomendacao',
      nivel:            'atencao',
      mensagem:         `Dados climáticos ausentes ou inválidos. Usando fallback conservador nacional ` +
                        `(Tmin=${CLIMA_FALLBACK_BRASIL.temperatura_min_historica_c}°C / ` +
                        `Tmax=${CLIMA_FALLBACK_BRASIL.temperatura_max_historica_c}°C). ` +
                        `Motivo: ${motivo_fallback}`,
      explicacao_curta: 'Sem dados climáticos locais — usando temperaturas conservadoras nacionais.',
      valores:          {
        motivo: motivo_fallback,
        fallback_tmin: CLIMA_FALLBACK_BRASIL.temperatura_min_historica_c,
        fallback_tmax: CLIMA_FALLBACK_BRASIL.temperatura_max_historica_c,
      },
    })
  }

  // ════════════════════════════════════════════════════════════════════════════
  // VERIFICAÇÕES 1 e 2 — tensão CC (Voc no frio e janela MPPT)
  // ════════════════════════════════════════════════════════════════════════════
  //
  // F2: a REGRA de tensão mora em `classificarTensaoCC`, no domínio, e é a mesma
  // função que o wizard consome no navegador. Aqui o service só decide qual
  // mensagem emitir para cada veredito — não recompara limites.
  //
  // No frio, o Voc AUMENTA porque coef_temp_voc < 0 e ΔT < 0 → produto positivo.
  // T_cel_frio ≈ T_amb_min: no frio, sem sol, sem aquecimento por NOCT.
  // No calor, Vmpp CAI, e o pior caso do piso do MPPT usa temperatura de célula.
  //
  const tensao = classificarTensaoCC({
    voc, vmpp, coefTempVoc: _coefVoc, coefTempVmpp: _coefVmpp,
    tempNoct: temp_noct, modulosPorString: modulos_por_string,
    tensaoMaxEntrada: tensao_max_entrada, mpptMin: mppt_min, mpptMax: mppt_max,
    tMin: t_min, tMax: t_max,
  })

  const {
    voc_corrigido_frio, vmpp_corrigido_frio, vmpp_corrigido_quente,
    voc_string_max, vmpp_string_frio, vmpp_string_quente,
    t_cel_max, delta_frio: deltaT_frio, delta_quente: deltaT_quente,
  } = tensao.tensoes

  // F3: sem coeficiente térmico não há tensão corrigida, e portanto não há
  // veredito de tensão. Isso é dito, uma vez, em vez de virar erro de entrada.
  if (tensao.status === STATUS_CRITERIO.NAO_AVALIADO) {
    naoAvaliados.push({
      criterio: 'tensao_cc',
      motivo:   'O catálogo não declara o coeficiente térmico de Voc deste módulo. ' +
                'Sem ele não há como corrigir a tensão para o frio nem para o calor, ' +
                'e os três critérios de tensão (Voc máximo, teto e piso da janela ' +
                'MPPT) ficam sem avaliação — nenhum valor típico é assumido no lugar.',
      valores:  { coef_temp_voc: _coefVoc ?? null, modulos_por_string, t_min, t_max },
    })
  }

  // Warning: próximo ao limite (dentro da margem de 5%)
  if (tensao.voc.status === STATUS_CRITERIO.ATENCAO) {
    const margem_pct = r(((tensao_max_entrada - voc_string_max) / tensao_max_entrada) * 100, 1)
    warnings.push({
      codigo:           'VOC_PROXIMO_LIMITE',
      severidade:       'alerta',
      nivel:            'atencao',
      mensagem:         `Voc do string no frio (${voc_string_max} V) está a apenas ${margem_pct}% ` +
                        `abaixo do limite CC máximo do inversor (${tensao_max_entrada} V). ` +
                        `Considere reduzir 1 módulo por string.`,
      explicacao_curta: 'Tensão do string no frio muito próxima ao limite CC do inversor.',
      valores:          { voc_string_max, tensao_max_entrada, margem_pct, t_min },
    })
  }

  // Erro crítico: ultrapassou o limite absoluto
  if (tensao.voc.status === STATUS_CRITERIO.INCOMPATIVEL) {
    const excesso = r(voc_string_max - tensao_max_entrada, 2)
    erros.push({
      codigo:           'SOBRETENSAO_VOC',
      severidade:       'critico',
      nivel:            'critico',
      mensagem:         `SOBRETENSÃO CRÍTICA: Voc do string no frio (${voc_string_max} V) excede ` +
                        `a tensão máxima CC do inversor (${tensao_max_entrada} V) em ${excesso} V. ` +
                        `Risco de destruição imediata do inversor. Reduza módulos por string.`,
      explicacao_curta: 'O frio extremo eleva a tensão Voc acima do limite CC do inversor.',
      valores:          {
        voc_string_max, tensao_max_entrada, excesso_v: excesso,
        modulos_por_string, t_min, voc_corrigido_frio,
      },
    })
  }

  // Janela MPPT — dois cenários independentes, ambos já classificados acima:
  //  a) Frio → Vmpp alto → risco de ultrapassar MPPT_max (string longa demais)
  //  b) Quente → Vmpp baixo → risco de cair abaixo de MPPT_min (string curta)
  //
  // a) String longa demais (Vmpp_frio > MPPT_max)
  if (tensao.mppt_max.status === STATUS_CRITERIO.INCOMPATIVEL) {
    const excesso = r(vmpp_string_frio - mppt_max, 2)
    erros.push({
      codigo:           'MPPT_STRING_LONGA',
      severidade:       'critico',
      nivel:            'critico',
      mensagem:         `STRING LONGA DEMAIS: Vmpp no frio (${vmpp_string_frio} V) excede ` +
                        `o limite máximo de MPPT (${mppt_max} V) em ${excesso} V. ` +
                        `Inversor não rastreará potência máxima em dias frios. Reduza módulos.`,
      explicacao_curta: 'String longa demais: Vmpp no frio ultrapassa o teto do MPPT.',
      valores:          { vmpp_string_frio, mppt_max, excesso_v: excesso, t_min, vmpp_corrigido_frio },
    })
  } else if (tensao.mppt_max.status === STATUS_CRITERIO.ATENCAO) {
    const margem_pct = r(((mppt_max - vmpp_string_frio) / mppt_max) * 100, 1)
    warnings.push({
      codigo:           'MPPT_MARGEM_FRIO_PEQUENA',
      severidade:       'alerta',
      nivel:            'atencao',
      mensagem:         `Vmpp do string no frio (${vmpp_string_frio} V) a apenas ${margem_pct}% ` +
                        `do limite MPPT máximo (${mppt_max} V).`,
      explicacao_curta: 'Vmpp no frio muito próximo ao teto do MPPT — margem pequena.',
      valores:          { vmpp_string_frio, mppt_max, margem_pct },
    })
  }

  // b) String curta demais (Vmpp_quente < MPPT_min)
  if (tensao.mppt_min.status === STATUS_CRITERIO.INCOMPATIVEL) {
    const deficit = r(mppt_min - vmpp_string_quente, 2)
    erros.push({
      codigo:           'MPPT_STRING_CURTA',
      severidade:       'critico',
      nivel:            'critico',
      mensagem:         `STRING CURTA DEMAIS: Vmpp no calor (${vmpp_string_quente} V) está ` +
                        `${deficit} V abaixo do mínimo de MPPT (${mppt_min} V). ` +
                        `Inversor não iniciará ou perderá rastreamento em dias quentes. ` +
                        `Aumente módulos por string.`,
      explicacao_curta: 'String curta demais: Vmpp no calor cai abaixo do piso do MPPT.',
      valores:          { vmpp_string_quente, mppt_min, deficit_v: deficit,
                          t_max, t_cel_max: r(t_cel_max, 1), vmpp_corrigido_quente },
    })
  }

  // ════════════════════════════════════════════════════════════════════════════
  // VERIFICAÇÃO 3 — Correntes (strings em paralelo)
  // ════════════════════════════════════════════════════════════════════════════
  //
  // Módulos em série: a corrente não se soma (Isc_string = Isc_modulo)
  // Strings em paralelo: correntes se somam
  // corrente_max_mppt é o limite por MPPT — verificamos por MPPT (strings_paralelo)
  //
  // Cada comparação tem o seu par, e só estes:
  //   Isc  × strings × corrente_isc_max_mppt → ERRO (limite absoluto)
  //   Impp × strings × corrente_max_mppt     → ATENÇÃO (o inversor limita)
  //
  // 1,25 × Isc NÃO entra aqui: é critério de condutor, depende do trecho e da
  // proteção (NBR 16690, Tabela 5) e mora no grupo `condutores`. Compará-lo com
  // limite do inversor produzia alerta falso (2026-12-19).
  //
  // F1: a classificação em si saiu daqui e virou `classificarCorrenteCC`, no
  // domínio — o wizard legado precisa do MESMO veredito por MPPT, no navegador,
  // e repetir as comparações lá foi o que produziu dois vereditos divergentes.
  // Este bloco continua sendo o dono das MENSAGENS; a decisão vem de lá.
  const corrente = classificarCorrenteCC({
    isc, impp, strings: strings_paralelo,
    limiteTrabalho: corrente_max_mppt, limiteCurto: corrente_isc_max_mppt,
    trabalhoHerdado: corrente_max_herdada === true, curtoHerdado: isc_max_herdada === true,
  })
  const isc_operacao = corrente.curto_circuito.isc_operacao
  const isc_total    = r(correnteProjeto(isc, strings_paralelo))
  const impp_total   = corrente.operacao.impp_total

  // ── Limite ABSOLUTO: curto-circuito. Único critério de corrente que reprova ──
  if (corrente.curto_circuito.status === STATUS_CRITERIO.INCOMPATIVEL) {
    const excesso = r(isc_operacao - corrente_isc_max_mppt, 3)
    erros.push({
      codigo:           'CORRENTE_ISC_EXCEDIDA',
      severidade:       'critico',
      nivel:            'critico',
      mensagem:         `CORRENTE DE CURTO-CIRCUITO EXCEDIDA: Isc do arranjo (${isc_operacao} A = ` +
                        `${isc} A × ${strings_paralelo} string(s)) excede a corrente máxima de ` +
                        `curto-circuito declarada pelo fabricante (${corrente_isc_max_mppt} A) em ` +
                        `${excesso} A. Limite absoluto da entrada — reduza strings em paralelo ` +
                        `ou escolha outro módulo.${corrente.curto_circuito.aviso ? ` ${corrente.curto_circuito.aviso}` : ''}`,
      explicacao_curta: 'Isc do módulo excede o limite de curto-circuito do inversor.',
      valores:          { isc_operacao, corrente_isc_max_mppt, excesso_a: excesso,
                          strings_paralelo, isc_modulo: isc },
    })
  }

  // ── Corrente de OPERAÇÃO acima do limite de trabalho: atenção, não bloqueio ──
  if (corrente.operacao.status === STATUS_CRITERIO.ATENCAO) {
    warnings.push({
      codigo:           'CORRENTE_IMPP_ELEVADA',
      severidade:       'alerta',
      nivel:            'atencao',
      mensagem:         `A corrente de operação do módulo (Impp ${impp_total} A = ${impp} A × ` +
                        `${strings_paralelo} string(s)) excede a corrente máxima de entrada ` +
                        `declarada pelo fabricante para a entrada (${corrente_max_mppt} A). O inversor ` +
                        `limitará a corrente e haverá perda de geração nos picos; não é ` +
                        `impedimento elétrico.`,
      explicacao_curta: 'Corrente de operação acima da corrente máxima de trabalho.',
      valores:          { impp_total, impp_modulo: impp, corrente_max_mppt,
                          excesso_a: r(impp_total - corrente_max_mppt, 3), strings_paralelo },
    })
  }

  // ── Critérios de corrente sem dado: ditos um a um, com o que falta ──────────
  const motivoRevisao = revisaoPendente
    ? (dados_eletricos_inversor.revisao_motivo
      || 'Limites dependem da revisão do inversor, que não está cadastrada. Falta: revisão ou data de fabricação.')
    : null
  if (revisaoPendente) {
    corrente.operacao.motivo = motivoRevisao
    corrente.curto_circuito.motivo = motivoRevisao
  }
  if (corrente.curto_circuito.status === STATUS_CRITERIO.NAO_AVALIADO) {
    naoAvaliados.push({
      criterio:  'corrente_curto_circuito',
      faltando:  revisaoPendente ? 'revisao_fabricacao' : 'corrente_isc_max',
      motivo:    corrente.curto_circuito.motivo,
      valores:   { isc_operacao, isc_modulo: isc, strings_paralelo },
    })
  }
  if (corrente.operacao.status === STATUS_CRITERIO.NAO_AVALIADO) {
    naoAvaliados.push({
      criterio:  'corrente_operacao',
      faltando:  revisaoPendente ? 'revisao_fabricacao' : 'corrente_max_por_mppt',
      motivo:    corrente.operacao.motivo,
      valores:   { impp_total, impp_modulo: impp, strings_paralelo },
    })
  }

  // ── Strings em paralelo × máximo declarado ──────────────────────────────────
  const avaliacao_strings = strings_max_mppt === null
    ? { status: STATUS_CRITERIO.NAO_AVALIADO, strings: strings_paralelo, limite: null, entradas: entradas_mppt,
        motivo: 'O catálogo não declara o máximo de strings em paralelo por MPPT.' }
    : { status: strings_paralelo > strings_max_mppt ? STATUS_CRITERIO.INCOMPATIVEL : STATUS_CRITERIO.OK,
        strings: strings_paralelo, limite: strings_max_mppt, entradas: entradas_mppt, motivo: null }
  if (avaliacao_strings.status === STATUS_CRITERIO.INCOMPATIVEL) {
    erros.push({
      codigo: 'STRINGS_PARALELO_EXCEDIDAS', severidade: 'critico', nivel: 'critico',
      mensagem: `${strings_paralelo} strings em paralelo no MPPT; o fabricante admite no máximo ${strings_max_mppt}.`,
      explicacao_curta: 'Mais strings em paralelo do que o MPPT admite.',
      valores: { strings_paralelo, strings_max_mppt },
    })
  } else if (strings_max_mppt === null && entradas_mppt !== null && strings_paralelo > entradas_mppt) {
    // Número de conectores não é limite de paralelismo: avisa, não reprova.
    avaliacao_strings.status = STATUS_CRITERIO.ATENCAO
    warnings.push({
      codigo: 'STRINGS_ACIMA_DAS_ENTRADAS', severidade: 'alerta', nivel: 'atencao',
      mensagem: `${strings_paralelo} strings no MPPT, que tem ${entradas_mppt} entrada(s) física(s) no catálogo. ` +
                'Confirme na ficha se o paralelismo externo é admitido.',
      explicacao_curta: 'Mais strings do que entradas físicas no MPPT.',
      valores: { strings_paralelo, entradas_mppt },
    })
  }

  // ── Entrada física: só as strings que chegam ao MESMO conector se somam ─────
  const stringsPorEntrada = Array.isArray(arranjo_proposto.strings_por_entrada)
    ? arranjo_proposto.strings_por_entrada.map(Number).filter((n) => Number.isInteger(n) && n > 0) : []
  const nEntrada = stringsPorEntrada.length ? Math.max(...stringsPorEntrada) : null
  let avaliacao_entrada_fisica = { status: STATUS_CRITERIO.NAO_AVALIADO, strings: nEntrada,
    motivo: 'A distribuição das strings pelas entradas físicas não foi informada.' }
  if (nEntrada !== null) {
    const e = classificarCorrenteCC({ isc, impp, strings: nEntrada,
      limiteTrabalho: corrente_max_por_entrada, limiteCurto: corrente_isc_max_entrada })
    avaliacao_entrada_fisica = { status: e.status, strings: nEntrada,
      impp_total: e.operacao.impp_total, limite_operacao_a: corrente_max_por_entrada,
      isc_total: e.curto_circuito.isc_operacao, limite_curto_a: corrente_isc_max_entrada,
      motivo: e.status === STATUS_CRITERIO.NAO_AVALIADO
        ? 'O catálogo não declara limite de corrente por entrada física.' : null }
    if (e.curto_circuito.status === STATUS_CRITERIO.INCOMPATIVEL) {
      erros.push({
        codigo: 'CORRENTE_ISC_ENTRADA_EXCEDIDA', severidade: 'critico', nivel: 'critico',
        mensagem: `Isc de ${e.curto_circuito.isc_operacao} A (${nEntrada} string(s)) em uma entrada física que admite ` +
                  `${corrente_isc_max_entrada} A de curto-circuito.`,
        explicacao_curta: 'Curto-circuito acima do limite da entrada física.',
        valores: { isc_entrada: e.curto_circuito.isc_operacao, corrente_isc_max_entrada, strings_na_entrada: nEntrada },
      })
    }
    if (e.operacao.status === STATUS_CRITERIO.ATENCAO) {
      warnings.push({
        codigo: 'CORRENTE_IMPP_ENTRADA_ELEVADA', severidade: 'alerta', nivel: 'atencao',
        mensagem: `Impp de ${e.operacao.impp_total} A (${nEntrada} string(s)) em uma entrada física de ` +
                  `${corrente_max_por_entrada} A de operação. Redistribua as strings pelas entradas.`,
        explicacao_curta: 'Corrente de operação acima do limite da entrada física.',
        valores: { impp_entrada: e.operacao.impp_total, corrente_max_por_entrada, strings_na_entrada: nEntrada },
      })
    }
    // Duas strings no mesmo conector sem limite declarado: é o caso em que o dado faz falta.
    if (nEntrada > 1 && e.status === STATUS_CRITERIO.NAO_AVALIADO) {
      naoAvaliados.push({
        criterio: 'entrada_fisica',
        faltando: [corrente_max_por_entrada === null ? 'corrente_max_por_entrada' : null,
          corrente_isc_max_entrada === null ? 'corrente_isc_max_entrada' : null].filter(Boolean).join(', '),
        motivo: `${nEntrada} strings na mesma entrada física e o catálogo não declara o limite dela.`,
        valores: { strings_na_entrada: nEntrada, impp_total: e.operacao.impp_total, isc_total: e.curto_circuito.isc_operacao },
      })
    }
  }

  // ── Corrente total de entrada: limite de OPERAÇÃO × Impp total ──────────────
  // Comparar a Isc com ele misturava as duas grandezas e reprovava arranjo bom.
  const impp_sistema = r(impp * total_strings)
  const avaliacao_entrada_total = corrente_max_entrada === null
    ? { status: STATUS_CRITERIO.NAO_AVALIADO, impp_total: impp_sistema, limite_a: null,
        motivo: motivoRevisao ?? 'O catálogo não declara a corrente máxima total de entrada.' }
    : { status: impp_sistema > corrente_max_entrada ? STATUS_CRITERIO.ATENCAO : STATUS_CRITERIO.OK,
        impp_total: impp_sistema, limite_a: corrente_max_entrada, motivo: null }
  if (avaliacao_entrada_total.status === STATUS_CRITERIO.ATENCAO) {
    warnings.push({
      codigo:           'CORRENTE_ENTRADA_TOTAL_EXCEDIDA',
      severidade:       'alerta',
      nivel:            'atencao',
      escopo:           'inversor',
      mensagem:         `Corrente de operação total (Impp ${impp_sistema} A) acima da corrente máxima ` +
                        `total de entrada (${corrente_max_entrada} A). O inversor limitará a corrente nos picos.`,
      explicacao_curta: 'Corrente de operação total acima do limite de entrada do inversor.',
      valores:          { impp_sistema, corrente_max_entrada, total_strings },
    })
  }

  // ════════════════════════════════════════════════════════════════════════════
  // VERIFICAÇÃO 4 — Oversizing CC/CA
  // ════════════════════════════════════════════════════════════════════════════
  //
  // Oversizing ideal: inversor opera mais horas próximo de Pnom.
  // Oversizing excessivo: clipping severo, sobrecarga térmica, dano ao conversor.
  //
  // F-01: `total_modulos` já foi derivado uma única vez, junto do contrato do
  // arranjo. Recalculá-lo aqui era o ponto onde 14 módulos viravam 42.
  const potencia_cc_total = r((potencia_w * total_modulos) / 1000, 3)  // kWp

  /**
   * Potência CC × máximo declarado. Atenção, não reprovação: as fichas usam o
   * mesmo rótulo para "recomendada" e "admitida" e o catálogo não distingue.
   */
  const avaliacao_potencia = potencia_max_entrada_kwp === null
    ? { status: STATUS_CRITERIO.NAO_AVALIADO, potencia_cc_kwp: potencia_cc_total, limite_kwp: null,
        motivo: 'O catálogo não declara a potência máxima de entrada CC.' }
    : { status: potencia_cc_total > potencia_max_entrada_kwp ? STATUS_CRITERIO.ATENCAO : STATUS_CRITERIO.OK,
        potencia_cc_kwp: potencia_cc_total, limite_kwp: potencia_max_entrada_kwp, motivo: null }
  if (avaliacao_potencia.status === STATUS_CRITERIO.ATENCAO) {
    warnings.push({
      codigo: 'POTENCIA_CC_ACIMA_DA_FICHA', severidade: 'alerta', nivel: 'atencao', escopo: 'inversor',
      mensagem: `Potência CC ${potencia_cc_total} kWp acima da máxima de entrada da ficha (${potencia_max_entrada_kwp} kWp). ` +
                'Confirme se o limite do fabricante é absoluto ou recomendado.',
      explicacao_curta: 'Potência CC acima da máxima da ficha.',
      valores: { potencia_cc_kwp: potencia_cc_total, potencia_max_entrada_kwp },
    })
  }

  // F2: a regra mora em `classificarOversizing`, no domínio, e distingue o teto
  // de SEGURANÇA do sistema (1,50×) do limite do FABRICANTE (`oversizing_max`).
  // Sem o segundo, o critério fica `nao_avaliado` — nenhum limite é assumido.
  const oversizing = classificarOversizing({
    potenciaCcKwp: potencia_cc_total,
    potenciaCaKw:  potencia_ca_kw,
    limiteFabricante: limiteOversizing,
  })
  const fator_oversizing = oversizing.fator

  if (oversizing.status === STATUS_CRITERIO.INCOMPATIVEL) {
    erros.push({
      codigo:           'OVERSIZING_CRITICO',
      severidade:       'critico',
      nivel:            'critico',
      mensagem:         `OVERSIZING EXCESSIVO: Fator CC/CA (${fator_oversizing.toFixed(2)}×) excede ` +
                        `o limite crítico de ${LIMITE_CRITICO_CC_CA.toFixed(2)}×. ` +
                        `Risco de sobrecarga e dano ao inversor.`,
      explicacao_curta: 'Proporção CC/CA excessiva — risco de sobrecarga térmica no inversor.',
      valores:          { fator_oversizing, limite_critico: LIMITE_CRITICO_CC_CA,
                          potencia_cc_kwp: potencia_cc_total, potencia_ca_kw },
    })
  } else if (oversizing.status === STATUS_CRITERIO.ATENCAO) {
    warnings.push({
      codigo:           'OVERSIZING_ELEVADO',
      severidade:       'alerta',
      nivel:            'atencao',
      mensagem:         `Oversizing CC/CA (${fator_oversizing.toFixed(2)}×) acima de ` +
                        `${(oversizing.limite_fabricante * 100).toFixed(0)}%. Verifique aceite do fabricante.`,
      explicacao_curta: 'Oversizing acima do recomendado — verificar aceite do fabricante.',
      valores:          { fator_oversizing, limite_recomendado: oversizing.limite_fabricante,
                          potencia_cc_kwp: potencia_cc_total, potencia_ca_kw },
    })
  } else if (oversizing.status === STATUS_CRITERIO.NAO_AVALIADO) {
    naoAvaliados.push({
      criterio: 'oversizing_fabricante',
      motivo:   oversizing.motivo,
      valores:  { fator_oversizing, limite_critico: LIMITE_CRITICO_CC_CA,
                  potencia_cc_kwp: potencia_cc_total, potencia_ca_kw },
    })
  }

  // ── S2.11: Margens percentuais para o painel visual ─────────────────────────
  //
  // Cada margem representa o quanto do limite máximo já está sendo utilizado.
  // Valores > 100 % indicam violação do limite.
  //
  //  tensao:      (Voc_string_max / tensao_max_inversor) × 100
  //  mppt_max:    (Vmpp_string_frio / mppt_max) × 100
  //  mppt_min:    (mppt_min / Vmpp_string_quente) × 100  — > 100 → string curta
  //  oversizing:  (fator_oversizing / OVERSIZING_LIMITE_ERRO) × 100
  //
  // F3: `null` quando a tensão não pôde ser corrigida. Zero seria "0% do
  // limite utilizado", que é uma afirmação — e não temos nenhuma.
  const pct = (a, b) => (a === null || b === null || !b ? null : r((a / b) * 100, 2))
  const margem_tensao_percentual     = pct(voc_string_max, tensao_max_entrada)
  const margem_mppt_max_percentual   = pct(vmpp_string_frio, mppt_max)
  const margem_mppt_min_percentual   = pct(mppt_min, vmpp_string_quente)
  const margem_oversizing_percentual = fator_oversizing === null
    ? null : r((fator_oversizing / OVERSIZING_LIMITE_ERRO) * 100, 2)

  // ── Resultado ───────────────────────────────────────────────────────────────

  const calculos = {
    // Verificação 1 — Voc
    voc_corrigido_frio,
    voc_string_max,
    delta_temp_frio_c:      r(deltaT_frio, 2),

    // Verificação 2 — MPPT
    vmpp_corrigido_quente,
    vmpp_corrigido_frio,
    vmpp_string_frio,
    vmpp_string_quente,
    t_cel_max_c:            r(t_cel_max, 1),
    delta_temp_quente_c:    r(deltaT_quente, 2),

    // Verificação 3 — Correntes. Três números distintos, nomeados:
    //   `isc_operacao` Isc × strings          — comparado ao limite de CURTO
    //   `isc_total`    Isc × strings × 1,25   — cabo do arranjo sem proteção (Tabela 5);
    //                  não se compara com limite do inversor
    //   `impp_total`   Impp × strings         — corrente de OPERAÇÃO
    isc_operacao,
    isc_total,
    isc_fator_seguranca: FATOR_ISC_NBR16690,
    impp_total,

    // Verificação 4 — Oversizing
    potencia_cc_total,
    fator_oversizing,

    // Contexto
    total_modulos,
    total_strings,

    // S2.11 — Margens percentuais para o painel visual
    margem_tensao_percentual,
    margem_mppt_max_percentual,
    margem_mppt_min_percentual,
    margem_oversizing_percentual,
  }

  /**
   * Classificação de corrente, por critério e com os valores medidos à vista.
   * A UX não precisa reconstruir nada nem interpretar códigos.
   */
  const avaliacao_corrente = {
    operacao:        corrente.operacao,
    curto_circuito:  corrente.curto_circuito,
    entrada_total:   avaliacao_entrada_total,
    entrada_fisica:  avaliacao_entrada_fisica,
    strings_paralelo: avaliacao_strings,
  }

  // ── Grupos 2 e 3: condutores e proteções. Fora de `erros`/`warnings` ────────
  const { condutores, protecoes } = avaliarCircuitosCC({
    isc, strings: strings_paralelo,
    iscInicial: dados_eletricos_modulo.isc_inicial ?? null,
    ganhoBifacialPct: dados_eletricos_modulo.ganho_bifacial_pct ?? null,
    fusivelSerieMax: dados_eletricos_modulo.fusivel_serie_max ?? null,
    protecaoInstaladaA: dados_condutor?.protecao_string_a ?? null,
    stringsPorEntrada: stringsPorEntrada.length ? stringsPorEntrada : null,
    condutor: dados_condutor ?? null,
  })
  for (const d of [...erros, ...warnings]) d.grupo = GRUPO_DIAGNOSTICO.INVERSOR

  /**
   * `status` é aditivo: `compativel` continua sendo `erros.length === 0`, e
   * nenhum consumidor existente muda de comportamento. O que ele acrescenta é a
   * distinção entre "passou limpo" e "passou com condição técnica relevante",
   * que antes se perdia porque avisos e erros caíam no mesmo booleano.
   */
  const status = erros.length > 0
    ? STATUS_CRITERIO.INCOMPATIVEL
    : warnings.length > 0
      ? STATUS_CRITERIO.ATENCAO
      : naoAvaliados.length > 0
        ? STATUS_CRITERIO.OK_PARCIAL
        : STATUS_CRITERIO.OK

  return {
    compativel: erros.length === 0,
    status,
    // Três diagnósticos independentes. `compativel` e `status` falam só do primeiro.
    grupos: {
      [GRUPO_DIAGNOSTICO.INVERSOR]: {
        status,
        tensao: { voc_max: tensao.voc, mppt_min: tensao.mppt_min, mppt_max: tensao.mppt_max },
        corrente: avaliacao_corrente,
        potencia_cc: avaliacao_potencia,
      },
      [GRUPO_DIAGNOSTICO.CONDUTORES]: condutores,
      [GRUPO_DIAGNOSTICO.PROTECOES]: protecoes,
    },
    avaliacao_corrente,
    nao_avaliados: naoAvaliados,
    warnings,
    erros,
    limites,
    calculos,
    clima_utilizado: {
      temperatura_min_c: t_min,
      temperatura_max_c: t_max,
      cidade:            clima.cidade,
      uf:                clima.uf,
      fonte:             clima.fonte,
      usou_fallback,
      ...(motivo_fallback ? { motivo_fallback } : {}),
    },
  }
}

// ─── Exports auxiliares ───────────────────────────────────────────────────────

export const CONSTANTES = Object.freeze({
  TEMP_STC_C,
  OVERSIZING_LIMITE_ERRO,
  MPPT_MARGEM_ATENCAO_PCT,
  VOC_MARGEM_ATENCAO_PCT,
})
