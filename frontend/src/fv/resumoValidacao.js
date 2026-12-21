/**
 * Resumo legível da validação elétrica — o que o operador precisa ver depois de
 * "Validar arranjo".
 *
 * Antes a tela só listava avisos e erros: um arranjo TODO CERTO não mostrava
 * nada, nem um "compatível". Aqui o veredito e os números do validador viram
 * frases curtas. Nada é recalculado: tudo vem da resposta do servidor (ou, para
 * o CC/CA do inversor inteiro, do classificador canônico).
 */
import { classificarOversizing, STATUS_OVERSIZING, LIMITE_CRITICO_CC_CA } from '@fortesolar/fv-shared/engenharia/classificacao-oversizing'

const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const v0 = (x) => (num(x) === null ? '—' : `${Math.round(num(x))} V`)
const a1 = (x) => (num(x) === null ? '—' : `${num(x).toFixed(1).replace('.', ',')} A`)

/** Uma linha por critério, com ✓/⚠/⛔. `r` = resposta de /compatibilidade-eletrica. */
export function resumoDoMppt(r) {
  if (!r) return null
  const c = r.calculos ?? {}
  const l = r.limites ?? {}
  const ac = r.avaliacao_corrente ?? {}
  // A relação CC/CA é do inversor inteiro e tem resumo próprio.
  const erros = (r.erros ?? []).filter((e) => !String(e?.codigo ?? '').startsWith('OVERSIZING_'))
  const semErro = erros.length === 0 && (r.compativel === true || (r.erros ?? []).length > 0)
  const okDe = (s) => (s === 'incompativel' ? false : s === 'ok' ? true : null)
  const faltaDe = (x) => (x?.status === 'nao_avaliado' && x.motivo ? ` — não avaliada: ${x.motivo}`
    : x?.herdado ? ' ⚠ limite de outro MPPT' : '')
  // Dentro do limite de OUTRO MPPT: ⚠ em vez de ✓ (o deste não está no catálogo).
  const okCorrente = (x) => (x?.herdado && x.status === 'ok' ? null : okDe(x?.status))
  const linhas = [
    {
      rotulo: 'Tensão no frio',
      texto: `Voc da string ${v0(c.voc_string_max)} — máximo do inversor ${v0(l.tensao_max_inversor)}`,
      ok: num(c.voc_string_max) !== null && num(l.tensao_max_inversor) !== null
        ? num(c.voc_string_max) <= num(l.tensao_max_inversor) : null,
    },
    {
      rotulo: 'Faixa MPPT',
      texto: `Vmpp ${v0(c.vmpp_string_quente)} (calor) a ${v0(c.vmpp_string_frio)} (frio) — faixa ${v0(l.faixa_mppt_min)} a ${v0(l.faixa_mppt_max)}`,
      ok: [c.vmpp_string_quente, c.vmpp_string_frio, l.faixa_mppt_min, l.faixa_mppt_max].every((x) => num(x) !== null)
        ? num(c.vmpp_string_quente) >= num(l.faixa_mppt_min) && num(c.vmpp_string_frio) <= num(l.faixa_mppt_max) : null,
    },
    {
      rotulo: 'Corrente de operação',
      texto: `${a1(ac.operacao?.impp_total)} de ${a1(ac.operacao?.limite_a)}${faltaDe(ac.operacao)}`,
      ok: okCorrente(ac.operacao),
    },
    {
      rotulo: 'Corrente de curto-circuito',
      texto: `${a1(ac.curto_circuito?.isc_operacao)} de ${a1(ac.curto_circuito?.limite_a)}${faltaDe(ac.curto_circuito)}`,
      ok: okCorrente(ac.curto_circuito),
    },
  ]
  const faltam = [ac.operacao, ac.curto_circuito].some((x) => x?.status === 'nao_avaliado')
    || linhas.slice(0, 2).some((ln) => ln.ok === null)
  const atencao = [ac.operacao, ac.curto_circuito].some((x) => x?.herdado) || (r.warnings ?? []).some((w) => !String(w?.codigo ?? '').startsWith('OVERSIZING_') && w?.escopo !== 'inversor')
  const rotulo = faltam ? '— Compatível no que foi avaliado; há item não avaliado'
    : atencao ? '⚠ Compatível, com atenção' : '✓ Compatível'
  return { compativel: semErro, rotulo, linhas }
}

/**
 * Relação CC/CA do inversor INTEIRO. O validador avalia por MPPT e, com MPPTs
 * desiguais, não fecha o total — aqui fecha, pelo classificador canônico.
 */
export function resumoDoInversor({ modulosDistribuidos, potenciaModuloW, potenciaCaKw, oversizingMax = null }) {
  const n = num(modulosDistribuidos)
  const w = num(potenciaModuloW)
  const cc = n !== null && w !== null ? (n * w) / 1000 : null
  const o = classificarOversizing({ potenciaCcKwp: cc, potenciaCaKw: potenciaCaKw, limiteFabricante: oversizingMax })
  if (o.fator === null) return null
  const fator = o.fator.toFixed(2).replace('.', ',')
  const kwp = cc.toFixed(2).replace('.', ',')
  const kw = Number(potenciaCaKw).toFixed(2).replace('.', ',')
  const base = `${kwp} kWp ÷ ${kw} kW = ${fator}×`
  if (o.status === STATUS_OVERSIZING.INCOMPATIVEL) return { ok: false, texto: `${base} — acima do teto de ${LIMITE_CRITICO_CC_CA.toFixed(2).replace('.', ',')}× do sistema.` }
  if (o.status === STATUS_OVERSIZING.ATENCAO) return { ok: null, texto: `${base} — acima do limite do fabricante; haverá clipping nos picos.` }
  const fab = o.limite_fabricante === null ? ' Limite do fabricante não cadastrado.' : ''
  const sub = o.subdimensionado ? ' Gerador menor que o inversor.' : ''
  return { ok: true, texto: `${base} — dentro do teto de ${LIMITE_CRITICO_CC_CA.toFixed(2).replace('.', ',')}× do sistema.${fab}${sub}` }
}
