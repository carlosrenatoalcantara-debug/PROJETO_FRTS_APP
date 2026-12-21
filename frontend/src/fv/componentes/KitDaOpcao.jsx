/**
 * KitDaOpcao — resumo do kit de uma opção da proposta (2026-12-01).
 *
 * Lê o item de `GET /:id/opcoes` (inversores[], modulos[], estrutura,
 * topologia, orcamento, kit) — o mesmo leitor nas telas Proposta e
 * Orçamento, para as duas mostrarem a opção igual. Segmento sem fato é omitido.
 */
const MOEDA = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const NUM = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 })

const TOPOLOGIA = { micro: 'Microinversor', string: 'String', hibrido: 'Híbrido', otimizador: 'Otimizador' }
const ESTADO_ORC = { RASCUNHO: 'orçamento em rascunho', EMITIDO: 'orçamento emitido', APROVADO: 'orçamento aprovado' }

const numero = (v) => {
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : v
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null
}
const nomeDe = (e) => [e?.marca, e?.modelo].filter(Boolean).join(' ').trim()

/**
 * Linhas do resumo. Puro — exportado para teste.
 *
 * O kWp é o do KIT (Σ placas, calculado no servidor em `kit`), não a potência
 * necessária: duas opções com placas diferentes mostram potências diferentes.
 * A necessidade é do grupo e entra só como referência do atendimento.
 */
export function resumoDoKit(opcao) {
  if (!opcao) return { cabecalho: [], energia: null, itens: [] }
  const kwp = numero(opcao.kit?.potencia_kwp)
  const total = opcao.orcamento?.total_venda_r
  const cabecalho = [
    kwp !== null ? `${NUM.format(kwp)} kWp` : null,
    TOPOLOGIA[opcao.topologia] ?? null,
    typeof total === 'number' && Number.isFinite(total) ? MOEDA.format(total) : null,
    opcao.orcamento ? (ESTADO_ORC[opcao.orcamento.estado] ?? null) : 'sem orçamento salvo',
  ].filter(Boolean)

  const geracao = numero(opcao.kit?.geracao_mensal_kwh)
  const atend = numero(opcao.kit?.atendimento_pct)
  const nec = numero(opcao.kit?.necessidade_kwp)
  const energia = [
    geracao !== null ? `gera ~${NUM.format(geracao)} kWh/mês` : null,
    atend !== null ? `${atend}% da potência necessária${nec !== null ? ` (${NUM.format(nec)} kWp)` : ''}` : null,
  ].filter(Boolean).join(' · ') || null

  const itens = []
  for (const m of opcao.modulos ?? []) {
    const nome = nomeDe(m)
    if (!nome) continue
    const w = numero(m.potencia_w)
    const q = numero(m.quantidade)
    itens.push(`${q !== null ? `${q} × ` : ''}${nome}${w !== null ? ` ${NUM.format(w)} W` : ''}`)
  }
  for (const i of opcao.inversores ?? []) {
    const nome = nomeDe(i)
    if (!nome) continue
    const kw = numero(i.potencia_kw)
    const q = numero(i.quantidade)
    itens.push(`${q !== null ? `${q} × ` : ''}${nome}${kw !== null ? ` (${NUM.format(kw)} kW)` : ''}`)
  }
  for (const o of opcao.otimizadores ?? []) {
    const nome = nomeDe(o)
    const q = numero(o.quantidade)
    if (nome) itens.push(`${q !== null ? `${q} × ` : ''}${nome} (otimizador ${o.modulos_por_otimizador === 2 ? '2/1' : '1/1'})`)
  }
  if (opcao.estrutura) itens.push(`Estrutura: ${opcao.estrutura}`)
  return { cabecalho, energia, itens }
}

export default function KitDaOpcao({ opcao, className = '' }) {
  const { cabecalho, energia, itens } = resumoDoKit(opcao)
  if (!cabecalho.length && !itens.length) return null
  return (
    <div data-testid="kit-da-opcao" className={`text-sm ${className}`}>
      {cabecalho.length > 0 && <p className="text-slate-800">{cabecalho.join(' · ')}</p>}
      {energia && <p className="text-xs text-emerald-800" data-testid="energia-da-opcao">{energia}</p>}
      {itens.length > 0 ? (
        <ul className="mt-1 space-y-0.5 text-xs text-slate-600">
          {itens.map((t) => <li key={t}>{t}</li>)}
        </ul>
      ) : (
        <p className="mt-1 text-xs text-amber-700">Kit ainda não montado.</p>
      )}
    </div>
  )
}
