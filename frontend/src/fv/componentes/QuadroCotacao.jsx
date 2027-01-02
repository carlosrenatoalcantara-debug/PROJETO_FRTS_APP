import { useState } from 'react'

/**
 * Comparação das lojas — 2027-01-02 (desenho do usuário): uma linha por item com
 * a loja mais barata; a seta abre as outras. Tocar em outra loja escolhe ela.
 * Orçamento incompleto é acusado pelo nome do item e nunca ganha no total.
 */
export const moeda = (v) => (v === null || v === undefined ? '—' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }))
export const qtd = (v) => (v === null || v === undefined ? '—' : String(v).replace('.', ','))
const MOTIVO = { aguardando: 'ainda não respondeu', nao_tem: 'não tem', nao_cotou: 'não cotou este item', nao_pedido: 'você não pediu a esta loja' }

function Alertas({ v }) {
  return (<>
    {v.alternativa && <span className="block text-xs text-amber-800">⚠️ produto diferente do pedido{v.descricao_loja ? `: ${v.descricao_loja}` : ''}</span>}
    {v.antigo && <span className="block text-xs text-amber-800">⚠️ preço com mais de 30 dias</span>}
    {v.observacao && <span className="block text-xs text-slate-500">{v.observacao}</span>}
  </>)
}

function Item({ l, aoEscolher }) {
  const [aberto, setAberto] = useState(false)
  const vale = l.valores.find((v) => v.cotacao_id === l.vale) ?? null
  const outras = l.valores.filter((v) => v !== vale)
    .sort((a, b) => (a.valor_unitario ?? Infinity) - (b.valor_unitario ?? Infinity))
  const un = l.unidade ? `/${l.unidade}` : ''
  const baratoDiferente = outras.some((v) => v.alternativa && v.valor_unitario !== null && (!vale || v.valor_unitario < vale.valor_unitario))
  return (
    <li className="py-2">
      <button type="button" className="flex w-full items-start gap-2 text-left" aria-expanded={aberto} onClick={() => setAberto((x) => !x)}>
        <span className="min-w-0 flex-1">
          <span className="block text-sm text-slate-900">{l.descricao} <span className="text-xs text-slate-500">· {qtd(l.quantidade)} {l.unidade ?? ''}</span></span>
          {vale
            ? <span className="block text-sm"><strong className="text-emerald-700">{moeda(vale.valor_unitario)}{un}</strong> ({vale.fornecedor}){vale.escolhida && <span className="text-xs text-slate-600"> · escolhida por você</span>}</span>
            : <span className="block text-sm font-medium text-red-700">??? sem preço</span>}
          {vale && <Alertas v={vale} />}
          {!aberto && baratoDiferente && <span className="block text-xs text-amber-800">⚠️ há oferta de produto diferente: abra para ver</span>}
        </span>
        <span aria-hidden="true" className="px-1 text-lg leading-none text-slate-500">{aberto ? '▴' : '▾'}</span>
      </button>
      {aberto && (
        <ul className="ml-3 mt-1 border-l-2 border-slate-200 pl-3">
          {outras.map((v) => (
            <li key={v.cotacao_id} className="flex items-start gap-2 py-1 text-sm">
              <span className="min-w-0 flex-1">{v.fornecedor}: {v.valor_unitario === null ? <span className="text-slate-500">??? {MOTIVO[v.motivo]}</span> : <strong>{moeda(v.valor_unitario)}{un}</strong>}<Alertas v={v} /></span>
              {v.valor_unitario !== null && <button type="button" className="shrink-0 rounded border border-slate-300 px-2 py-0.5 text-xs" aria-label={`Comprar ${l.descricao} na ${v.fornecedor}`} onClick={() => aoEscolher(l.id, v.cotacao_id)}>comprar aqui</button>}
            </li>
          ))}
          {outras.length === 0 && <li className="py-1 text-xs text-slate-500">Nenhuma outra loja nesta cotação.</li>}
          {vale?.escolhida && <li><button type="button" className="text-xs underline" onClick={() => aoEscolher(l.id, null)}>voltar para a mais barata</button></li>}
        </ul>
      )}
    </li>
  )
}

function Loja({ c, total }) {
  return (
    <li className="py-2 text-sm">
      <div className="flex gap-2">
        <span className="min-w-0 flex-1 font-medium">{c.fornecedor}{c.melhor && <span className="text-emerald-700"> ★ menor total completo</span>}</span>
        <span className={`whitespace-nowrap ${c.melhor ? 'font-semibold text-emerald-700' : ''}`}>{c.respondeu ? moeda(c.total) : <span className="text-amber-700">aguardando</span>}</span>
      </div>
      {c.faltando > 0 && (
        <div className="mt-1 rounded border border-red-200 bg-red-50 p-2 text-xs text-red-800">
          <p className="font-semibold">⚠️ Orçamento incompleto: faltam {c.faltando} de {c.pedidos ?? total} itens. Não compare este total.</p>
          <ul className="mt-1 list-disc pl-4">{c.faltantes.map((f) => <li key={f.id}>{f.descricao}{f.diferente ? ' (cotou produto diferente)' : ''}</li>)}</ul>
          {c.total_completado != null && <p className="mt-1">Comprando o que falta nas outras lojas, o total fica <strong>{moeda(c.total_completado)}</strong>.</p>}
          {c.cobranca && (c.cobranca.whatsapp
            ? <a className="mt-1 inline-block rounded bg-emerald-700 px-2 py-1 text-white" href={c.cobranca.whatsapp} target="_blank" rel="noopener noreferrer">Pedir o que faltou no WhatsApp</a>
            : <button type="button" className="mt-1 underline" onClick={() => navigator.clipboard?.writeText(c.cobranca.texto).catch(() => {})}>copiar mensagem pedindo o que faltou</button>)}
        </div>
      )}
      {c.nao_pedidos?.length > 0 && (
        <p className="mt-1 text-xs text-amber-800">⚠️ A esta loja você não pediu: {c.nao_pedidos.map((f) => f.descricao).join('; ')}. O total dela não concorre com o das outras.{c.respondeu && !c.faltando && c.total_completado != null ? ` Comprando isso nas outras lojas, fica ${moeda(c.total_completado)}.` : ''}</p>
      )}
      {c.respondeu && (
        <p className="mt-0.5 text-xs text-slate-500">
          {[c.frete != null ? `frete ${moeda(c.frete)} incluído` : 'frete não informado', c.prazo_dias != null && `prazo ${c.prazo_dias} dia(s)`,
            c.validade_dias != null && `validade ${c.validade_dias} dia(s)`, c.orcamento?.numero && `orçamento nº ${c.orcamento.numero}`, c.antigo && '⚠️ mais de 30 dias'].filter(Boolean).join(' · ')}
        </p>
      )}
      {c.orcamento?.desconto > 0 && <p className="text-xs text-slate-600">Ofereceu {moeda(c.orcamento.desconto)} de desconto na compra inteira (não entra na comparação).</p>}
      {c.observacao && <p className="text-xs text-slate-600">{c.observacao}</p>}
    </li>
  )
}

export default function QuadroCotacao({ quadro, aoEscolher = () => {} }) {
  if (!quadro?.fornecedores?.length) return null
  const { compra } = quadro
  return (
    <div className="mt-4" aria-label="Quadro comparativo">
      <h4 className="text-sm font-semibold text-slate-900">Menor preço de cada item</h4>
      <p className="text-xs text-slate-500">Toque no item para ver as outras lojas.</p>
      <ul className="divide-y divide-slate-100">{quadro.linhas.map((l) => <Item key={l.id} l={l} aoEscolher={aoEscolher} />)}</ul>
      {compra && (
        <div className="mt-2 rounded bg-slate-50 p-3 text-sm">
          <p className="flex gap-2 font-semibold"><span className="flex-1">Comprando cada item na loja acima ({compra.lojas} loja{compra.lojas === 1 ? '' : 's'})</span><span>{moeda(compra.total)}</span></p>
          {compra.economia != null && <p className="text-xs text-emerald-700">Economia de {moeda(compra.economia)} contra a melhor loja completa.</p>}
          {compra.sem_preco.length > 0 && <p className="mt-1 text-xs font-medium text-red-700">⚠️ Este total não inclui {compra.sem_preco.length} item(ns) que nenhuma loja cotou: {compra.sem_preco.join('; ')}.</p>}
          {compra.sem_quantidade.length > 0 && <p className="mt-1 text-xs text-amber-800">⚠️ Sem quantidade na lista, fora dos totais: {compra.sem_quantidade.join('; ')}.</p>}
        </div>
      )}
      <h4 className="mt-4 text-sm font-semibold text-slate-900">Tudo em uma loja só</h4>
      <ul className="divide-y divide-slate-100">{quadro.fornecedores.map((c) => <Loja key={c.cotacao_id} c={c} total={quadro.linhas.length} />)}</ul>
    </div>
  )
}
