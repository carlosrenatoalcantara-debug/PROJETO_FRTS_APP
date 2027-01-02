/**
 * Kit aprovado → opção do orçamento, com o dimensionamento que já existe —
 * domínio PURO — P1-COT-RESP-01.
 *
 * Nenhuma regra elétrica nova: aqui só se traduz nome de campo e se pergunta aos
 * motores canônicos (distribuição de strings, microinversor, rede CA, ficha
 * mínima). Falta ficha ou o motor reprova → o orçamento da opção não é liberado,
 * com o motivo escrito para quem não é da área.
 */
import { sugerirDistribuicaoStrings, STATUS_DISTRIBUICAO } from '@fortesolar/fv-shared/engenharia/distribuicao-strings'
import { avaliarComposicaoMicro, capacidadeDoMicro } from '@fortesolar/fv-shared/engenharia/microinversores'
import { avaliarEntradaMicro, STATUS_ENTRADA } from '@fortesolar/fv-shared/engenharia/entrada-micro'
import { foraDoSistemaDaRede } from '@fortesolar/fv-shared/engenharia/rede-ca'
import { sistemaDaRede } from '@fortesolar/fv-shared/engenharia/tensao-rede'
import { calcularTemperaturas } from '@fortesolar/fv-shared/engenharia/normativa'
import { tecnologiaInversor } from '@fortesolar/fv-shared/engenharia/regras-plausibilidade'
import { avaliarUtilizavel } from '@fortesolar/fv-shared/utilizavel-projeto'
import { lerModulo } from '@fortesolar/fv-shared/modulos'
import { lerInversor, limitesPorMppt, mpptsDesiguais } from '@fortesolar/fv-shared/inversores'
import { valorConfiavel } from '@fortesolar/fv-shared/inversores/conflitos'
import { faseServe, fasesDaInstalacao } from '../../services/inversoresCompativeisService.js'

const num = (v) => { if (v === null || v === undefined || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null }
const nome = (e) => [e?.marca ?? e?.fabricante, e?.modelo].filter(Boolean).join(' ') || 'equipamento sem nome'
const canonico = (e) => lerInversor(e.especificacoes ?? {}, { fabricante: e.fabricante, modelo: e.modelo, subtipo: e.especificacoes?.subtipo })

export function tipoDoCatalogo(e) {
  const c = canonico(e)
  const t = tecnologiaInversor({ fabricante: e.fabricante, modelo: e.modelo, voc_max_dc_v: num(c.tensao_max_entrada), potencia_kw_ca: num(c.potencia_kw), n_mppts: num(c.n_mppts) })
  return t === 'microinversor' ? 'micro' : t ?? null
}
export const potenciaDoCatalogo = (e) => (e.tipo === 'modulo' ? num(lerModulo(e).potencia_w) : num(valorConfiavel(e, 'potencia_kw')))

/** Proposta aprovada → arranjo da opção. Equipamento sem cadastro vai pelo nome, sem id. */
export function composicaoDoKit(dados, catalogo) {
  const cat = new Map(catalogo.map((e) => [String(e._id), e]))
  const ref = (i) => { const e = i.equipamento_id ? cat.get(String(i.equipamento_id)) : null; return { e, base: e ? { id: String(e._id), equipamento_id: String(e._id), marca: e.fabricante ?? null, modelo: e.modelo ?? null } : { marca: i.marca, modelo: i.modelo } } }
  return {
    paineis: dados.modulos.map((m) => { const { e, base } = ref(m); return { ...base, potencia_w: (e && potenciaDoCatalogo(e)) ?? m.potencia_wp, quantidade: m.quantidade } }),
    inversores: dados.inversores.map((i) => {
      const { e, base } = ref(i)
      return { ...base, potencia_kw: (e && potenciaDoCatalogo(e)) ?? i.potencia_kw, tipo: (e && tipoDoCatalogo(e)) ?? dados.topologia, fases: e ? num(canonico(e).fases) : null, quantidade: i.quantidade }
    }),
  }
}

function inversorParaMotor(e) {
  const c = canonico(e)
  const entradas = (Array.isArray(c.entradas_por_mppt) ? c.entradas_por_mppt.map(Number) : []).filter((x) => Number.isInteger(x) && x > 0 && x <= 32)
  const limites = limitesPorMppt(e.especificacoes ?? {})
  return {
    ...(mpptsDesiguais(limites) ? { mppts: limites.map((l) => ({ entradas: l.strings, corrente_max_por_mppt: l.corrente_max, corrente_isc_max: l.isc_max })) } : {}),
    numero_mppt: num(c.n_mppts), entradas_por_mppt: entradas.length ? Math.min(...entradas) : null,
    desiguais: new Set(entradas).size > 1 && !mpptsDesiguais(limites),
    tensao_max_entrada: num(c.tensao_max_entrada), mppt_min: num(c.tensao_mppt_min), mppt_max: num(c.tensao_mppt_max),
    corrente_max_por_mppt: num(c.corrente_max_por_mppt), corrente_isc_max: num(c.corrente_isc_max),
  }
}
function climaDe(projeto) {
  const l = projeto.localizacao ?? {}
  if (num(l.temperatura_min_historica_c) !== null && num(l.temperatura_max_historica_c) !== null) return { tMin: l.temperatura_min_historica_c, tMax: l.temperatura_max_historica_c }
  const t = l.estado ? calcularTemperaturas(l.estado) : null
  return t ? { tMin: t.tmin, tMax: t.tmax } : {}
}

function avaliarString({ painel, mod, inv, catInv, clima, total }) {
  const q = num(inv.quantidade)
  const motor = inversorParaMotor(catInv)
  const m = lerModulo(mod)
  const partes = [...new Set([Math.floor(total / q), Math.ceil(total / q)])].filter((n) => n > 0)
  const res = partes.map((n) => sugerirDistribuicaoStrings({ totalModulos: n, inversor: motor, clima,
    modulo: { voc: m.voc, vmpp: m.vmpp, isc: m.isc, impp: m.impp, coef_temp_voc: m.coef_temp_voc, noct: m.temp_noct ?? undefined } }))
  if (res.every((r) => r.status === STATUS_DISTRIBUICAO.PRELIMINAR)) {
    const grupos = res.flatMap((r) => r.resumo?.grupos ?? [])
    const comprimentos = [...new Set(grupos.map((g) => g.modulos_por_string))]
    const uniforme = partes.length === 1 && comprimentos.length === 1
    return { motivos: [], strings: uniforme ? { quantidade_modulos_por_string: comprimentos[0], quantidade_strings_paralelo: grupos.reduce((s, g) => s + g.strings, 0) * q } : null }
  }
  if (!motor.desiguais && res.some((r) => r.status === STATUS_DISTRIBUICAO.SEM_SOLUCAO)) {
    return { motivos: [`${total} módulos ${nome(painel)} não cabem em ${q} inversor(es) ${nome(inv)} dentro dos limites de tensão e corrente da ficha. Peça outro inversor ou outra quantidade ao distribuidor.`] }
  }
  return { motivos: [`O sistema não conseguiu distribuir as strings sozinho (${motor.desiguais ? 'as entradas do inversor são diferentes entre si' : 'falta dado na ficha'}). Monte em "MPPT e strings" e salve.`] }
}

function avaliarMicro({ painel, mod, invs, cats, clima, total }) {
  const m = lerModulo(mod)
  const motivos = []
  let resta = total
  const modelos = invs.map((i, k) => {
    const c = canonico(cats[k])
    const micro = { entradas: num(c.entradas), modulos_por_entrada: num(c.modulos_por_entrada), potencia_kw: potenciaDoCatalogo(cats[k]), oversizing_max: num(c.oversizing_max) }
    const cap = capacidadeDoMicro(micro)
    if (cap === null) { motivos.push(`A ficha do ${nome(i)} não diz quantas placas ele aceita: complete na Safira.`); return null }
    const cabe = Math.min(cap * i.quantidade, resta); resta -= cabe
    const r = avaliarEntradaMicro({ modulo: m, tMin: clima.tMin ?? null, tMax: clima.tMax ?? null, micro: {
      tensao_max_entrada: num(c.tensao_max_entrada), mppt_min: num(c.tensao_mppt_min), mppt_max: num(c.tensao_mppt_max), tensao_partida: num(c.tensao_partida),
      tensao_partida_max: num(c.tensao_partida_max), potencia_modulo_min_w: num(c.potencia_modulo_min_w), potencia_modulo_max_w: num(c.potencia_modulo_max_w), modulos_por_entrada: micro.modulos_por_entrada } })
    if (r.status === STATUS_ENTRADA.INCOMPATIVEL) motivos.push(`A placa ${nome(painel)} está fora dos limites do ${nome(i)}. Peça outra combinação ao distribuidor.`)
    return { rotulo: nome(i), modulos: cabe, quantidade: i.quantidade, micro }
  })
  if (motivos.length) return { motivos }
  if (resta > 0) return { motivos: [`Faltam microinversores: sobram ${resta} de ${total} placas sem entrada.`] }
  const v = avaliarComposicaoMicro({ modelos, totalModulos: total, potenciaModuloW: num(m.potencia_w) })
  return { motivos: v.valido ? [] : [...v.bloqueios, ...v.por_modelo.flatMap((x) => x.bloqueios ?? [])].slice(0, 3) }
}

/** Arranjo que o comercial edita (nunca o sistema existente). */
export const arranjoDaOpcao = (projeto) => {
  const l = (projeto?.arranjos ?? []).filter((a) => a && a.tipo !== 'existente' && a.somente_leitura !== true)
  return l.find((a) => a.tipo === 'principal') ?? l[0] ?? null
}

/**
 * O orçamento desta opção pode sair? Calculado na hora, com o que está no projeto
 * e no catálogo agora: cadastrar a ficha ou trocar o inversor já resolve.
 * @returns {{ liberado: boolean, motivos: string[], strings: object|null }}
 */
export function situacaoDoKit(projeto, catalogo) {
  const a = arranjoDaOpcao(projeto)
  const paineis = a?.paineis ?? []
  const invs = a?.inversores ?? []
  const nao = (motivos) => ({ liberado: false, motivos: [...new Set(motivos)], strings: null })
  if (!paineis.length || !invs.length) return nao(['A opção está sem módulo ou sem inversor.'])
  const cat = new Map(catalogo.map((e) => [String(e._id), e]))
  const doItem = (i) => cat.get(String(i.equipamento_id ?? i.id ?? '')) ?? null
  const mods = paineis.map(doItem); const cats = invs.map(doItem)
  const ficha = []
  for (const [i, e] of [...paineis.map((p, k) => [p, mods[k]]), ...invs.map((x, k) => [x, cats[k]])]) {
    if (!num(i.quantidade)) ficha.push(`${nome(i)}: sem quantidade.`)
    if (!e) ficha.push(`${nome(i)} não está no catálogo. Cadastre a ficha técnica na Safira e escolha o equipamento na opção.`)
    else {
      const u = avaliarUtilizavel(e.tipo, e.especificacoes, { fabricante: e.fabricante, modelo: e.modelo, subtipo: e.especificacoes?.subtipo })
      if (!u.utilizavel) ficha.push(`A ficha de ${nome(i)} está incompleta no catálogo. Complete na Safira.`)
    }
  }
  if (ficha.length) return nao(ficha)

  const topologia = a.topologia ?? invs[0].tipo
  const fe = projeto.fatura_extracao ?? {}
  const rede = sistemaDaRede({ tensao: fe.tensao_v ?? fe.tensao, tipoLigacao: fe.tipo_ligacao, concessionaria: fe.concessionaria, uf: projeto.localizacao?.estado })
  const fases = fasesDaInstalacao(fe.tipo_ligacao)
  const motivos = invs.flatMap((i, k) => {
    const t = tipoDoCatalogo(cats[k])
    const fora = foraDoSistemaDaRede(cats[k].especificacoes ?? {}, rede)
    const f = num(canonico(cats[k]).fases)
    return [
      t && (t === 'micro') !== (topologia === 'micro') && `${nome(i)} ${t === 'micro' ? 'é' : 'não é'} microinversor, e a opção está como ${topologia === 'micro' ? 'microinversor' : 'string'}.`,
      fora && `${nome(i)}: ${fora}.`,
      !faseServe(f, fases).serve && `${nome(i)} é de ${f} fases e a ligação do cliente é ${String(fe.tipo_ligacao).toLowerCase()}.`,
    ].filter(Boolean)
  })
  if (motivos.length) return nao(motivos)

  const total = paineis.reduce((s, p) => s + num(p.quantidade), 0)
  // Strings montadas e aprovadas à mão em "MPPT e strings" valem mais que a sugestão.
  const eng = projeto.engenharia_eletrica
  if (topologia !== 'micro' && eng?.compatibilidade?.compativel === true && num(eng.arranjo?.total_modulos) === total) return { liberado: true, motivos: [], strings: null }
  const clima = climaDe(projeto)
  if (topologia === 'otimizador') return nao(['Kit com otimizador: monte a distribuição em "MPPT e strings" e salve.'])
  if (paineis.length > 1 || (topologia !== 'micro' && invs.length > 1)) return nao(['O kit tem mais de um modelo. Monte a distribuição em "MPPT e strings" e salve.'])
  const r = topologia === 'micro' ? avaliarMicro({ painel: paineis[0], mod: mods[0], invs, cats, clima, total })
    : avaliarString({ painel: paineis[0], mod: mods[0], inv: invs[0], catInv: cats[0], clima, total })
  return r.motivos.length ? nao(r.motivos) : { liberado: true, motivos: [], strings: r.strings ?? null }
}
