/**
 * composicaoUnifilar.js — view-model do Unifilar POR ARRANJO — F14-6B.
 *
 * O unifilar nasceu singular: um painel, um inversor, uma topologia por projeto
 * (`adaptarProjeto.js` impõe isso em quatro pontos). Este módulo não reescreve o
 * unifilar nem troca a fonte canônica — ele DERIVA, dos mesmos dados, a
 * composição que o desenho multiarranjo precisa: uma entrada elétrica por
 * arranjo, mais o que é do projeto (ligação, tensão, UF, cliente).
 *
 * ── De onde vem cada coisa ──────────────────────────────────────────────────
 *   projeto  → `adaptarProjetoParaUnifilar` (o adapter legado, sem alteração)
 *   arranjos → `arranjosCanonicos` (F14-IMP/F14-3A), a resolução única de
 *              topologia e equipamento por arranjo
 *
 * Nenhum campo é lido duas vezes por caminhos diferentes: não há segunda fonte
 * de verdade aqui. O que este arquivo acrescenta é a COMPOSIÇÃO.
 *
 * ── Modo ────────────────────────────────────────────────────────────────────
 *   single            1 arranjo (ou nenhum, no modelo singular legado) — a
 *                     entrada é IDÊNTICA à do caminho legado
 *   multi             N arranjos, todos da mesma topologia
 *   nao_representavel o desenho não pode representar o projeto; `motivo` diz
 *                     por quê. Não se escolhe um arranjo, não se classifica o
 *                     projeto inteiro pela maioria.
 *
 * INV-58: nada aqui é persistido — é derivação pura de `projeto`.
 */
import { montarModeloEletrico } from '@fortesolar/fv-shared/engenharia/normativa'
import { montarModeloOtimizador } from '@fortesolar/fv-shared/engenharia/otimizadores'
import { lerModulo } from '@fortesolar/fv-shared/modulos'
// BUG-QA-02: leitura canônica do envelope do inversor, com os dialetos que o
// dicionário já declara (`vpv_max` entre eles).
import { valorCampo } from '@fortesolar/fv-shared/inversores/dicionario'
import { limitesPorMppt, listaCorrentes, situacaoRevisao } from '@fortesolar/fv-shared/inversores'
import { arranjosCanonicos } from '../topologia/arranjosCanonicos.js'
import { obterTopologiaProjeto } from '../topologia/obterTopologiaProjeto.js'
import {
  adaptarProjetoParaUnifilar,
  adaptarMppts,
  adaptarPainelDe,
  microsDoArranjo,
  ehMicroPorEquipamento,
  ehOtimizadorPorEquipamento,
} from './adaptarProjeto.js'

export const MODO = Object.freeze({
  SINGLE: 'single',
  MULTI: 'multi',
  NAO_REPRESENTAVEL: 'nao_representavel',
})

export const MOTIVO_COMPOSICAO = Object.freeze({
  /** Decisão F14-6B: topologia mista não é suportada — e não se escolhe uma. */
  TOPOLOGIA_MISTA_NAO_SUPORTADA: 'TOPOLOGIA_MISTA_NAO_SUPORTADA',
  /** 2026-12-21: com otimizador a string não segue a regra de Voc — não se desenha como string.
   *  2026-12-22 (parte 2): só para o que o motor de otimizador não recebe — projeto sem `arranjos[]`. */
  OTIMIZADOR_NAO_SUPORTADO: 'OTIMIZADOR_NAO_SUPORTADO',
})

const _n = (v) => {
  if (v === null || v === undefined || v === '') return null
  const x = Number(v)
  return Number.isFinite(x) ? x : null
}

/**
 * Inversor do arranjo, no formato que o motor espera.
 *
 * `nMppts` vem da topologia que o próprio arranjo tem — nunca de
 * `engenharia_eletrica.arranjo`, que é UMA por projeto e num multiarranjo não
 * tem dono (FONTE.LEGACY_TOPOLOGIA / ESTADO_DADO.AMBIGUO no adapter canônico).
 */
function inversorDoArranjo(bruto, canonico) {
  const i = bruto ?? null
  const vazio = !i || (!i.marca && !i.fabricante && !i.modelo && !i.potencia_kw)
  if (vazio) return null
  const nMppts = canonico?.topologia?.mppts?.length || null
  return {
    marca: i.marca ?? i.fabricante ?? null,
    modelo: i.modelo ?? null,
    potenciaKW: _n(i.potencia_kw),
    tipo: i.tipo ?? null,
    nMppts,
  }
}

/**
 * Limite de tensão de entrada do inversor, pelo SSOT — BUG-QA-02.
 *
 * `valorCampo(esp, 'tensao_max_entrada')` resolve os DIALETOS que o dicionário
 * de inversores já declara como alias do campo canônico — inclusive `vpv_max`,
 * que é a chave dos registros legados do catálogo. Não é alias novo nem
 * equivalência inventada aqui: é o mesmo caminho de leitura do resto do domínio.
 *
 * `null` quando não há vínculo de catálogo ou o campo não existe. Ausência é
 * ausência: o portão trata como NÃO AVALIADO, nunca como teto arbitrado.
 */
/**
 * Módulo do arranjo completado pelo CATÁLOGO (2026-12-06, item 9): o que o
 * projeto gravou vale; o que falta vem da ficha do equipamento. Nada é
 * suposto — o que nem um nem outro tem fica `null` e o motor estrito recusa.
 */
function _painelComCatalogo(painel, bruto, modulosCatalogo) {
  if (!painel) return painel
  const id = bruto?.equipamento_id ? String(bruto.equipamento_id) : null
  const eq = id ? modulosCatalogo?.[id] ?? null : null
  const cat = eq ? lerModulo(eq) : {}
  return {
    ...painel,
    equipamento_id: id,
    voc: painel.voc ?? _n(cat.voc),
    vmpp: painel.vmpp ?? _n(cat.vmpp),
    isc: painel.isc ?? _n(cat.isc),
    potenciaW: painel.potenciaW ?? _n(cat.potencia_w),
    coef_temp_voc: painel.coef_temp_voc ?? _n(cat.coef_temp_voc),
    temp_noct: painel.temp_noct ?? _n(cat.temp_noct),
    fusivel_serie_max: painel.fusivel_serie_max ?? _n(eq?.especificacoes?.fusivel_serie_max),
  }
}

/** Inversor com a corrente CA MÁXIMA da ficha (item 8) e o id para o link de edição. */
function _inversorComCatalogo(inversor, bruto, inversoresCatalogo) {
  if (!inversor) return inversor
  const id = bruto?.equipamento_id ? String(bruto.equipamento_id) : null
  const eq = id ? inversoresCatalogo?.[id] ?? null : null
  // Catálogo primeiro; senão a ficha copiada no próprio item do projeto.
  const iac = (eq ? _n(valorCampo(eq.especificacoes ?? {}, 'corrente_ac_saida')) : null)
    ?? _n(bruto?.corrente_ac_saida ?? bruto?.especificacoes?.corrente_ac_saida)
  return { ...inversor, equipamento_id: id, correnteAcMax: iac !== null && iac > 0 ? iac : null,
    potenciaKW: inversor.potenciaKW ?? (eq ? _n(valorCampo(eq.especificacoes ?? {}, 'potencia_kw')) : null) }
}

function _limiteTensaoEntrada(brutoInversor, inversoresCatalogo) {
  const ref = brutoInversor?.equipamento_id
  if (!ref) return null
  const eq = inversoresCatalogo?.[String(ref)]
  if (!eq) return null
  const v = _n(valorCampo(eq.especificacoes ?? {}, 'tensao_max_entrada'))
  return v !== null && v > 0 ? v : null
}

/**
 * Limites de CORRENTE por MPPT da ficha (auditoria 2026-12-20): o portão do
 * unifilar confere Isc × strings contra o limite de curto, como já faz com o Voc.
 * Com grupos de MPPT, um limite por MPPT; sem grupos, o do inversor para todos.
 * `isc_max: null` = a ficha não declara (o portão recusa — decisão do RT).
 */
function _limitesCorrente(brutoInversor, inversoresCatalogo) {
  const eq = brutoInversor?.equipamento_id ? inversoresCatalogo?.[String(brutoInversor.equipamento_id)] : null
  if (!eq) return null
  const esp = eq.especificacoes ?? {}
  // Limites que mudam com a revisão do produto, sem a revisão no cadastro: nenhum
  // é usado (2026-12-19) — o portão pede a revisão em vez de escolher uma.
  if (situacaoRevisao(esp).pendente) {
    return { equipamento_id: String(brutoInversor.equipamento_id), isc_max: null, isc_lista: [], corrente_max: null,
      por_mppt: null, revisao_pendente: true }
  }
  const pos = (v) => (Number.isFinite(v) && v > 0 ? v : null)
  const li = listaCorrentes(valorCampo(esp, 'corrente_isc_max'))
  const lc = listaCorrentes(valorCampo(esp, 'corrente_max_por_mppt'))
  return {
    equipamento_id: String(brutoInversor.equipamento_id),
    // Sem grupos: um valor só, ou um por MPPT quando a ficha lista vários ("32/16").
    isc_max: li.length ? pos(Math.max(...li)) : null,
    isc_lista: li.map(pos),
    corrente_max: lc.length ? pos(Math.max(...lc)) : null,
    por_mppt: limitesPorMppt(esp)?.map((l) => ({ isc_max: pos(l.isc_max), corrente_max: pos(l.corrente_max),
      isc_herdada: l.isc_herdada === true, corrente_herdada: l.corrente_herdada === true })) ?? null,
  }
}

/** Janela MPPT da ficha do inversor `{min, max}` (V); `null` sem cadastro. */
function _janelaMppt(brutoInversor, inversoresCatalogo) {
  const eq = brutoInversor?.equipamento_id ? inversoresCatalogo?.[String(brutoInversor.equipamento_id)] : null
  if (!eq) return null
  const esp = eq.especificacoes ?? {}
  const pos = (k) => { const v = _n(valorCampo(esp, k)); return v !== null && v > 0 ? v : null }
  const min = pos('tensao_mppt_min'); const max = pos('tensao_mppt_max')
  return min === null && max === null ? null : { min, max }
}

/**
 * Topologia de DESENHO do arranjo: `micro` ou `string`.
 *
 * Ordem: o fato estrutural resolvido pelo adapter canônico; depois a
 * classificação do EQUIPAMENTO do arranjo pelo dicionário canônico (FV-UX-038);
 * senão `string`, que é o default do caminho legado e não muda aqui.
 *
 * Topologias que o schema aceita mas que nenhum dos dois motores desenha
 * (`hibrido`, `bess`, `off-grid`) continuam caindo em `string`,
 * exatamente como hoje. Tratá-las é outra sprint; inaugurar uma recusa nova
 * aqui mudaria o comportamento de projetos que hoje desenham. `otimizador` é a
 * exceção (2026-12-21, decisão do usuário): a composição inteira é recusada.
 */
function topologiaDeDesenho(canonico, brutoInversor, bruto = null) {
  if (canonico?.topologia?.efetiva === 'micro') return 'micro'
  if (ehMicroPorEquipamento(brutoInversor ?? {})) return 'micro'
  if (arranjoComOtimizador(bruto, brutoInversor)) return 'otimizador'
  return 'string'
}

/** O arranjo trabalha com otimizador: declarado, ou o inversor só trabalha assim (SolarEdge). */
function arranjoComOtimizador(bruto, brutoInversor) {
  if (bruto?.topologia === 'otimizador') return true
  const inversores = bruto?.inversores?.length ? bruto.inversores : [brutoInversor]
  return inversores.some((x) => ehOtimizadorPorEquipamento(x ?? {}))
}

/**
 * Modelo elétrico do arranjo com otimizador (2026-12-22, parte 2): fichas do
 * catálogo para módulo, inversor e otimizador; nada suposto. Um modelo de
 * otimizador e um de inversor por arranjo — mais que isso é recusado.
 */
function _modeloOtimizador({ bruto, brutoInversor, painel, inversor, totalModulos, projetoVM, inversoresCatalogo, otimizadoresCatalogo }) {
  const recusa = (motivo) => ({ impedimento: { codigo: MOTIVO_COMPOSICAO.OTIMIZADOR_NAO_SUPORTADO, motivo, detalhe: null } })
  const ots = (bruto?.otimizadores ?? []).filter((o) => o?.modelo)
  if (!ots.length) return recusa('O arranjo usa inversor com otimizadores, mas a composição não tem otimizador. Escolha o otimizador na etapa Equipamentos.')
  if (new Set(ots.map((o) => `${o.marca ?? ''}|${o.modelo}|${o.modulos_por_otimizador ?? 1}`)).size > 1) {
    return recusa('O arranjo tem mais de um modelo ou ligação de otimizador. O motor calcula um modelo por arranjo: separe em arranjos.')
  }
  const modelosInv = new Set((bruto?.inversores ?? []).map((i) => i?.modelo).filter(Boolean))
  if (modelosInv.size > 1) return recusa('O arranjo tem mais de um modelo de inversor com otimizadores. Separe em arranjos.')
  const o = ots[0]
  const eqOt = o.equipamento_id ? otimizadoresCatalogo?.[String(o.equipamento_id)] ?? null : null
  const esp = eqOt?.especificacoes ?? {}
  const eqInv = brutoInversor?.equipamento_id ? inversoresCatalogo?.[String(brutoInversor.equipamento_id)] ?? null : null
  const espInv = eqInv?.especificacoes ?? {}
  const quantidade = (bruto?.inversores ?? []).reduce((s, i) => s + (_n(i?.quantidade) ?? 1), 0) || _n(brutoInversor?.quantidade) || 1
  const fasesTri = /trif/i.test(String(projetoVM.tipo_ligacao ?? ''))
  const t = Number(String(projetoVM.tensao ?? '').match(/\d+/)?.[0])
  const redeV = fasesTri ? (t === 220 || !t ? 380 : t) : (t || null)
  return montarModeloOtimizador({
    painel,
    totalModulos,
    inversor: { ...inversor, quantidade,
      tensaoMaxEntrada: _n(valorCampo(espInv, 'tensao_max_entrada')),
      potenciaMaxCCkWp: _n(espInv.potencia_max_entrada_cc) },
    otimizador: {
      marca: eqOt?.fabricante ?? o.marca ?? null, modelo: eqOt?.modelo ?? o.modelo, equipamento_id: o.equipamento_id ? String(o.equipamento_id) : null,
      ligacao: Number(o.modulos_por_otimizador) === 2 ? 2 : 1,
      potencia_w: _n(esp.potencia_w), tensao_max_entrada: _n(esp.tensao_max_entrada), corrente_isc_max: _n(esp.corrente_isc_max),
      corrente_max_saida: _n(esp.corrente_max_saida), modulos_max: _n(esp.modulos_max), inversor_min_kw: _n(esp.inversor_min_kw),
      quantidade_orcada: _n(o.quantidade),
    },
    dadosConsumo: { tipoLigacao: projetoVM.tipo_ligacao, tensao: projetoVM.tensao },
    redeV,
    uf: projetoVM.uf,
    temperaturas: projetoVM.temperaturas,
  })
}

/**
 * Composição do unifilar a partir do projeto.
 *
 * @param {object} projeto ProjetoFV (lean ou hidratado)
 * @param {object} [opts] `nomeCliente`, `moduloCatalogo`, `instalacao`, `catalogo`
 * @returns {{
 *   projeto: object, proveniencia: object, canonico: object,
 *   arranjos: Array<{id, ordem, rotulo, topologia, painel, inversor, micros,
 *                    arranjoMPPTs, dimensionamento, modeloEletrico}>,
 *   modo: string, motivo: string|null
 * }}
 */
/**
 * Corrente CA e fases de cada micro, lidas do CATÁLOGO (2026-12-01) — as mesmas
 * que a tela de microinversores usa para os ramais. Sem catálogo, ficam como
 * estão e o motor cai para potência ÷ tensão.
 */
function _comCatalogo(micros, inversoresCatalogo) {
  if (!Array.isArray(micros)) return micros
  return micros.map((m) => {
    const eq = inversoresCatalogo?.[String(m?.equipamento_id)] ?? null
    // Só `especificacoes` (SSOT): `specs_canonicas` é projeção relatada, nunca
    // fonte de engenharia (fontesDerivadasF10).
    const esp = eq?.especificacoes ?? {}
    const corrente = Number(esp.corrente_ac_saida)
    const fases = Number(esp.fases)
    return {
      ...m,
      corrente_ac_saida: Number.isFinite(corrente) && corrente > 0 ? corrente : (m.corrente_ac_saida ?? null),
      fases: Number.isFinite(fases) && fases > 0 ? fases : (m.fases ?? null),
      // Envelope de entrada da ficha — só leitura, para o memorial de cálculo.
      tensao_max_entrada: Number(esp.tensao_max_entrada) > 0 ? Number(esp.tensao_max_entrada) : (m.tensao_max_entrada ?? null),
      tensao_mppt_min: Number(esp.tensao_mppt_min) > 0 ? Number(esp.tensao_mppt_min) : (m.tensao_mppt_min ?? null),
      tensao_mppt_max: Number(esp.tensao_mppt_max) > 0 ? Number(esp.tensao_mppt_max) : (m.tensao_mppt_max ?? null),
      corrente_max_por_mppt: Number(esp.corrente_max_por_mppt) > 0 ? Number(esp.corrente_max_por_mppt) : (m.corrente_max_por_mppt ?? null),
    }
  })
}

export function composicaoUnifilarDoProjeto(projeto, opts = {}) {
  const { nomeCliente = null, moduloCatalogo = null, instalacao = null, catalogo = null,
    inversoresCatalogo = {}, otimizadoresCatalogo = {} } = opts
  // Módulos do catálogo por id. Quem só passou `moduloCatalogo` (o do 1º
  // painel) continua funcionando.
  const modulosCatalogo = { ...(opts.modulosCatalogo ?? {}) }
  if (moduloCatalogo?._id && !modulosCatalogo[String(moduloCatalogo._id)]) modulosCatalogo[String(moduloCatalogo._id)] = moduloCatalogo
  const { entrada, proveniencia } = adaptarProjetoParaUnifilar(projeto, { nomeCliente, moduloCatalogo })

  const canonico = arranjosCanonicos(projeto, { instalacao, catalogo })
  // Mesma lista, mesma ordem: `arranjosCanonicos` mapeia 1:1 sobre
  // `arranjos_normalizados`. O bruto é lido só para os campos que o contrato
  // canônico não carrega (`paineis[].id`, a chave do catálogo elétrico).
  const brutos = obterTopologiaProjeto(projeto, { instalacao, catalogo }).arranjos_normalizados ?? []

  // O que é do PROJETO, não do arranjo. `painelMicro` e `estrutura` seguem
  // aqui porque hoje são de projeto; virarem por arranjo é migração futura.
  const projetoVM = {
    nome: entrada.nome,
    nomeCliente: entrada.nomeCliente,
    tipo_ligacao: entrada.tipo_ligacao,
    tensao: entrada.tensao,
    distribuidora: entrada.distribuidora,
    uf: entrada.uf,
    temperaturas: entrada.temperaturas ?? null,
    estrutura: entrada.estrutura,
    painelMicro: entrada.painelMicro,
    dimensionamento: entrada.dimensionamento,
  }

  /**
   * Projeto SEM `arranjos[]` — o modelo singular legado.
   *
   * Recusar aqui seria uma regressão silenciosa: o projeto que guarda tudo em
   * `equipamentos` + `engenharia_eletrica.arranjo` desenha hoje, e continua
   * desenhando. Ele vira UM arranjo sem identidade, com a entrada do adapter
   * legado intacta; quem decide se há topologia suficiente continua sendo o
   * portão de integridade, que devolve `TOPOLOGIA_AUSENTE` como sempre.
   */
  const lista = canonico.arranjos
  if (lista.length === 0) {
    const unico = {
      id: null, ordem: 0, rotulo: null,
      topologia: entrada.topologia,
      painel: _painelComCatalogo(entrada.painel, projeto?.equipamentos?.paineis?.[0], modulosCatalogo),
      inversor: _inversorComCatalogo(entrada.inversor, projeto?.equipamentos?.inversor, inversoresCatalogo),
      micros: _comCatalogo(entrada.micros, inversoresCatalogo),
      arranjoMPPTs: entrada.arranjoMPPTs,
      dimensionamento: entrada.dimensionamento,
      modeloEletrico: null,
    }
    if (ehOtimizadorPorEquipamento(projeto?.equipamentos?.inversor ?? {})) {
      return { projeto: projetoVM, proveniencia, canonico, arranjos: [unico], modo: MODO.NAO_REPRESENTAVEL, motivo: MOTIVO_COMPOSICAO.OTIMIZADOR_NAO_SUPORTADO }
    }
    return { projeto: projetoVM, proveniencia, canonico, arranjos: [unico], modo: MODO.SINGLE, motivo: null }
  }
  const single = lista.length === 1

  const arranjos = lista.map((a, i) => {
    const bruto = brutos[i] ?? null
    const brutoInversor = bruto?.inversores?.[0] ?? (single ? projeto?.equipamentos?.inversor : null) ?? null
    const brutoPainel = bruto?.paineis?.[0] ?? (single ? projeto?.equipamentos?.paineis?.[0] : null) ?? null

    // Arranjo único: a entrada é a do caminho legado, campo a campo. O desenho
    // de todo projeto que hoje funciona continua byte a byte o mesmo — a
    // composição só muda o que hoje não é representado.
    const painel = _painelComCatalogo(single ? entrada.painel : adaptarPainelDe(brutoPainel), brutoPainel, modulosCatalogo)
    const inversor = _inversorComCatalogo(single ? entrada.inversor : inversorDoArranjo(brutoInversor, a), brutoInversor, inversoresCatalogo)
    const micros = _comCatalogo(single ? entrada.micros : microsDoArranjo(bruto), inversoresCatalogo)
    const arranjoMPPTs = single ? entrada.arranjoMPPTs : adaptarMppts({ mppts: a.topologia.mppts })

    // No multiarranjo, o dimensionamento do PROJETO somaria N vezes o mesmo
    // total. Cada arranjo declara o seu, derivado (F12: incompleto é `null`).
    const dimensionamento = single ? entrada.dimensionamento : {
      numPaineis: a.modulos.total || null,
      numStrings: arranjoMPPTs ? arranjoMPPTs.reduce((s, m) => s + m.numStrings, 0) : null,
      numInversores: a.inversor.itens.reduce((s, x) => s + (x.quantidade ?? 1), 0) || null,
      potenciaArredondada: a.potencia.cc_kwp,
    }

    // Arranjo único: a classificação é a do caminho legado, literalmente — a
    // ordem de precedência entre `equipamentos.inversor` e `arranjos[].inversores[0]`
    // difere, e num projeto que declara os dois com classificações diferentes
    // isso mudaria o motor que desenha. Compatibilidade antes de simetria.
    // Otimizador vence a classificação legada: o inversor SolarEdge não é string comum.
    const topologia = arranjoComOtimizador(bruto, brutoInversor) ? 'otimizador'
      : single ? entrada.topologia : topologiaDeDesenho(a, brutoInversor, bruto)

    // Micro tem modelo PRÓPRIO (`montarModeloMicro`); `montarModeloEletrico` é
    // do caminho string e não é montado para quem não o usa.
    const modeloEletrico = topologia === 'otimizador'
      ? _modeloOtimizador({ bruto, brutoInversor, painel, inversor, totalModulos: a.modulos?.total ?? null,
        projetoVM, inversoresCatalogo, otimizadoresCatalogo })
      : topologia === 'string'
      ? montarModeloEletrico({
        painel,
        inversor,
        arranjoMPPTs,
        dimensionamento,
        dadosConsumo: { tipoLigacao: projetoVM.tipo_ligacao, tensao: projetoVM.tensao },
        uf: projetoVM.uf,
        temperaturas: projetoVM.temperaturas,
        estrito: true,
      })
      : null

    return {
      id: a.id,
      ordem: a.ordem,
      rotulo: a.rotulo,
      topologia,
      painel,
      inversor,
      micros,
      arranjoMPPTs,
      dimensionamento,
      modeloEletrico,
      // BUG-QA-02 · limite de entrada do inversor DESTE arranjo, lido do SSOT.
      // `null` quando o catálogo não declara — e aí o portão não avalia.
      limiteTensaoEntrada: _limiteTensaoEntrada(brutoInversor, inversoresCatalogo),
      // Janela MPPT da ficha — só leitura, para o memorial conferir o Vmpp.
      janelaMppt: _janelaMppt(brutoInversor, inversoresCatalogo),
      // Limites de corrente por MPPT — portão de Isc e memorial.
      limitesCorrente: _limitesCorrente(brutoInversor, inversoresCatalogo),
      // Ficha do inversor (SSOT) — portão de rede CA (frequência e tensão).
      especificacoesInversor: (brutoInversor?.equipamento_id
        ? inversoresCatalogo?.[String(brutoInversor.equipamento_id)]?.especificacoes : null) ?? null,
    }
  })

  const topologias = [...new Set(arranjos.map((a) => a.topologia))]
  if (topologias.length > 1) {
    return { projeto: projetoVM, proveniencia, canonico, arranjos, modo: MODO.NAO_REPRESENTAVEL, motivo: MOTIVO_COMPOSICAO.TOPOLOGIA_MISTA_NAO_SUPORTADA }
  }

  return { projeto: projetoVM, proveniencia, canonico, arranjos, modo: single ? MODO.SINGLE : MODO.MULTI, motivo: null }
}

/**
 * A entrada dos motores para UM arranjo: o que é do projeto + o que é do arranjo.
 *
 * Vive aqui, e não em quem desenha, porque `dominio/potencia` precisa da MESMA
 * entrada para que a potência informada seja a que o unifilar desenha. Duas
 * montagens equivalentes seriam duas fórmulas esperando divergir.
 */
export function entradaDoArranjo(composicao, a) {
  return {
    ...composicao.projeto,
    topologia: a.topologia,
    painel: a.painel,
    inversor: a.inversor,
    micros: a.micros,
    arranjoMPPTs: a.arranjoMPPTs,
    dimensionamento: a.dimensionamento,
  }
}

export default composicaoUnifilarDoProjeto
