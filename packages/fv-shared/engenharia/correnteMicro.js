/**
 * correnteMicro.js — corrente por entrada, por micro e por ramal — Sprint E2.
 *
 * ── Por que este arquivo existe e o que ele NÃO faz ─────────────────────────
 * A Sprint E deixou a corrente de fora, e a E2 pediu que ela fosse avaliada
 * "sem inventar fórmula, reutilizando o motor canônico se ele existir".
 *
 * Ele existe. Toda a física vem de `engenhariaNormativa`:
 *   `correnteProjeto` = Isc × strings × 1,25 (NBR 16690 §5.2, FATOR_ISC_NBR16690)
 * Nada aqui recalcula isso. Este módulo é o CONECTOR entre aquela primitiva e a
 * topologia `microinversor → entradas → módulos`, mais o veredito contra os
 * limites que o catálogo declara.
 *
 * ── A separação que a E2 exige ──────────────────────────────────────────────
 * Corrente é INDEPENDENTE da distribuição de módulos. Um plano de arranjos
 * perfeitamente distribuído pode ter corrente não avaliada, e vice-versa. Por
 * isso são dois módulos e dois resultados — nunca um veredito só.
 *
 * ── Três níveis, três procedências ──────────────────────────────────────────
 *   ENTRADA CC  Isc de projeto do módulo   × limite `corrente_max_por_mppt`
 *   MICRO CA    `corrente_ac_saida`        (declarado, não calculado)
 *   RAMAL CA    micros × corrente do micro × limite: NENHUM no SSOT
 *
 * O ramal é o caso interessante: o VALOR é calculável e é calculado; o LIMITE
 * (ampacidade do cabo tronco, disjuntor) não existe em nenhum campo do catálogo.
 * Então o valor é informado e o veredito é `nao_avaliado`, com o motivo dito.
 * Inventar um limite normativo aqui seria exatamente o que a E2 proíbe.
 *
 * Puro: sem I/O, sem React, sem dependência de node.
 */
import { correnteProjeto, FATOR_ISC_NBR16690, caboB1 } from './engenhariaNormativa.js'

/** Vereditos possíveis. `nao_avaliado` é resultado legítimo, não erro. */
export const VEREDITO = Object.freeze({
  OK: 'ok',
  /** Excesso de corrente de OPERAÇÃO: condição técnica, não impedimento. */
  ATENCAO: 'atencao',
  /** Violação de limite ABSOLUTO (curto-circuito): impedimento. */
  EXCEDIDA: 'excedida',
  NAO_AVALIADO: 'nao_avaliado',
})

function _num(v) {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

function _int(v) {
  const n = _num(v)
  if (n === null) return null
  const i = Math.trunc(n)
  return i > 0 ? i : null
}

/**
 * Corrente na ENTRADA CC de um microinversor.
 *
 * Os `modulos_por_entrada` estão em SÉRIE (FV-DOM-031, decisão 5), e série não
 * soma corrente — por isso `strings = 1`. Se um dia o catálogo declarar módulos
 * em paralelo por entrada, é este parâmetro que muda, não a fórmula.
 *
 * @param {Object} p
 * @param {number} p.iscModulo            Isc do módulo em STC (A)
 * @param {number} p.limiteEntrada        `corrente_max_por_mppt` do catálogo (A)
 */
export function correnteDaEntrada({
  iscModulo = null, imppModulo = null, limiteEntrada = null, limiteCurto = null,
} = {}) {
  const isc = _num(iscModulo)
  const impp = _num(imppModulo)
  const limiteTrabalho = _num(limiteEntrada)
  const limiteIsc = _num(limiteCurto)
  const lacunas = []

  // Corrente de PROJETO (NBR 16690 §5.2) — a que o condutor tem de suportar.
  // Informativa aqui: não é limite do equipamento e não reprova nada.
  const projeto = isc === null ? null : +correnteProjeto(isc, 1).toFixed(2)

  // ── Curto-circuito: o único critério ABSOLUTO da entrada ──────────────────
  let curto
  if (isc === null || limiteIsc === null) {
    if (isc === null) lacunas.push('modulo.isc')
    if (limiteIsc === null) lacunas.push('inversor.corrente_isc_max')
    curto = {
      status: VEREDITO.NAO_AVALIADO, corrente_a: isc, limite_a: limiteIsc, margem_a: null,
      motivo: limiteIsc === null
        ? 'Sem `corrente_isc_max` declarada para este microinversor — o limite ' +
          'de trabalho NÃO é usado no lugar dele.'
        : 'Sem Isc do módulo não há como avaliar o curto-circuito.',
    }
  } else {
    const excede = isc > limiteIsc
    curto = {
      status: excede ? VEREDITO.EXCEDIDA : VEREDITO.OK,
      corrente_a: isc, limite_a: limiteIsc, margem_a: +(limiteIsc - isc).toFixed(2),
      motivo: excede
        ? `Isc do módulo (${isc} A) excede a corrente máxima de curto-circuito ` +
          `declarada pelo microinversor (${limiteIsc} A).`
        : null,
    }
  }

  // ── Operação: excesso é ATENÇÃO, nunca impedimento ───────────────────────
  let operacao
  if (impp === null || limiteTrabalho === null) {
    if (impp === null) lacunas.push('modulo.impp')
    if (limiteTrabalho === null) lacunas.push('inversor.corrente_max_por_mppt')
    operacao = {
      status: VEREDITO.NAO_AVALIADO, corrente_a: impp, limite_a: limiteTrabalho, margem_a: null,
      motivo: impp === null
        // §6: sem Impp, NÃO se usa Isc no lugar. A ausência é declarada.
        ? 'O módulo não declara `impp`; a corrente de curto-circuito não substitui a de operação.'
        : 'Sem corrente máxima de trabalho declarada para a entrada.',
    }
  } else {
    const excede = impp > limiteTrabalho
    operacao = {
      status: excede ? VEREDITO.ATENCAO : VEREDITO.OK,
      corrente_a: impp, limite_a: limiteTrabalho,
      margem_a: +(limiteTrabalho - impp).toFixed(2),
      motivo: excede
        ? `A corrente de operação do módulo (Impp ${impp} A) excede a corrente máxima ` +
          `de entrada declarada pelo microinversor (${limiteTrabalho} A). Há limitação ` +
          'de geração nos picos; não é impedimento elétrico.'
        : null,
    }
  }

  const veredito = curto.status === VEREDITO.EXCEDIDA ? VEREDITO.EXCEDIDA
    : operacao.status === VEREDITO.ATENCAO ? VEREDITO.ATENCAO
      : curto.status === VEREDITO.NAO_AVALIADO || operacao.status === VEREDITO.NAO_AVALIADO
        ? VEREDITO.NAO_AVALIADO
        : VEREDITO.OK

  return {
    veredito,
    operacao,
    curto_circuito: curto,
    projeto_normativa: {
      corrente_a: projeto, fator: FATOR_ISC_NBR16690, norma: 'NBR 16690 §5.2',
      limite_trabalho_a: limiteTrabalho,
      acima_do_trabalho: projeto === null || limiteTrabalho === null
        ? null : projeto > limiteTrabalho,
      decide_compatibilidade: false,
    },
    lacunas: [...new Set(lacunas)],
    motivo: curto.motivo ?? operacao.motivo ?? null,
  }
}

/**
 * Corrente CA de UM microinversor. É DECLARADA (`corrente_ac_saida`), não
 * derivada de potência/tensão: derivar exigiria tensão e fator de potência que
 * a maioria dos micros do catálogo não declara, e o resultado pareceria medido.
 */
export function correnteDoMicro({ correnteAcSaida = null } = {}) {
  const i = _num(correnteAcSaida)
  return i === null
    ? {
        veredito: VEREDITO.NAO_AVALIADO, corrente_a: null, lacunas: ['inversor.corrente_ac_saida'],
        // A redação evita repetir o prefixo do aviso de lacunas do envelope
        // ("O catálogo não declara: …"): são duas informações distintas, e na
        // mesma tela elas não podem se confundir.
        motivo: 'Sem `corrente_ac_saida` declarada para este modelo.',
      }
    : { veredito: VEREDITO.OK, corrente_a: i, lacunas: [], motivo: null }
}

/**
 * Corrente CA de projeto de UM micro na rede local — 2026-12-05.
 *
 * A MAIOR entre a declarada no catálogo e potência ÷ tensão da rede (220 V
 * fase-neutro; micro trifásico: √3 × 380 V). Fichas costumam declarar a
 * corrente em 230 V: o Deye SUN-M225G4 diz 10 A, mas em 220 V entrega
 * 2250 ÷ 220 = 10,23 A — 3 deles são 30,7 A, não 30 A, e com a margem de 5 %
 * o disjuntor passa de 32 A (4 mm²) para 40 A (6 mm²). Erro visto no projeto
 * da Rhanna; o responsável técnico usa a soma real.
 */
export const TENSAO_FASE_NEUTRO_V = 220
export function correnteMicroProjeto({ correnteAcSaida = null, potenciaKw = null, fasesMicro = 1 } = {}) {
  const i = _num(correnteAcSaida)
  const p = _num(potenciaKw)
  const pelaPotencia = p === null || p <= 0 ? null
    : +((p * 1000) / (_int(fasesMicro) === 3 ? Math.sqrt(3) * 380 : TENSAO_FASE_NEUTRO_V)).toFixed(2)
  const candidatos = [i !== null && i > 0 ? i : null, pelaPotencia].filter((x) => x !== null)
  return candidatos.length ? Math.max(...candidatos) : null
}

/**
 * Corrente CA acumulada de UM RAMAL (arranjo) — N micros no mesmo cabo tronco.
 *
 * O VALOR é calculado. O VEREDITO é sempre `nao_avaliado`, porque o limite do
 * ramal — ampacidade do tronco e disjuntor — não existe em campo nenhum do
 * catálogo. Dizer "ok" sem limite seria afirmar o que não se sabe; a E2 chama
 * isso de mascarar a ausência.
 */
export function correnteDoRamal({ correnteAcSaida = null, micros = null, potenciaKw = null, fasesMicro = 1 } = {}) {
  const i = correnteMicroProjeto({ correnteAcSaida, potenciaKw, fasesMicro })
  const n = _int(micros)
  const lacunas = []
  if (i === null) lacunas.push('inversor.corrente_ac_saida')
  if (n === null) lacunas.push('micros no arranjo')

  const corrente = i === null || n === null ? null : +(i * n).toFixed(2)
  return {
    veredito: VEREDITO.NAO_AVALIADO,
    corrente_a: corrente, micros: n, limite_a: null, lacunas,
    motivo: corrente === null
      ? `Sem ${lacunas.join(' e ')} não há corrente de ramal a informar.`
      : 'Valor informado, veredito não emitido: o catálogo não declara limite de ' +
        'corrente para o cabo tronco (ampacidade e disjuntor do ramal).',
  }
}

/** NBR 5410: seção mínima de condutor de cobre em circuito de força. */
const SECAO_MINIMA_FORCA_MM2 = 2.5

/**
 * Seção mínima (mm²) do condutor do ramal pelo critério de aquecimento da
 * NBR 5410, MÉTODO B1 (eletroduto aparente): 4 mm² até 32 A, 6 mm² até 41 A.
 * A tabela do unifilar é a A1 (4 mm² = 26 A) e daria 10 mm² para o disjuntor de
 * 40 A de um ramal de 34,08 A (BDM-2500 × 3); o responsável técnico usa 6 mm².
 * NÃO considera queda de tensão, temperatura nem agrupamento: é mínimo, não
 * projeto. `null` sem corrente ou acima da tabela.
 */
export function caboDoRamal(corrente, { condutores = 2 } = {}) {
  const i = _num(corrente)
  if (i === null || i <= 0) return null
  const linha = caboB1(i, { condutores })
  return linha === null ? null : Math.max(SECAO_MINIMA_FORCA_MM2, Number(linha.secao))
}

/**
 * Circuito único depois da junção dos ramais — 2026-11-30.
 *
 * Cada ramal sai com o seu cabo; na caixa de junção eles se unem num circuito
 * só até o quadro. A corrente desse circuito é a da FASE mais carregada (no
 * monofásico, a soma de todos os ramais).
 *
 * Disjuntor e cabo pela coordenação da NBR 5410 (Ib ≤ In ≤ Iz): o disjuntor é o
 * menor padrão ≥ corrente, e o cabo é o que conduz a corrente DO DISJUNTOR. A
 * coluna `disj` da tabela não serve aqui: ela não olha a corrente (40 A daria
 * 10 mm² com disjuntor de 32 A, que desarma). Critério de aquecimento — mínimo,
 * não projeto (queda de tensão e agrupamento são do projetista).
 *
 * @param {Array<{fase:string|null, corrente_a:number|null}>} ramais
 * @returns {{por_fase:Object, corrente_a:number, cabo_mm2:number|null, disjuntor_a:number|null}|null}
 */
export function circuitoDaJuncao(ramais) {
  if (!Array.isArray(ramais) || ramais.length < 2) return null
  if (ramais.some((r) => _num(r?.corrente_a) === null)) return null
  const porFase = {}
  for (const r of ramais) {
    const f = r.fase ?? 'L1'
    porFase[f] = +((porFase[f] ?? 0) + _num(r.corrente_a)).toFixed(2)
  }
  const corrente = Math.max(...Object.values(porFase))
  // Duas ou três fases no circuito (com neutro) = 3 condutores carregados (Tab. 46).
  const condutores = Object.keys(porFase).length >= 2 ? 3 : 2
  return { por_fase: porFase, corrente_a: corrente, ...protecaoCoordenada(corrente, { condutores }) }
}

/** Correntes nominais padronizadas de disjuntor (A). */
export const DISJUNTORES_PADRAO = Object.freeze([10, 16, 20, 25, 32, 40, 50, 63, 70, 80, 100, 125, 160, 200])

/**
 * Margem de proteção do responsável técnico (2026-11-30): o disjuntor não
 * trabalha no limite. 5 % acima da corrente do circuito — 3 Hoymiles (30,69 A)
 * pediriam 32 A e 4 mm² colados no limite; com a margem, 32,22 A → 40 A → 6 mm².
 */
export const MARGEM_PROTECAO = 1.05

/**
 * Ib × margem ≤ In ≤ Iz: menor disjuntor padrão ≥ corrente com a margem, e o
 * cabo que conduz In. `null`/`null` quando a corrente passa da tabela.
 */
export function protecaoCoordenada(corrente, { condutores = 2 } = {}) {
  const i = _num(corrente)
  // Arredonda em centésimos: 30,476 × 1,05 dá 31,99998 e não pode virar 40 A.
  const projeto = i === null || i <= 0 ? null : Math.round(i * MARGEM_PROTECAO * 100) / 100
  const disj = projeto === null ? null : DISJUNTORES_PADRAO.find((d) => d >= projeto) ?? null
  const cabo = disj === null ? null : caboDoRamal(disj, { condutores })
  return cabo === null ? { cabo_mm2: null, disjuntor_a: null } : { cabo_mm2: cabo, disjuntor_a: disj }
}

/**
 * Avaliação de corrente de UM modelo de micro dentro de um plano de arranjos.
 * Devolve os três níveis; cada um com o seu próprio veredito e as suas lacunas.
 *
 * @param {Object} p
 * @param {Object} p.micro     { corrente_max_por_mppt, corrente_ac_saida }
 * @param {number} p.iscModulo
 * @param {number[]} [p.microsPorArranjo] micros em cada ramal (do plano)
 */
export function avaliarCorrenteMicro({
  micro = {}, iscModulo = null, imppModulo = null, microsPorArranjo = null,
} = {}) {
  const entrada = correnteDaEntrada({
    iscModulo,
    imppModulo,
    limiteEntrada: micro?.corrente_max_por_mppt,
    limiteCurto: micro?.corrente_isc_max,
  })
  const unidade = correnteDoMicro({ correnteAcSaida: micro?.corrente_ac_saida })
  const ramais = Array.isArray(microsPorArranjo)
    ? microsPorArranjo.map((n, i) => ({
        arranjo: i + 1,
        ...correnteDoRamal({ correnteAcSaida: micro?.corrente_ac_saida, micros: n }),
      }))
    : null

  const lacunas = [...new Set([
    ...entrada.lacunas, ...unidade.lacunas,
    ...(ramais ?? []).flatMap((r) => r.lacunas),
  ])]

  return {
    entrada,
    micro: unidade,
    ramais,
    lacunas,
    /**
     * Precedência do veredito global: impedimento vence atenção, e atenção
     * vence "não avaliado". O ramal nunca é avaliável hoje (não há limite no
     * SSOT), então o global nunca chega a `ok` — e isso é a informação, não um
     * defeito a esconder. O que mudou é que ATENÇÃO deixou de ser engolida por
     * `nao_avaliado`: excesso de corrente de operação é visível por si.
     */
    veredito: entrada.veredito === VEREDITO.EXCEDIDA
      ? VEREDITO.EXCEDIDA
      : entrada.veredito === VEREDITO.ATENCAO
        ? VEREDITO.ATENCAO
        : VEREDITO.NAO_AVALIADO,
  }
}

export default {
  VEREDITO, correnteDaEntrada, correnteDoMicro, correnteMicroProjeto, correnteDoRamal, caboDoRamal, circuitoDaJuncao, protecaoCoordenada, DISJUNTORES_PADRAO, MARGEM_PROTECAO, avaliarCorrenteMicro,
}
