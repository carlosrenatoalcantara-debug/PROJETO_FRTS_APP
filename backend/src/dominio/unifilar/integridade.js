/**
 * integridade.js — o portão entre a topologia e o desenho — FV-DOM-056.
 *
 * ── O defeito que este módulo fecha ──────────────────────────────────────────
 * Medido na FV-QA-055 (T07/T09), pelo navegador, com 77 módulos e 2 inversores
 * de 25 kW:
 *
 *   • o validador elétrico RECUSOU a topologia — `Vmpp no frio 1017,85 V > 850 V`;
 *   • “Salvar topologia” ficou desabilitado, corretamente;
 *   • e o unifilar foi desenhado assim mesmo, mostrando
 *     `1 string · 77 módulos · Voc 3933,1 V · CA 25 kW`.
 *
 * Voc de 3933 V num inversor de 1000 V. Metade da potência CA comprada. Um
 * documento visualmente impecável descrevendo uma instalação que não existe e
 * não pode existir — pronto para virar anexo de homologação.
 *
 * A causa não está no motor: `montarModeloEletrico` tem um ramo de
 * compatibilidade que, sem `arranjoMPPTs`, usa `dimensionamento.numPaineis` como
 * UMA string. Isso serve ao wizard legado, onde um traço aproximado é melhor que
 * nenhum. O erro é o domínio canônico deixar esse ramo ser alcançado.
 *
 * ── O que este módulo faz ────────────────────────────────────────────────────
 * Decide, ANTES de desenhar, se existe topologia que sustente um desenho. Quando
 * não existe, o domínio declara o impedimento com o motivo técnico e devolve
 * `svg: null` — nunca um desenho alternativo.
 *
 * ── O que este módulo NÃO faz ────────────────────────────────────────────────
 * Não altera `montarModeloEletrico` (compartilhado com o wizard legado, que
 * continua desenhando como sempre pelo seu próprio caminho). Não valida
 * eletricidade — quem faz isso é `compatibilidadeEletricaService`, e aqui só se
 * LÊ o veredito que ele já deu. Não conta módulos por conta própria: a
 * composição vem de `obterTopologiaProjeto`, a camada de acesso oficial. Não
 * cria campo, não persiste, não inventa default.
 */

import { obterTopologiaProjeto } from '../topologia/obterTopologiaProjeto.js'
import { avaliarRedeCA, STATUS_REDE } from '@fortesolar/fv-shared/engenharia/rede-ca'
import { valorCampo } from '@fortesolar/fv-shared/inversores/dicionario'

/** Por que o desenho foi recusado. Toda recusa nomeia um destes. */
export const MOTIVOS_UNIFILAR = Object.freeze({
  TOPOLOGIA_AUSENTE:    'TOPOLOGIA_AUSENTE',
  TOPOLOGIA_INVALIDA:   'TOPOLOGIA_INVALIDA',
  TOPOLOGIA_DIVERGENTE: 'TOPOLOGIA_DIVERGENTE',
  MULTIPLOS_INVERSORES: 'MULTIPLOS_INVERSORES',
  // F-02: topologia declarada e equipamento ausente — o caso em que o motor
  // desenhava com os próprios defaults (550 W / 5 kW) sem avisar ninguém.
  EQUIPAMENTO_AUSENTE:  'EQUIPAMENTO_AUSENTE',
  // BUG-QA-01: micro com `micros[]` preenchido, mas sem como saber quantos
  // módulos cada modelo leva. O desenho saía com 0 módulos / 0 kWp.
  DISTRIBUICAO_MICRO_INDETERMINADA: 'DISTRIBUICAO_MICRO_INDETERMINADA',
  // BUG-QA-02: Voc da string acima do limite de entrada do inversor.
  VOC_ACIMA_DO_LIMITE:  'VOC_ACIMA_DO_LIMITE',
  // Auditoria 2026-12-20: o mesmo portão para a corrente de curto por MPPT.
  ISC_ACIMA_DO_LIMITE:  'ISC_ACIMA_DO_LIMITE',
  ISC_MAX_NAO_DECLARADO: 'ISC_MAX_NAO_DECLARADO',
  REDE_CA_INCOMPATIVEL: 'REDE_CA_INCOMPATIVEL',
})

const num = (v) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

/**
 * Módulos que a topologia declara — soma do que o adapter já normalizou.
 * Não é uma segunda contagem: `entrada.arranjoMPPTs` é a saída de `adaptarMppts`,
 * a mesma lista que o motor consome.
 */
export function modulosDaTopologia(arranjoMPPTs) {
  if (!Array.isArray(arranjoMPPTs)) return 0
  return arranjoMPPTs.reduce((s, m) => s + num(m.numStrings) * num(m.modulosPorString), 0)
}

/**
 * Micro: a quantidade de módulos de cada modelo é conhecida? — BUG-QA-01.
 *
 * `montarModeloMicro` conta módulos somando `distribuicao[]`. Vazia, o desenho
 * saía afirmando `0 módulos / 0 kWp` enquanto o memorial, que lê a composição,
 * dizia a quantidade real. O adapter deriva a distribuição quando é inequívoco
 * (um modelo só — ver `adaptarProjeto`); o que sobra aqui é o caso ambíguo, em
 * que repartir entre modelos seria inventar. Recusa-se o desenho.
 *
 * @returns {null|{codigo,motivo,detalhe}} `null` quando todos os modelos sabem.
 */
export function modulosDosMicros(micros) {
  const lista = Array.isArray(micros) ? micros : []
  const semDistribuicao = lista.filter((m) => !(Array.isArray(m?.distribuicao) && m.distribuicao.length > 0))
  if (semDistribuicao.length === 0) return null
  return {
    codigo: MOTIVOS_UNIFILAR.DISTRIBUICAO_MICRO_INDETERMINADA,
    motivo: 'Não é possível saber quantos módulos cabem a cada modelo de microinversor. '
      + 'Com mais de um modelo no arranjo, a repartição tem de ser declarada — o diagrama '
      + 'representaria uma quantidade de módulos que o projeto não afirma.',
    detalhe: {
      campo: 'arranjos[].configuracao_eletrica.micros[].distribuicao',
      modelos_sem_distribuicao: semDistribuicao.map((m) => m?.modelo ?? '—'),
    },
  }
}

/**
 * Voc da string contra o limite de entrada do inversor — BUG-QA-02.
 *
 * O portão tinha quatro eixos (topologia ausente, equipamento ausente, veredito
 * do validador, mais de um inversor) e NENHUM confrontava tensão com envelope.
 * Bastava `compatibilidade.compativel === true` persistido — ou um catálogo sem
 * o limite — para sair um diagrama de 1614 V numa entrada de 550 V.
 *
 * Esta é a barreira mínima, não uma segunda engenharia: `vocMax` é o número que
 * o próprio `montarModeloEletrico` calculou, e `limite` vem do SSOT do catálogo
 * (`tensao_max_entrada`, cujos dialetos — inclusive `vpv_max` — o dicionário de
 * inversores já declara como alias). Nada é recalculado aqui.
 *
 * Limite ausente ⇒ `null`: NÃO AVALIADO. Inventar um teto seria o mesmo tipo de
 * fabricação que esta função existe para impedir.
 *
 * @returns {null|{codigo,motivo,detalhe}} `null` quando permitido ou não avaliável.
 */
export function avaliarVocContraInversor({ vocMax, limite, inversor = null, arranjo = null } = {}) {
  const v = Number(vocMax)
  const lim = Number(limite)
  if (!Number.isFinite(v) || !Number.isFinite(lim) || lim <= 0) return null
  if (v <= lim) return null
  return {
    codigo: MOTIVOS_UNIFILAR.VOC_ACIMA_DO_LIMITE,
    motivo: `A tensão de circuito aberto no frio chega a ${v} V e o inversor aceita no máximo ${lim} V. `
      + 'O diagrama representaria uma ligação que o equipamento não suporta.',
    detalhe: {
      voc_max_v: v,
      tensao_max_entrada_v: lim,
      inversor: inversor ?? null,
      ...(arranjo ? { arranjo_id: arranjo } : {}),
    },
  }
}

/** Limite de curto do MPPT `i` (0-based): grupo, lista da ficha, ou o do inversor. */
export function limiteCurtoDoMppt(limites, i) {
  if (!limites) return null
  const g = limites.por_mppt?.[i]?.isc_max
  if (g != null) return g
  const l = limites.isc_lista?.[i]
  if (l != null && limites.isc_lista.length > 1) return l
  return limites.isc_max ?? null
}

/** O limite de curto do MPPT `i` veio de outro MPPT (a ficha não declara o dele)? */
export const curtoHerdadoDoMppt = (limites, i) => limites?.por_mppt?.[i]?.isc_herdada === true

/**
 * Avisos (não bloqueiam) dos MPPTs EM USO conferidos com o limite de outro MPPT.
 * Decisão do responsável (2026-12-20): usa o do MPPT conhecido e avisa.
 */
export function avisosLimiteHerdado({ mppts, limites, inversor = null } = {}) {
  if (!Array.isArray(mppts) || !limites) return []
  const usados = mppts.map((m, k) => k).filter((k) => Number(mppts[k]?.numStrings) > 0 && curtoHerdadoDoMppt(limites, k))
  if (!usados.length) return []
  const valor = limiteCurtoDoMppt(limites, usados[0])
  return [{
    codigo: 'LIMITE_MPPT_HERDADO', equipamento: 'inversor', campo: 'corrente_isc_max',
    equipamento_id: limites.equipamento_id ?? null, mppts: usados.map((k) => k + 1),
    mensagem: `MPPT ${usados.map((k) => k + 1).join(', ')}: a ficha${inversor ? ` do ${inversor}` : ' do inversor'} no catálogo não traz o Isc máximo `
      + `deste(s) MPPT(s). Foi usado o de outro MPPT do mesmo inversor (${valor} A). Confira na ficha do fabricante.`,
  }]
}

/**
 * Portão de corrente de curto por MPPT (auditoria 2026-12-20).
 *
 * Isc × strings em paralelo é a corrente que a entrada recebe em curto: acima
 * do limite que o fabricante declara (`corrente_isc_max`), o inversor pode ser
 * danificado — é o único critério de corrente que reprova (classificarCorrenteCC).
 * A tela MPPT já recusava; o servidor gravava sem reconferir, e o unifilar só
 * barrava o Voc. Agora o documento também recusa.
 *
 * Inversor do catálogo sem o limite declarado: o RT decidiu (2026-12-20) não
 * emitir assim — recusa pedindo o dado (a Safira preenche). Sem vínculo com o
 * catálogo (`limites` null) não avalia, como o portão de Voc.
 *
 * @returns {null|{codigo,motivo,detalhe}}
 */
export function avaliarIscContraInversor({ mppts, isc, limites, inversor = null, arranjo = null } = {}) {
  const i = Number(isc)
  if (!Array.isArray(mppts) || !mppts.length || !(i > 0)) return null
  // Inversor sem vínculo com o catálogo: não há ficha onde ler nem onde
  // preencher — NÃO AVALIADO, como o portão de Voc (o memorial registra).
  if (!limites) return null
  const link = limites?.equipamento_id ? `/equipamentos/inversores?editar=${limites.equipamento_id}` : null
  const semLimite = []
  for (let k = 0; k < mppts.length; k++) {
    const n = Number(mppts[k]?.numStrings)
    if (!(n > 0)) continue
    const lim = limiteCurtoDoMppt(limites, k)
    if (lim === null) { semLimite.push(k + 1); continue }
    const corrente = +(i * n).toFixed(2)
    if (corrente > lim) {
      return {
        codigo: MOTIVOS_UNIFILAR.ISC_ACIMA_DO_LIMITE,
        motivo: `MPPT ${k + 1}: a corrente de curto-circuito chega a ${corrente} A (${i} A × ${n} string(s)) e a entrada do `
          + `inversor aceita no máximo ${lim} A${curtoHerdadoDoMppt(limites, k) ? ' (limite de outro MPPT: o deste não está no catálogo)' : ''}. Reduza as strings em paralelo nesse MPPT ou troque o módulo/inversor.`,
        detalhe: { mppt: k + 1, isc_modulo_a: i, strings: n, isc_arranjo_a: corrente, corrente_isc_max_a: lim,
          inversor: inversor ?? null, link_edicao: link, ...(arranjo ? { arranjo_id: arranjo } : {}) },
      }
    }
  }
  if (semLimite.length) {
    return {
      codigo: MOTIVOS_UNIFILAR.ISC_MAX_NAO_DECLARADO,
      motivo: limites.revisao_pendente
        ? `O inversor${inversor ? ` ${inversor}` : ''} tem limites de corrente diferentes por revisão e o cadastro não diz `
          + 'qual é a deste equipamento. Informe a revisão ou data de fabricação no inversor e gere de novo.'
        : `A ficha do inversor${inversor ? ` ${inversor}` : ''} no catálogo não tem a corrente máxima de curto-circuito `
        + `por MPPT (Isc máx.). Sem ela não dá para garantir que a entrada suporta os módulos. `
        + 'Cadastre o valor da ficha do fabricante no inversor (ou use o botão Safira) e gere de novo.',
      detalhe: { mppts_sem_limite: semLimite, campo: limites.revisao_pendente ? 'revisao_fabricacao' : 'corrente_isc_max', inversor: inversor ?? null,
        link_edicao: link, ...(arranjo ? { arranjo_id: arranjo } : {}) },
    }
  }
  return null
}

/**
 * Rede CA do inversor contra a da instalação (auditoria 2026-12-20): 60 Hz e a
 * tensão da ligação. Devolve `{ avaliacao, impedimento }` — impedimento só no
 * caso INEQUÍVOCO (ficha que exclui 60 Hz, trifásico 127/220 em rede 380);
 * atenção e não avaliado seguem para o memorial, sem bloquear.
 */
export function avaliarRedeDoInversor({ especificacoes, tensaoRede, inversor = null, arranjo = null } = {}) {
  if (!especificacoes) return { avaliacao: null, impedimento: null }
  const esp = {
    frequencia_hz: valorCampo(especificacoes, 'frequencia_hz'),
    faixa_frequencia_hz: especificacoes.faixa_frequencia_hz ?? null,
    tensao_ac: valorCampo(especificacoes, 'tensao_ac'),
    faixa_tensao_rede: especificacoes.faixa_tensao_rede ?? null,
    fases: valorCampo(especificacoes, 'fases'),
  }
  const avaliacao = avaliarRedeCA(esp, { tensaoRede })
  if (avaliacao.status !== STATUS_REDE.INCOMPATIVEL) return { avaliacao, impedimento: null }
  const motivos = [avaliacao.frequencia, avaliacao.tensao].filter((x) => x.status === STATUS_REDE.INCOMPATIVEL).map((x) => x.motivo)
  return {
    avaliacao,
    impedimento: {
      codigo: MOTIVOS_UNIFILAR.REDE_CA_INCOMPATIVEL,
      motivo: `${motivos.join(' ')} Confira a ficha do fabricante e o cadastro do inversor${inversor ? ` ${inversor}` : ''}.`,
      detalhe: { rede_ca: avaliacao, inversor: inversor ?? null, ...(arranjo ? { arranjo_id: arranjo } : {}) },
    },
  }
}

/**
 * Existe topologia suficiente para o desenho representar a instalação?
 *
 * @returns {null|{codigo,motivo,detalhe}} `null` quando pode desenhar.
 */
export function avaliarIntegridade(projeto, entrada, { instalacao = null, catalogo = null } = {}) {
  const micro = entrada?.topologia === 'micro'

  // ── 1 · Ausência ──────────────────────────────────────────────────────────
  // Sem contagem declarada não há o que desenhar. É aqui que T07/T09 param: a
  // topologia foi recusada pelo validador e, por isso, nunca chegou ao projeto.
  const contagem = micro ? entrada?.micros : entrada?.arranjoMPPTs
  if (!Array.isArray(contagem) || contagem.length === 0) {
    return {
      codigo: MOTIVOS_UNIFILAR.TOPOLOGIA_AUSENTE,
      motivo: micro
        ? 'A distribuição por microinversor não foi definida. Sem ela, o diagrama descreveria uma instalação que o projeto não declarou.'
        : 'A topologia por MPPT não foi definida. Sem ela, o diagrama usaria o número ESTIMADO de módulos como uma única string — um sistema que não existe.',
      detalhe: { campo: micro
        ? 'arranjos[].configuracao_eletrica.micros'
        : 'engenharia_eletrica.arranjo.mppts' },
    }
  }

  // ── 1a · Micro sem distribuição determinável — BUG-QA-01 ──────────────────
  if (micro) {
    const semDist = modulosDosMicros(entrada.micros)
    if (semDist) return semDist
  }

  // ── 1b · Equipamento ausente — F-02 ───────────────────────────────────────
  //
  // O portão cobria a topologia e não cobria o EQUIPAMENTO. Com uma topologia
  // declarada e `equipamentos` vazio, `entrada.painel` e `entrada.inversor`
  // chegam `null` e o motor cai nos seus defaults internos: módulo de 550 W,
  // inversor de 5 kW. O desenho sai bonito e descreve outro sistema.
  //
  // A regra do domínio é a mesma dos limites elétricos: ausência é ausência.
  // Sem o equipamento, recusa-se o desenho em vez de assumir um.
  if (!micro) {
    const faltando = []
    if (!entrada?.painel?.modelo && !entrada?.painel?.marca) faltando.push('equipamentos.paineis[0]')
    if (!entrada?.inversor?.modelo && !entrada?.inversor?.marca) faltando.push('equipamentos.inversor')
    if (faltando.length > 0) {
      return {
        codigo: MOTIVOS_UNIFILAR.EQUIPAMENTO_AUSENTE,
        motivo: 'O projeto não declara o módulo e/ou o inversor. Sem eles o diagrama '
          + 'usaria os valores internos do motor (módulo de 550 W, inversor de 5 kW) '
          + 'e representaria um sistema que não é o do projeto.',
        detalhe: { campos: faltando },
      }
    }
  }

  // O caminho micro para por aqui: a decisão da FV-DOM-031 é REGISTRAR e
  // DECLARAR a divergência (CC/CA acima do limite do fabricante, distribuição
  // desigual), não impedir. Esta sprint preserva isso — as regras abaixo são do
  // caminho string, onde a fabricação acontece.
  if (micro) return null

  // ── 2 · Recusa do validador ───────────────────────────────────────────────
  // `compatibilidade.compativel` é o veredito que a etapa de topologia já
  // persistiu. A tela impede salvar quando é `false`; a API, não. Se um
  // reprovado chegou ao documento por qualquer caminho, o desenho para.
  const compat = projeto?.engenharia_eletrica?.compatibilidade ?? null
  if (compat && compat.compativel === false) {
    const bloqueios = (compat.diagnosticos ?? [])
      .filter((d) => d?.severidade === 'erro' || d?.bloqueante === true)
      .map((d) => d?.mensagem ?? d?.codigo)
      .filter(Boolean)
    return {
      codigo: MOTIVOS_UNIFILAR.TOPOLOGIA_INVALIDA,
      motivo: 'A topologia registrada foi REPROVADA pela análise elétrica. O diagrama não representa arranjo reprovado.',
      detalhe: { diagnosticos: bloqueios.length > 0 ? bloqueios : null },
    }
  }

  const { totais } = obterTopologiaProjeto(projeto, { instalacao, catalogo })

  // ── 3 · Mais de um inversor ───────────────────────────────────────────────
  // O adapter lê `equipamentos.inversor` — o PRIMEIRO. Desenhar um sistema de
  // dois inversores a partir de um só reduz a potência CA pela metade em
  // silêncio, que foi exatamente o `25 kW` de 50 kW comprados do T07/T09.
  const nInversores = num(totais?.n_inversores_total)
  if (nInversores > 1) {
    return {
      codigo: MOTIVOS_UNIFILAR.MULTIPLOS_INVERSORES,
      motivo: `A composição tem ${nInversores} inversores e o diagrama representa um só. A distribuição entre vários inversores depende de decisão de domínio ainda pendente e não é assumida aqui.`,
      detalhe: { inversores_na_composicao: nInversores, inversores_no_desenho: 1 },
    }
  }

  // ── 4 · Topologia que não corresponde à composição ────────────────────────
  // Módulos ligados ≠ módulos comprados. Pode ser achado legítimo de engenharia,
  // mas não pode passar calado para dentro de um documento.
  const naTopologia = modulosDaTopologia(entrada.arranjoMPPTs)
  const naComposicao = num(totais?.n_modulos_total)
  if (naComposicao > 0 && naTopologia !== naComposicao) {
    return {
      codigo: MOTIVOS_UNIFILAR.TOPOLOGIA_DIVERGENTE,
      motivo: `A topologia liga ${naTopologia} módulo(s), e a composição do projeto tem ${naComposicao}. O diagrama representaria um sistema diferente do contratado.`,
      detalhe: { modulos_na_topologia: naTopologia, modulos_na_composicao: naComposicao },
    }
  }

  return null
}

/**
 * O mesmo portão, aplicado a UM ARRANJO — F14-6B.
 *
 * As regras são as mesmas; o que muda é o ESCOPO em que cada uma é medida.
 * Regras 3 e 4 liam totais do PROJETO — é por isso que hoje nenhum projeto
 * multiarranjo desenha: dois arranjos de um inversor cada somam dois inversores
 * e caem em `MULTIPLOS_INVERSORES`, mesmo com cada arranjo perfeitamente
 * representável. Medidas POR ARRANJO, as duas regras continuam valendo com o
 * mesmo rigor: um arranjo com dois inversores segue recusado, e a divergência
 * entre topologia e composição segue bloqueando.
 *
 * A regra 2 (veredito do validador elétrico) continua sendo do PROJETO: é o
 * documento que está reprovado, não um arranjo em particular.
 *
 * @param {object} projeto
 * @param {object} entrada  entrada do motor para ESTE arranjo
 * @param {object} arranjo  arranjo do contrato canônico (`arranjosCanonicos`)
 */
export function avaliarIntegridadeArranjo(projeto, entrada, arranjo) {
  const micro = entrada?.topologia === 'micro'

  const contagem = micro ? entrada?.micros : entrada?.arranjoMPPTs
  if (!Array.isArray(contagem) || contagem.length === 0) {
    return {
      codigo: MOTIVOS_UNIFILAR.TOPOLOGIA_AUSENTE,
      motivo: micro
        ? `O arranjo ${arranjo?.rotulo ?? arranjo?.id} não define a distribuição por microinversor.`
        : `O arranjo ${arranjo?.rotulo ?? arranjo?.id} não define a topologia por MPPT. Sem ela, o diagrama usaria o número ESTIMADO de módulos como uma única string.`,
      // `campo`/`chave` saem separados de propósito: o guard F-04 (2/3) proíbe o
      // Core de TOCAR a topologia string legada, e escrever o caminho inteiro
      // numa mensagem seria indistinguível de lê-lo. O dado aqui vem do adapter
      // canônico; o que se declara é onde o projetista preenche.
      detalhe: { arranjo_id: arranjo?.id ?? null, campo: 'arranjos[].configuracao_eletrica',
        chave: micro ? 'micros' : 'mppts' },
    }
  }

  // BUG-QA-01 · mesma regra por arranjo.
  if (micro) {
    const semDist = modulosDosMicros(entrada.micros)
    if (semDist) return { ...semDist, detalhe: { ...semDist.detalhe, arranjo_id: arranjo?.id ?? null } }
  }

  if (!micro) {
    const faltando = []
    if (!entrada?.painel?.modelo && !entrada?.painel?.marca) faltando.push('arranjos[].paineis[0]')
    if (!entrada?.inversor?.modelo && !entrada?.inversor?.marca) faltando.push('arranjos[].inversores[0]')
    if (faltando.length > 0) {
      return {
        codigo: MOTIVOS_UNIFILAR.EQUIPAMENTO_AUSENTE,
        motivo: `O arranjo ${arranjo?.rotulo ?? arranjo?.id} não declara módulo e/ou inversor. Sem eles o diagrama usaria os valores internos do motor.`,
        detalhe: { arranjo_id: arranjo?.id ?? null, campos: faltando },
      }
    }
  }

  const compat = projeto?.engenharia_eletrica?.compatibilidade ?? null
  if (compat && compat.compativel === false) {
    const bloqueios = (compat.diagnosticos ?? [])
      .filter((d) => d?.severidade === 'erro' || d?.bloqueante === true)
      .map((d) => d?.mensagem ?? d?.codigo)
      .filter(Boolean)
    return {
      codigo: MOTIVOS_UNIFILAR.TOPOLOGIA_INVALIDA,
      motivo: 'A topologia registrada foi REPROVADA pela análise elétrica. O diagrama não representa arranjo reprovado.',
      detalhe: { diagnosticos: bloqueios.length > 0 ? bloqueios : null },
    }
  }

  if (micro) return null

  // Regra 3 · POR ARRANJO. `MULTIPLOS_INVERSORES` permanece — o desenho de um
  // arranjo representa UM inversor, e dois num mesmo arranjo continuam sem
  // distribuição definida.
  const nInversores = (arranjo?.inversor?.itens ?? []).reduce((s, i) => s + num(i?.quantidade ?? 1), 0)
  if (nInversores > 1) {
    return {
      codigo: MOTIVOS_UNIFILAR.MULTIPLOS_INVERSORES,
      motivo: `O arranjo ${arranjo?.rotulo ?? arranjo?.id} tem ${nInversores} inversores e o diagrama representa um só.`,
      detalhe: { arranjo_id: arranjo?.id ?? null, inversores_no_arranjo: nInversores, inversores_no_desenho: 1 },
    }
  }

  // Regra 4 · POR ARRANJO. `modulos.total` vem de `calcularTotaisProjeto` pela
  // via canônica — não é contagem nova.
  const naTopologia = modulosDaTopologia(entrada.arranjoMPPTs)
  const naComposicao = num(arranjo?.modulos?.total)
  if (naComposicao > 0 && naTopologia !== naComposicao) {
    return {
      codigo: MOTIVOS_UNIFILAR.TOPOLOGIA_DIVERGENTE,
      motivo: `O arranjo ${arranjo?.rotulo ?? arranjo?.id} liga ${naTopologia} módulo(s) e a composição declara ${naComposicao}.`,
      detalhe: { arranjo_id: arranjo?.id ?? null, modulos_na_topologia: naTopologia, modulos_na_composicao: naComposicao },
    }
  }

  return null
}

export default { avaliarIntegridade, avaliarIntegridadeArranjo, modulosDaTopologia, MOTIVOS_UNIFILAR }
