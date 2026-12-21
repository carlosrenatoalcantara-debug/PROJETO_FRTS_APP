/**
 * classificacaoCorrenteCC.js — classificação canônica de corrente CC — F1.
 *
 * ── Por que este arquivo existe ──────────────────────────────────────────────
 * A regra que separa corrente de OPERAÇÃO, corrente de CURTO e corrente de
 * PROJETO nasceu dentro de `analisarCompatibilidade`, no backend. O wizard
 * legado precisa do MESMO veredito por MPPT, no navegador, para pintar cada
 * cartão — e uma chamada HTTP por MPPT não é caminho.
 *
 * A saída fácil seria repetir as três comparações no React. Foi exatamente o que
 * a auditoria encontrou lá (`Isc × 1,25 > corrente_max_mppt`, em três
 * lugares), e o resultado foi o sistema dando dois vereditos diferentes para a
 * mesma pergunta depois que o motor foi corrigido.
 *
 * Então a regra sai de dentro do service e vira função pura aqui. Não é um
 * segundo motor: é a MESMA implementação, agora chamável dos dois lados.
 * `analisarCompatibilidade` passou a consumi-la e nada mais a reescreve.
 *
 * ── As três grandezas, e o que cada uma decide ───────────────────────────────
 *   Impp × strings   × limite de TRABALHO   → ATENÇÃO      (limita geração)
 *   Isc  × strings   × limite de CURTO      → INCOMPATÍVEL (limite absoluto)
 *
 * A corrente do CONDUTOR não é comparada com limite do inversor, nem como aviso
 * (2026-12-19): depende do trecho e da proteção e mora em
 * `dimensionamentoCondutorCC`.
 *
 * ── Ausência não vira aprovação ──────────────────────────────────────────────
 * Sem limite de curto declarado, o critério absoluto é `nao_avaliado` — e o
 * limite de trabalho NÃO entra no lugar dele. Sem Impp, a operação é
 * `nao_avaliado` — e Isc NÃO o substitui.
 *
 * Puro: sem I/O, sem React, sem dependência de node.
 */
/**
 * Vocabulário de classificação. Espelha `STATUS_CRITERIO` do service, que passou
 * a reexportá-lo — um nome só para o mesmo conceito.
 */
export const STATUS_CORRENTE = Object.freeze({
  OK:           'ok',
  ATENCAO:      'atencao',
  INCOMPATIVEL: 'incompativel',
  NAO_AVALIADO: 'nao_avaliado',
})

function _num(v) {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/** Arredonda para 3 casas — mesma precisão que o service já usava. */
const _r = (v) => Math.round(v * 1000) / 1000

/**
 * Classifica a corrente CC de um agrupamento (uma entrada MPPT, ou uma string).
 *
 * @param {Object} p
 * @param {number} p.isc            Isc do módulo em STC (A)
 * @param {number} p.impp           Impp do módulo em STC (A)
 * @param {number} [p.strings]      strings em paralelo neste agrupamento
 * @param {number} p.limiteTrabalho `corrente_max_por_mppt` do catálogo (A)
 * @param {number} p.limiteCurto    `corrente_isc_max` do catálogo (A)
 * @param {boolean} [p.trabalhoHerdado] limite tomado de outro MPPT, não declarado para este
 * @param {boolean} [p.curtoHerdado]    idem, curto-circuito
 * @returns {{operacao, curto_circuito, status}}
 */
export function classificarCorrenteCC({
  isc = null, impp = null, strings = 1, limiteTrabalho = null, limiteCurto = null,
  trabalhoHerdado = false, curtoHerdado = false,
} = {}) {
  const vIsc = _num(isc)
  const vImpp = _num(impp)
  const n = _num(strings) ?? 1
  const lTrab = _num(limiteTrabalho)
  const lCurto = _num(limiteCurto)

  const isc_operacao = vIsc === null ? null : _r(vIsc * n)
  const impp_total = vImpp === null ? null : _r(vImpp * n)

  // ── Curto-circuito: o único critério que reprova ──────────────────────────
  const curto = isc_operacao === null || lCurto === null
    ? {
        status: STATUS_CORRENTE.NAO_AVALIADO,
        isc_operacao, limite_a: lCurto, margem_a: null,
        motivo: lCurto === null
          ? 'O catálogo não declara `corrente_isc_max` para este inversor. Sem o '
            + 'limite de curto-circuito, o critério não é avaliado — a corrente de '
            + 'trabalho NÃO é usada no lugar dele.'
          : 'Sem Isc do módulo não há como avaliar o curto-circuito.',
      }
    : {
        status: isc_operacao > lCurto ? STATUS_CORRENTE.INCOMPATIVEL : STATUS_CORRENTE.OK,
        isc_operacao, limite_a: lCurto, margem_a: _r(lCurto - isc_operacao),
        motivo: null,
      }

  // ── Operação: excesso é condição técnica, não impedimento ─────────────────
  const operacao = impp_total === null || lTrab === null
    ? {
        status: STATUS_CORRENTE.NAO_AVALIADO,
        impp_total, limite_a: lTrab, margem_a: null,
        motivo: impp_total === null
          ? 'O módulo não declara `impp`; a corrente de curto-circuito não '
            + 'substitui a de operação.'
          : 'O catálogo não declara a corrente máxima de trabalho da entrada.',
      }
    : {
        status: impp_total > lTrab ? STATUS_CORRENTE.ATENCAO : STATUS_CORRENTE.OK,
        impp_total, limite_a: lTrab, margem_a: _r(lTrab - impp_total),
        motivo: null,
      }

  // Limite herdado de outro MPPT não é o deste: não aprova nem reprova. Fica não
  // avaliado, dizendo se passou ou não do valor de referência.
  for (const [c, herdado, campo] of [[curto, curtoHerdado, 'curto-circuito'], [operacao, trabalhoHerdado, 'operação']]) {
    if (herdado && c.status !== STATUS_CORRENTE.NAO_AVALIADO) {
      const passou = c.status !== STATUS_CORRENTE.OK
      c.status = STATUS_CORRENTE.NAO_AVALIADO
      c.motivo = `O catálogo não declara o limite de ${campo} deste MPPT; ${c.limite_a} A é de outro MPPT do inversor`
        + `${passou ? ' e a corrente passa dele' : ''}. Falta o valor da ficha para este MPPT.`
    }
  }

  const status = curto.status === STATUS_CORRENTE.INCOMPATIVEL
    ? STATUS_CORRENTE.INCOMPATIVEL
    : operacao.status === STATUS_CORRENTE.ATENCAO
      ? STATUS_CORRENTE.ATENCAO
      : curto.status === STATUS_CORRENTE.NAO_AVALIADO
        || operacao.status === STATUS_CORRENTE.NAO_AVALIADO
        ? STATUS_CORRENTE.NAO_AVALIADO
        : STATUS_CORRENTE.OK

  return { operacao, curto_circuito: curto, status }
}

export default { STATUS_CORRENTE, classificarCorrenteCC }
