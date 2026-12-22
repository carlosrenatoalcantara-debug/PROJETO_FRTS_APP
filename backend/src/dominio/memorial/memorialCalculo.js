/**
 * Memorial de cálculo do sistema FV — 2026-12-07.
 *
 * PURO. Não calcula nada novo: descreve, passo a passo, o MESMO modelo elétrico
 * que o unifilar desenha (`gerarUnifilarDoProjeto`). Cada linha mostra a
 * fórmula, os valores substituídos e o resultado que o motor produziu, e o
 * critério normativo contra o qual o resultado é conferido.
 *
 * Os passos intermediários (fator térmico, temperatura de célula, corrente com
 * a margem de proteção) são reescritos com as MESMAS primitivas do motor
 * (`fatorTermico`, `temperaturaCelula`, `MARGEM_PROTECAO`): o valor final de
 * cada linha é sempre o do modelo, nunca um recálculo paralelo.
 *
 * Sem dado, sem número: o que o modelo não tem vira lacuna nomeada.
 */
import {
  fatorTermico, temperaturaCelula, FATOR_ISC_NBR16690, NOCT_PADRAO_C,
} from '@fortesolar/fv-shared/engenharia/normativa'
import { MARGEM_PROTECAO } from '@fortesolar/fv-shared/engenharia/corrente-micro'
import { numeroDaUC } from '../cliente/unidadeConsumidora.js'
import { limiteCurtoDoMppt, curtoHerdadoDoMppt } from '../unifilar/integridade.js'
import { documentoDeResponsabilidade, registroDoRT } from '@fortesolar/fv-shared/projeto/responsabilidade-tecnica'

const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
/** Número em pt-BR, sem zeros à direita. `—` quando ausente. */
export function br(v, casas = 2) {
  const n = num(v)
  if (n === null) return '—'
  return n.toLocaleString('pt-BR', { maximumFractionDigits: casas })
}
const txt = (v) => (v === null || v === undefined || String(v).trim() === '' ? null : String(v).trim())

/** Linha do memorial. `conforme`: true/false quando há critério conferível, null quando não há. */
function linha(rotulo, { formula = null, calculo = null, valor = null, unidade = null, criterio = null, conforme = null, nota = null } = {}) {
  return { rotulo, formula, calculo, valor, unidade, criterio, conforme, nota }
}

/** Lacunas em português, para a tela; chave desconhecida passa como está. */
const ROTULO_LACUNA = {
  distribuidora: 'Distribuidora não identificada no projeto', nomeCliente: 'Nome do cliente', uf: 'UF da instalação',
  tipo_ligacao: 'Tipo de ligação (mono/bi/tri)', tensao: 'Tensão da rede', tensao_ac: 'Tensão da rede',
  'modulo.voc': 'Voc do módulo', 'modulo.vmpp': 'Vmpp do módulo', 'modulo.isc': 'Isc do módulo',
  'modulo.potencia_w': 'Potência do módulo', 'modulo.coef_temp_voc': 'Coeficiente de temperatura do Voc',
  'micro.potencia_kw': 'Potência do microinversor', 'configuracao_eletrica.micros': 'Configuração dos microinversores',
  arranjoMPPTs: 'Topologia MPPT (strings por MPPT)', topologiaMicro: 'Topologia dos microinversores', dimensionamento: 'Dimensionamento',
}
export const rotuloLacuna = (k) => ROTULO_LACUNA[k] ?? k

const ROTULO_TIPO = { existente: 'Existente (já instalado)', ampliacao: 'Novo (esta solicitação)', principal: 'Novo (esta solicitação)', secundario: 'Novo (esta solicitação)' }
const ehExistente = (a) => a?.tipo === 'existente'

// ─── Lado CC — string ────────────────────────────────────────────────────────

/** Critério do Vmpp no calor contra o mínimo da janela MPPT da ficha. */
function criterioJanela(vmpp, janela, dono) {
  const min = num(janela?.min); const max = num(janela?.max)
  if (min === null) return { criterio: `Janela MPPT do ${dono} não cadastrada`, conforme: null }
  return {
    criterio: `≥ ${br(min, 0)} V (mínimo da janela MPPT${max !== null ? ` ${br(min, 0)}–${br(max, 0)} V` : ''})`,
    conforme: num(vmpp) === null ? null : vmpp >= min,
  }
}

function secaoString(m, { limite = null, janela = null, protecaoCC = 'integrada', limitesCorrente = null, redeCA = null } = {}) {
  const linhas = []
  const t = m.temperatura ?? {}
  const md = m.modulos ?? {}
  const alfaPct = num(md.coefAbs) === null ? null : md.coefAbs * 100
  const noct = num(md.noct) ?? NOCT_PADRAO_C
  linhas.push(linha('Módulo (ficha)', {
    valor: `Voc ${br(md.voc)} V · Vmpp ${br(md.vmpp)} V · Isc ${br(md.isc)} A · ${br(md.pmpp, 0)} W · α(Voc) ${br(alfaPct, 3)} %/°C · NOCT ${br(noct, 0)} °C`,
  }))

  // Auditoria 2026-12-20: o inversor opera na rede do cliente (60 Hz, tensão da ligação)?
  if (redeCA) {
    const ok = (x) => (x?.status === 'ok' ? true : x?.status === 'incompativel' ? false : null)
    linhas.push(linha('Inversor × rede CA: frequência', {
      valor: redeCA.frequencia?.declarado ?? 'não cadastrada',
      criterio: `Opera em ${redeCA.frequencia_rede_hz ?? 60} Hz (rede brasileira)`,
      conforme: ok(redeCA.frequencia), nota: redeCA.frequencia?.motivo ?? null,
    }))
    linhas.push(linha('Inversor × rede CA: tensão', {
      valor: redeCA.tensao?.declarado ?? 'não cadastrada',
      criterio: redeCA.tensao?.alvo_v ? `Ligação em ${br(redeCA.tensao.alvo_v, 0)} V` : 'Tensão da ligação não definida',
      conforme: ok(redeCA.tensao), nota: redeCA.tensao?.motivo ?? null,
    }))
  }

  const tCel = num(t.tmax) === null ? null : +temperaturaCelula(t.tmax, noct).toFixed(1)
  for (const [idxMppt, mp] of (m.mppts ?? []).entries()) {
    const n = mp.modPorString
    const fFrio = num(md.coefAbs) === null ? null : Math.max(fatorTermico(md.coefAbs, t.tmin), 0.8)
    const fQuente = num(md.coefAbs) === null || tCel === null ? null : Math.max(fatorTermico(md.coefAbs, tCel), 0.5)
    const rot = `MPPT ${mp.mppt} — ${mp.numStrings} string(s) × ${n} módulos`
    linhas.push(linha(`${rot}: Voc máximo (frio)`, {
      formula: 'Voc,máx = n × Voc × [1 + α × (Tmín − 25)]',
      calculo: `${n} × ${br(md.voc)} × [1 + (${br(alfaPct, 3)} %) × (${br(t.tmin, 0)} − 25)] = ${n} × ${br(md.voc)} × ${br(fFrio, 4)}`,
      valor: br(mp.vocMax, 1), unidade: 'V',
      criterio: limite ? `≤ ${br(limite, 0)} V (tensão máx. de entrada do inversor)` : 'Tensão máx. de entrada do inversor não cadastrada',
      conforme: limite ? mp.vocMax <= limite : null,
    }))
    linhas.push(linha(`${rot}: Vmpp mínimo (calor)`, {
      formula: 'Tcél = Tmáx + (NOCT − 20) × 1000/800 ;  Vmpp,mín = n × Vmpp × [1 + α × (Tcél − 25)]',
      calculo: `Tcél = ${br(t.tmax, 0)} + (${br(noct, 0)} − 20) × 1,25 = ${br(tCel, 1)} °C ;  ${n} × ${br(md.vmpp)} × ${br(fQuente, 4)}`,
      valor: br(mp.vmppMin, 1), unidade: 'V',
      ...criterioJanela(mp.vmppMin, janela, 'inversor'),
    }))
    // Auditoria 2026-12-20: a corrente de curto confrontada com o limite do MPPT
    // (o mesmo que o portão do unifilar usa) e a de projeto com a de trabalho.
    const limCurto = limiteCurtoDoMppt(limitesCorrente, idxMppt)
    const iscArranjo = num(md.isc) === null ? null : +(md.isc * mp.numStrings).toFixed(2)
    linhas.push(linha(`${rot}: corrente de curto-circuito`, {
      formula: 'Isc,MPPT = Isc × strings em paralelo',
      calculo: `${br(md.isc)} × ${mp.numStrings}`,
      valor: br(iscArranjo, 2), unidade: 'A',
      criterio: limCurto !== null ? `≤ ${br(limCurto, 1)} A (Isc máx. de entrada do MPPT, ficha do inversor)` : 'Isc máx. de entrada do MPPT não cadastrada',
      conforme: limCurto !== null && iscArranjo !== null ? iscArranjo <= limCurto : null,
      nota: limCurto !== null && curtoHerdadoDoMppt(limitesCorrente, idxMppt)
        ? '⚠ Limite de outro MPPT do inversor: o deste não está no catálogo. Confira na ficha do fabricante.' : null,
    }))
    linhas.push(linha(`${rot}: corrente do arranjo (referência)`, {
      formula: `${br(FATOR_ISC_NBR16690)} × Isc × strings  (NBR 16690, Tabela 5 — circuito do arranjo sem proteção)`,
      calculo: `${br(FATOR_ISC_NBR16690)} × ${br(md.isc)} × ${mp.numStrings}`,
      valor: br(mp.iscTotalMPPT, 2), unidade: 'A',
      nota: 'Não é limite do inversor nem dimensiona o cabo da string.',
    }))
    // Modelo congelado antes de 2026-12-19 não traz `condutor`: sem a linha.
    if (mp.condutor) {
      linhas.push(linha(`${rot}: corrente mínima do cabo da string`, {
        formula: mp.condutor.formula, calculo: mp.condutor.calculo,
        valor: mp.condutor.corrente_a === null ? 'pendente' : br(mp.condutor.corrente_a, 2), unidade: mp.condutor.corrente_a === null ? null : 'A',
        criterio: mp.condutor.referencia,
        nota: mp.condutor.faltando?.length ? `Falta: ${mp.condutor.faltando.join(', ')}.` : null,
      }))
    }
    if (mp.fusivel) {
      linhas.push(linha(`${rot}: proteção de sobrecorrente`, {
        valor: mp.fusivel.exigido ? `fusível gPV ${br(mp.fusivel.corrente_a, 0)} A` : (mp.fusivel.exigido === false ? 'dispensada' : '—'),
        criterio: mp.fusivel.motivo, conforme: mp.fusivel.exigido && mp.fusivel.corrente_a === null ? false : null,
      }))
    }
  }

  const dc = m.cabos?.dc ?? {}
  // Corrente mínima do cabo: a do modelo (Tabela 5). Modelo congelado antes de
  // 2026-12-19 não a traz — mantém-se o critério com que ele foi calculado.
  const ibCabo = num(dc.corrente_minima_a) ?? Math.max(0, ...(m.mppts ?? []).map((x) => num(x.ibCabo)
    ?? Math.max(num(x.iscMaxStr) ?? 0, (x.fusivel?.exigido && num(x.fusivel.corrente_a)) || 0)))
  if (num(dc.iz_corrigida) !== null) {
    linhas.push(linha('Cabo solar CC', {
      formula: 'Iz × fator de temperatura ≥ Ib  (cabo junto ao módulo: temperatura de célula, no mínimo Tmáx + 40 °C)',
      calculo: `${br(dc.imax, 0)} A × ${br(dc.fator)} (${br(dc.temperatura_c, 1)} °C) = ${br(dc.iz_corrigida, 1)} A`,
      valor: br(dc.secao), unidade: 'mm²', criterio: `≥ Ib ${br(ibCabo, 2)} A e mínimo 4 mm²`,
      // Pendência de proteção: a seção é provisória, não aprova nem reprova.
      conforme: dc.pendencias?.length ? null : dc.iz_corrigida >= ibCabo && Number(dc.secao) >= 4,
      nota: dc.pendencias?.length ? 'Dimensionamento de cabos pendente: proteção de string a definir; seção provisória.' : null,
    }))
  } else if (dc.secao) {
    linhas.push(linha('Cabo CC', { valor: br(dc.secao), unidade: 'mm²', criterio: 'Mínimo 4 mm²', conforme: Number(dc.secao) >= 4 }))
  }
  const qcc = m.queda_cc
  if (qcc) {
    const pior = (qcc.por_mppt ?? []).filter((x) => x.queda_pct !== null).reduce((a, b) => (!a || b.queda_pct > a.queda_pct ? b : a), null)
    linhas.push(linha('Queda de tensão CC (string)', qcc.status === 'nao_avaliada'
      ? { valor: 'não avaliada', nota: qcc.motivo ?? null }
      : {
        formula: 'ΔU% = 2 × ρ × L × Impp ÷ (S × Vmpp,string) × 100 ;  L = 2 m por módulo por cor ;  ρ = 0,0225 Ω·mm²/m (Cu 90 °C)',
        calculo: pior ? `2 × 0,0225 × ${br(pior.metros_por_cor, 0)} × ${br(pior.impp_a, 2)} ÷ (${br(qcc.secao_mm2)} × ${br(pior.vstring_v, 1)}) × 100` : null,
        valor: br(qcc.queda_pct, 2), unidade: '%',
        criterio: `≤ ${br(qcc.limite_pct)} % (limite de projeto do lado CC)`,
        conforme: qcc.status === 'ok',
        nota: qcc.status === 'excede' ? 'Acima do limite: aumente a seção do cabo solar ou reduza o percurso.' : 'Pior MPPT; Vmpp da string no calor.',
      }))
  }
  const dps = m.protecoes?.dps
  if (dps) {
    linhas.push(linha('DPS CC', {
      formula: 'Uc ≥ 1,2 × Voc,máx',
      calculo: `1,2 × ${br(m.resumo?.vocMaxGlobal, 1)} = ${br(dps.ucMin, 0)} V`,
      valor: protecaoCC === 'integrada' ? `integrado ao inversor (${dps.nivel})` : `${dps.modelo} · ${dps.nivel}`,
    }))
  }
  return linhas
}

/** Queda de tensão CA pela distância informada no unifilar (2026-12-15). */
function linhaQuedaCA(m) {
  const q = m?.queda_ca
  if (!q || q.distancia_m === null) {
    return linha('Queda de tensão CA', { valor: 'não avaliada', nota: 'Distância CA não informada na etapa Unifilar.' })
  }
  if (q.status === 'nao_avaliada') return linha('Queda de tensão CA', { valor: 'não avaliada', nota: q.motivo ?? null })
  const k = m.sistema?.fasesAC === 3 ? '√3' : '2'
  const i = m.topologia === 'micro' ? m.sistema?.iac : m.iac
  return linha('Queda de tensão CA', {
    formula: 'ΔU% = k × ρ × L × Ib ÷ (S × V) × 100 ;  ρ = 0,0206 Ω·mm²/m (Cu 70 °C)',
    calculo: `${k} × 0,0206 × ${br(q.distancia_m, 1)} × ${br(i, 2)} ÷ (${br(q.secao_mm2)} × ${br(m.sistema?.tensaoAC, 0)}) × 100`,
    valor: br(q.queda_pct, 2), unidade: '%',
    criterio: `≤ ${br(q.limite_pct)} % (limite de projeto; NBR 5410: máx. 4 % no circuito terminal)`,
    conforme: q.status === 'ok' || q.status === 'redimensionado',
    nota: q.status === 'redimensionado'
      ? `Com ${br(q.secao_criterio_corrente_mm2)} mm² (critério de corrente) a queda seria ${br(q.queda_criterio_corrente_pct, 2)} %: cabo aumentado para ${br(q.secao_mm2)} mm².`
      : q.status === 'excede' ? `Excede o limite mesmo com a maior seção da tabela (${br(q.queda_secao_maxima_pct, 2)} %): revise o trajeto ou a posição do quadro.` : null,
  })
}

function secaoStringCA(m) {
  const linhas = []
  const iac = num(m.iac)
  const projeto = iac === null ? null : Math.round(iac * MARGEM_PROTECAO * 100) / 100
  linhas.push(linha('Corrente CA de saída', {
    valor: br(iac, 2), unidade: 'A',
    nota: m.corrente_ac_origem === 'ficha' ? 'Corrente máxima de saída da ficha do inversor' : 'Estimada por P ÷ (V × 0,95) — ficha sem a corrente',
  }))
  linhas.push(linha('Disjuntor CA', {
    formula: `In ≥ Ib × ${br(MARGEM_PROTECAO)} (margem do RT), menor padrão`,
    calculo: iac === null ? null : `${br(iac, 2)} × ${br(MARGEM_PROTECAO)} = ${br(projeto, 2)} A`,
    valor: br(m.protecoes?.djACamp, 0), unidade: 'A',
    conforme: iac === null || num(m.protecoes?.djACamp) === null ? null : Number(m.protecoes.djACamp) >= projeto,
  }))
  linhas.push(linha('Cabo CA', {
    formula: 'Iz ≥ In (NBR 5410, método B1)',
    valor: br(m.cabos?.ac?.secao), unidade: 'mm²',
    criterio: num(m.protecoes?.djACamp) === null ? null : `Iz ≥ ${br(m.protecoes.djACamp, 0)} A`,
    nota: `${m.sistema?.fasesAC === 3 ? 3 : 2} condutores carregados · ${m.fasesLabel ?? ''}`.trim(),
  }))
  linhas.push(linhaQuedaCA(m))
  return linhas
}

// ─── Otimizadores (2026-12-22) ──────────────────────────────────────────────

/**
 * Lado CC com otimizador: as conferências vêm prontas do motor
 * (`montarModeloOtimizador().verificacoes`) — o memorial lê o MESMO cálculo
 * que o diagrama desenha, não refaz. Acrescenta as strings e a fonte da regra.
 */
function secaoOtimizadorCC(m) {
  const linhas = (m.verificacoes ?? []).map((v) => linha(v.rotulo, v))
  for (const s of m.strings ?? []) {
    const onde = (m.inversor?.unidades ?? 1) > 1 ? `inversor ${s.inversor} · unidade ${s.unidade} · ` : (m.inversor?.quantidade ?? 1) > 1 ? `inversor ${s.inversor} · ` : ''
    linhas.push(linha(`String ${onde}${s.string}`, {
      valor: `${s.modulos} módulos · ${s.otimizadores} otimizadores · ${br(s.potencia_w, 0)} W`,
    }))
  }
  const fontes = (m.regra?.fontes ?? []).filter(Boolean)
  if (fontes.length) linhas.push(linha('Fonte da regra de string', { valor: fontes.map((f) => [f.documento, f.data].filter(Boolean).join(', ')).join(' · ') }))
  return linhas
}

// ─── Microinversores ────────────────────────────────────────────────────────

function secaoMicroCC(m, limitesMicro = []) {
  const linhas = []
  const t = m.temperatura ?? {}
  const md = m.modulo ?? {}
  linhas.push(linha('Módulo (ficha)', {
    valor: `Voc ${br(md.voc)} V · Vmpp ${br(md.vmpp)} V · Isc ${br(md.isc)} A · ${br(md.potenciaW, 0)} W`,
  }))
  for (const [i, mm] of (m.modelos ?? []).entries()) {
    const lim = limitesMicro?.[i] ?? {}
    const rot = `${[mm.marca, mm.modelo].filter(Boolean).join(' ') || 'Microinversor'} × ${mm.quantidade ?? '?'}`
    linhas.push(linha(`${rot}: distribuição`, {
      valor: `${mm.modulos} módulos · ${mm.entradas_por_micro ?? '?'} entradas/micro · ${mm.modulos_por_entrada ?? '?'} módulo(s)/entrada`,
      nota: mm.distribuicao?.length ? `Módulos por micro: ${mm.distribuicao.join(' + ')}` : null,
    }))
    linhas.push(linha(`${rot}: Voc da entrada (frio)`, {
      formula: 'Voc,entrada = n × Voc × [1 + α × (Tmín − 25)]',
      calculo: `Tmín = ${br(t.tmin, 0)} °C, n = ${mm.modulos_por_entrada ?? '?'}`,
      valor: br(mm.voc_entrada_frio, 1), unidade: 'V',
      criterio: lim.tensao_max_entrada_v ? `≤ ${br(lim.tensao_max_entrada_v, 0)} V (máx. de entrada do micro)` : 'Tensão máx. de entrada do micro não cadastrada',
      conforme: lim.tensao_max_entrada_v && num(mm.voc_entrada_frio) !== null ? mm.voc_entrada_frio <= lim.tensao_max_entrada_v : null,
    }))
    linhas.push(linha(`${rot}: Vmpp da entrada (calor)`, {
      formula: 'Vmpp,entrada = n × Vmpp × [1 + α × (Tcél − 25)]',
      calculo: `Tmáx = ${br(t.tmax, 0)} °C`,
      valor: br(mm.vmpp_entrada_quente, 1), unidade: 'V',
      ...criterioJanela(mm.vmpp_entrada_quente, { min: lim.tensao_mppt_min_v, max: lim.tensao_mppt_max_v }, 'micro'),
    }))
    linhas.push(linha(`${rot}: corrente da entrada`, {
      formula: 'Isc do módulo (módulos em série não somam corrente)',
      valor: br(md.isc, 2), unidade: 'A',
      nota: lim.corrente_max_entrada_a ? `Corrente máx. de entrada do micro (ficha): ${br(lim.corrente_max_entrada_a)} A` : null,
    }))
  }
  if (m.cabos?.dc?.secao) {
    const cond = m.cabos.dc.condutor
    const iz = num(m.cabos.dc.iz_corrigida)
    if (cond && iz !== null) {
      linhas.push(linha('Cabo CC módulo → micro', {
        formula: `Iz × fator de temperatura ≥ ${cond.formula}`,
        calculo: `${br(m.cabos.dc.imax, 0)} A × ${br(m.cabos.dc.fator)} (${br(m.cabos.dc.temperatura_c, 1)} °C) = ${br(iz, 1)} A`,
        valor: br(m.cabos.dc.secao), unidade: 'mm²', criterio: `≥ ${br(cond.corrente_a, 2)} A (${cond.referencia}) e mínimo 4 mm²`,
        conforme: iz >= cond.corrente_a && Number(m.cabos.dc.secao) >= 4,
      }))
    } else if (iz !== null && num(m.cabos.dc.ib_a) !== null) {
      // Modelo congelado entre 2026-12-19 e esta versão: Ib = 1,25 × Isc.
      linhas.push(linha('Cabo solar CC módulo → micro', {
        calculo: `${br(m.cabos.dc.imax, 0)} A × ${br(m.cabos.dc.fator)} (${br(m.cabos.dc.temperatura_c, 1)} °C) = ${br(iz, 1)} A`,
        valor: br(m.cabos.dc.secao), unidade: 'mm²', criterio: `≥ Ib ${br(m.cabos.dc.ib_a, 2)} A e mínimo 4 mm²`,
        conforme: iz >= m.cabos.dc.ib_a && Number(m.cabos.dc.secao) >= 4,
      }))
    } else linhas.push(linha('Cabo CC módulo → micro', { valor: br(m.cabos.dc.secao), unidade: 'mm²', criterio: 'Mínimo 4 mm²', conforme: Number(m.cabos.dc.secao) >= 4 }))
  }
  linhas.push(linha('DPS CC', { valor: 'não aplicável', nota: 'Entrada de um módulo (~50 V); a proteção fica no lado CA.' }))
  return linhas
}

function secaoMicroCA(m, limitesMicro = []) {
  const linhas = []
  for (const r of m.ramais ?? []) {
    const n = r.micros?.length ?? 0
    const iMicro = n > 0 ? r.corrente_a / n : null
    const proj = Math.round(r.corrente_a * MARGEM_PROTECAO * 100) / 100
    linhas.push(linha(`Ramal ${r.fase ?? '—'} — ${n} micro(s) ${r.rotulo ?? ''}`.trim(), {
      formula: `Ib = n × I(saída do micro) ;  In ≥ Ib × ${br(MARGEM_PROTECAO)}`,
      calculo: `${n} × ${br(iMicro, 2)} = ${br(r.corrente_a, 2)} A ;  × ${br(MARGEM_PROTECAO)} = ${br(proj, 2)} A`,
      valor: `disjuntor ${br(r.disjuntor_a, 0)} A · cabo ${br(r.cabo_mm2)} mm²`,
      conforme: num(r.disjuntor_a) === null ? false : r.disjuntor_a >= proj,
    }))
  }
  const g = m.circuito_geral
  if (g) {
    const porFase = g.por_fase ? Object.entries(g.por_fase).map(([f, i]) => `${f} ${br(i, 2)} A`).join(' · ') : null
    const proj = num(g.corrente_a) === null ? null : Math.round(g.corrente_a * MARGEM_PROTECAO * 100) / 100
    linhas.push(linha('Circuito geral (junção → padrão de entrada)', {
      formula: `Ib = corrente da fase mais carregada ;  In ≥ Ib × ${br(MARGEM_PROTECAO)}`,
      calculo: [porFase, proj === null ? null : `${br(g.corrente_a, 2)} × ${br(MARGEM_PROTECAO)} = ${br(proj, 2)} A`].filter(Boolean).join(' ;  '),
      valor: `disjuntor ${br(g.disjuntor_a, 0)} A · cabo ${br(g.cabo_mm2)} mm²`,
      conforme: proj === null || num(g.disjuntor_a) === null ? null : g.disjuntor_a >= proj,
      nota: m.ramais_gravados ? null : 'Ramais por fase não gravados: micros considerados num circuito só.',
    }))
  }
  linhas.push(linhaQuedaCA(m))
  return linhas
}

/** De onde veio a temperatura de projeto (2026-12-15): histórico do local ou tabela por UF. */
const ROTULO_FONTE_CLIMA = { nasa_power: 'NASA POWER', inpe_labren: 'INPE / LABREN', inmet: 'INMET', manual: 'informado no projeto', meteostat: 'Meteostat' }
function notaTemperatura(temp, uf, qual = 'tmin') {
  if (temp?.origem === 'local') {
    const f = temp.fonte ? (ROTULO_FONTE_CLIMA[temp.fonte] ?? temp.fonte) : null
    const rotulo = `Histórico do local${f ? ` (${f})` : ''}`
    // Envoltória (RT 2026-12-15): vale o mais severo entre histórico e tabela UF.
    if (temp[`${qual}_origem`] === 'uf') {
      const h = temp.historico?.[qual]
      return `Tabela por UF (${uf ?? '—'}), mais severa que o histórico do local${f ? ` (${f})` : ''}${h != null ? ` (${br(h, 0)} °C)` : ''}`
    }
    return rotulo
  }
  return uf ? `Tabela por UF (${uf}) — o projeto não tem o histórico do local` : 'UF não informada — valor padrão'
}

// ─── Montagem ───────────────────────────────────────────────────────────────

/** Os modelos que o unifilar usou, sempre como lista (SINGLE vira lista de 1). */
function modelosDoUnifilar(unifilar) {
  if (Array.isArray(unifilar?.modelos)) return unifilar.modelos
  if (!unifilar?.modelo) return []
  return [{
    arranjo_id: unifilar.arranjo_id ?? null, rotulo: null,
    topologia: ['micro', 'otimizador'].includes(unifilar.modelo.topologia) ? unifilar.modelo.topologia : 'string',
    modelo: unifilar.modelo,
    limite_tensao_entrada: unifilar.limite_tensao_entrada ?? null,
    janela_mppt: unifilar.janela_mppt ?? null,
    limites_corrente: unifilar.limites_corrente ?? null,
    rede_ca: unifilar.rede_ca ?? null,
    limites_micro: unifilar.limites_micro ?? null,
  }]
}

/** Corrente por fase, separada em existente e novo (ampliação de micros). */
function cargaPorFase(modelos, arranjos) {
  const tabela = {}
  for (const x of modelos) {
    if (x.topologia !== 'micro') continue
    const existente = ehExistente(arranjos.find((a) => String(a?.id) === String(x.arranjo_id)))
    for (const r of x.modelo?.ramais ?? []) {
      const f = r.fase ?? 'L1'
      tabela[f] ??= { fase: f, existente_a: 0, novo_a: 0, total_a: 0 }
      tabela[f][existente ? 'existente_a' : 'novo_a'] = +(tabela[f][existente ? 'existente_a' : 'novo_a'] + r.corrente_a).toFixed(2)
      tabela[f].total_a = +(tabela[f].total_a + r.corrente_a).toFixed(2)
    }
  }
  return Object.values(tabela).sort((a, b) => a.fase.localeCompare(b.fase))
}

/**
 * @param {object} p
 * @param {object} p.projeto   ProjetoFV (lean); `clienteId` populado com `nome` se houver
 * @param {object} p.unifilar  retorno de `gerarUnifilarDoProjeto`
 * @param {object} [p.rt]      responsável técnico (snapshot do projeto ou Configurações)
 */
export function montarMemorialCalculo({ projeto = null, unifilar = null, rt = null, geradoEm = new Date() } = {}) {
  const arranjos = projeto?.arranjos ?? []
  const esp = unifilar?.especificacoes ?? {}
  const modelos = modelosDoUnifilar(unifilar)
  const m0 = modelos[0]?.modelo ?? null
  const fe = projeto?.fatura_extracao ?? {}
  const loc = projeto?.localizacao ?? {}
  const doc = documentoDeResponsabilidade(rt)
  // A UF que o MOTOR usou (a mesma da tabela de temperaturas).
  const uf = txt(unifilar?.uf) ?? (txt(m0?.temperatura?.uf) && m0.temperatura.uf !== '—' ? m0.temperatura.uf : null)
  const temp = m0?.temperatura ?? null
  const fases = esp.fases ?? m0?.sistema?.fasesAC ?? null
  const tensao = esp.tensao_ac_v ?? m0?.sistema?.tensaoAC ?? null
  const temString = modelos.some((x) => x.topologia === 'string')
  const temMicro = modelos.some((x) => x.topologia === 'micro')
  const temOtimizador = modelos.some((x) => x.topologia === 'otimizador')

  const identificacao = {
    cliente: txt(projeto?.clienteId?.nome) ?? txt(projeto?.cliente_nome) ?? null,
    projeto: txt(projeto?.nome) ?? null,
    // A conta contrato da folha de homologação (conferida pelo operador) vence a extração.
    unidade_consumidora: numeroDaUC({ projeto }),
    // A cidade da fatura às vezes já traz o estado ("Parnamirim - Rio Grande do Norte").
    local: (() => { const c = txt(loc.cidade) ?? txt(fe.cidade); return c && /\s-\s/.test(c) ? c : [c, uf].filter(Boolean).join(' / ') || null })(),
    tipo: projeto?.tipo_projeto === 'ampliacao' ? 'Ampliação' : 'Sistema novo',
    topologia: (() => {
      const t = [temMicro && 'Microinversores', temString && 'Inversor string', temOtimizador && 'Inversor com otimizadores'].filter(Boolean)
      return t.length === 1 ? t[0] : t.length ? 'Mista' : null
    })(),
    potencia_cc_kwp: esp.potencia_cc_kwp ?? null,
    potencia_ca_kw: esp.potencia_ca_kw ?? null,
    responsavel_tecnico: rt?.nome ? { nome: rt.nome, registro: registroDoRT(rt) || null, documento: doc.sigla } : null,
  }

  const premissas = [
    linha('Temperatura mínima de projeto', { valor: br(temp?.tmin, 0), unidade: '°C', nota: notaTemperatura(temp, uf, 'tmin') }),
    linha('Temperatura máxima de projeto', { valor: br(temp?.tmax, 0), unidade: '°C', nota: notaTemperatura(temp, uf, 'tmax') }),
    linha('Rede', { valor: [fases === 3 ? 'Trifásica' : fases === 2 ? 'Bifásica' : fases === 1 ? 'Monofásica' : null, tensao ? `${tensao} V` : null, '60 Hz'].filter(Boolean).join(' · ') }),
    linha('Margem de proteção CA', { valor: `${br((MARGEM_PROTECAO - 1) * 100, 0)} %`, nota: 'Disjuntor não trabalha no limite da corrente (regra do RT)' }),
    linha('Normas', { valor: [
      'ABNT NBR 16690 (instalações FV)', 'ABNT NBR 5410 (instalações de baixa tensão)',
      temString || temOtimizador ? 'ABNT NBR 16612 (cabo solar)' : null, temString || temOtimizador ? 'ABNT NBR 5419 / 16800 (DPS)' : null,
      temOtimizador ? 'Fichas SolarEdge BR (regra de string)' : null,
      'IEC 61215 (modelo NOCT)',
    ].filter(Boolean).join(' · ') }),
  ]

  if (unifilar?.impedimento || !modelos.length) {
    return {
      versao: 1, origem: 'dados_atuais', gerado_em: geradoEm, situacao: 'impedido',
      impedimento: unifilar?.impedimento ?? { codigo: 'SEM_MODELO', motivo: 'O projeto ainda não tem modelo elétrico (equipamentos e topologia).' },
      identificacao, premissas, secoes: [], ampliacao: null,
      lacunas: (unifilar?.lacunas ?? []).map(rotuloLacuna), conclusao: null,
    }
  }

  const integrado = unifilar?.modelo_integrado ?? null
  const protecaoCC = esp.protecao_cc ?? 'integrada'
  const secoes = []
  for (const x of modelos) {
    const arr = arranjos.find((a) => String(a?.id) === String(x.arranjo_id))
    const titulo = modelos.length > 1 ? (x.rotulo || arr?.rotulo || x.arranjo_id || 'Arranjo') : 'Sistema'
    const subtitulo = modelos.length > 1 && arr ? (ROTULO_TIPO[arr.tipo] ?? null) : null
    if (x.topologia === 'micro') {
      secoes.push({ id: `${x.arranjo_id ?? 'sistema'}-cc`, titulo: `${titulo} — lado CC`, subtitulo, linhas: secaoMicroCC(x.modelo, x.limites_micro ?? []) })
      // Com diagrama integrado, a proteção CA é a do quadro único (seção própria).
      if (!integrado) secoes.push({ id: `${x.arranjo_id ?? 'sistema'}-ca`, titulo: `${titulo} — lado CA`, subtitulo, linhas: secaoMicroCA(x.modelo) })
    } else if (x.topologia === 'otimizador') {
      secoes.push({ id: `${x.arranjo_id ?? 'sistema'}-cc`, titulo: `${titulo} — lado CC (otimizadores)`, subtitulo, linhas: secaoOtimizadorCC(x.modelo) })
      secoes.push({ id: `${x.arranjo_id ?? 'sistema'}-ca`, titulo: `${titulo} — lado CA`, subtitulo, linhas: secaoStringCA(x.modelo) })
    } else {
      secoes.push({ id: `${x.arranjo_id ?? 'sistema'}-cc`, titulo: `${titulo} — lado CC`, subtitulo, linhas: secaoString(x.modelo, { limite: x.limite_tensao_entrada, janela: x.janela_mppt, protecaoCC, limitesCorrente: x.limites_corrente ?? null, redeCA: x.rede_ca ?? null }) })
      secoes.push({ id: `${x.arranjo_id ?? 'sistema'}-ca`, titulo: `${titulo} — lado CA`, subtitulo, linhas: secaoStringCA(x.modelo) })
    }
  }
  if (integrado) {
    secoes.push({ id: 'integrado-ca', titulo: 'Sistema completo — lado CA (todos os arranjos)', subtitulo: 'Proteção e cabo de conexão ao padrão de entrada', linhas: secaoMicroCA(integrado) })
  }

  const existentes = arranjos.filter(ehExistente)
  const ampliacao = existentes.length && modelos.length > 1 ? {
    por_fase: cargaPorFase(modelos, arranjos),
    disjuntor_geral_a: esp.disjuntor_ac_a ?? null,
    corrente_geral_a: esp.corrente_ac_a ?? null,
  } : null

  const todas = secoes.flatMap((s) => s.linhas)
  const naoConformes = todas.filter((l) => l.conforme === false).map((l) => l.rotulo)
  const lacunas = (unifilar?.lacunas ?? []).map(rotuloLacuna)
  return {
    versao: 1, origem: 'dados_atuais', gerado_em: geradoEm,
    situacao: naoConformes.length ? 'nao_conforme' : lacunas.length ? 'com_lacunas' : 'completo',
    impedimento: null, identificacao, premissas, secoes, ampliacao, lacunas,
    conclusao: {
      conferidos: todas.filter((l) => l.conforme !== null).length,
      conformes: todas.filter((l) => l.conforme === true).length,
      nao_conformes: naoConformes,
      resumo: {
        potencia_cc_kwp: esp.potencia_cc_kwp ?? null, potencia_ca_kw: esp.potencia_ca_kw ?? null,
        corrente_ac_a: esp.corrente_ac_a ?? null, disjuntor_ac_a: esp.disjuntor_ac_a ?? null, cabo_ac_mm2: esp.cabo_ac_mm2 ?? null,
      },
    },
  }
}
