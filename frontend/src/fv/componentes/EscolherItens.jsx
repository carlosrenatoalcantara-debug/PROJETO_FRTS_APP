import { qtd } from './QuadroCotacao'

/**
 * O que pedir às lojas marcadas — 2027-01-02. Mostra tudo que o projeto usa, com
 * a quantidade editável. O que costuma vir no kit começa desmarcado e sem
 * quantidade: às vezes o kit vem curto e se compra só o que faltou. Estrutura não
 * está na lista do projeto: entra, como qualquer outra coisa, em "Adicionar item".
 */
const UNIDADES = ['un', 'm', 'barra', 'rolo', 'pç', 'kg', 'cx', 'par']
const br = (v) => (v === null || v === undefined ? '' : String(v).replace('.', ','))
const positivo = (v) => Number(String(v).trim().replace(',', '.')) > 0

/** Lista do projeto + último pedido aberto → linhas da tela. */
export function linhasIniciais(itens = [], ultimos = null) {
  const antes = new Map((ultimos ?? []).map((u) => [u.id, u]))
  return [
    ...itens.map((i) => ({ ...i, marcado: ultimos ? antes.has(i.id) : !i.kit, pedir: br(antes.has(i.id) ? antes.get(i.id).quantidade : i.kit ? null : i.quantidade) })),
    ...(ultimos ?? []).filter((u) => String(u.id).startsWith('x')).map((u) => ({ ...u, avulso: true, marcado: true, pedir: br(u.quantidade) })),
  ]
}

const falta = (l) => l.marcado && ((l.avulso && !l.descricao.trim()) || (!positivo(l.pedir) && !(l.quantidade === null && !l.kit && !l.avulso && !String(l.pedir).trim())))

/** Linhas da tela → corpo do pedido. `ok` = dá para enviar. */
export function pedidoDasLinhas(linhas) {
  const ls = linhas.filter((l) => l.marcado)
  return { ok: ls.length > 0 && !ls.some(falta),
    itens: ls.map((l) => (l.avulso ? { descricao: l.descricao.trim(), unidade: l.unidade, quantidade: String(l.pedir).trim() } : { id: l.id, quantidade: String(l.pedir).trim() })) }
}

const inp = 'rounded border border-slate-300 bg-white px-2 py-1 text-sm'

export default function EscolherItens({ linhas, aoMudar, repetidas = [] }) {
  const mudar = (id, x) => aoMudar(linhas.map((l) => (l.id === id ? { ...l, ...x } : l)))
  const todas = (f) => aoMudar(linhas.map((l) => ({ ...l, marcado: f(l) })))
  const novo = () => aoMudar([...linhas, { id: `x-${Date.now()}-${linhas.length}`, avulso: true, descricao: '', unidade: 'un', quantidade: null, marcado: true, pedir: '' }])
  const quantidade = (l) => (
    <span className="flex shrink-0 items-center gap-1">
      <input inputMode="decimal" aria-label={`Quantidade de ${l.descricao || 'item novo'}`} value={l.pedir} placeholder={l.kit ? 'faltam' : l.avulso ? 'qtd.' : ''}
        className={`${inp} w-16 text-right ${falta(l) ? 'border-red-500' : ''}`} onChange={(e) => mudar(l.id, { pedir: e.target.value })} />
      {!l.avulso && <span className="w-9 text-xs">{l.unidade ?? ''}</span>}
    </span>
  )
  const linha = (l) => (
    <li key={l.id} className={`flex items-center gap-2 py-1.5 text-sm ${l.marcado ? '' : 'text-slate-500'}`}>
      <label className="flex min-w-0 flex-1 items-start gap-2">
        <input type="checkbox" className="mt-1" checked={l.marcado} onChange={() => mudar(l.id, { marcado: !l.marcado })} aria-label={`Pedir ${l.descricao}`} />
        <span className="min-w-0">{l.descricao}{(l.kit || (l.marcado && l.quantidade !== null && br(l.quantidade) !== String(l.pedir).trim())) && <span className="block text-xs text-slate-500">o projeto usa {l.quantidade === null ? 'quantidade não calculada' : `${qtd(l.quantidade)} ${l.unidade ?? ''}`}</span>}</span>
      </label>
      {l.marcado ? quantidade(l) : !l.kit && <span className="whitespace-nowrap text-xs">{l.quantidade === null ? 'sem quantidade' : `${qtd(l.quantidade)} ${l.unidade ?? ''}`}</span>}
    </li>
  )
  const avulsas = linhas.filter((l) => l.avulso)
  const kit = linhas.filter((l) => l.kit)
  const marcadas = linhas.filter((l) => l.marcado)
  return (
    <section className="mt-3 rounded border border-slate-300 p-3" aria-label="Itens do pedido">
      <h4 className="text-sm font-semibold text-slate-900">O que você vai pedir?</h4>
      <p className="text-xs text-slate-600">Desmarque o que você já tem, ou diminua a quantidade. {marcadas.length} de {linhas.length} itens marcados.</p>
      <div className="mt-1 flex gap-4 text-xs">
        <button type="button" className="underline" onClick={() => todas((l) => !l.kit)}>marcar tudo, menos o kit</button>
        <button type="button" className="underline" onClick={() => todas(() => false)}>desmarcar tudo</button>
      </div>
      <ul className="mt-1 divide-y divide-slate-100">{linhas.filter((l) => !l.kit && !l.avulso).map(linha)}</ul>
      {kit.length > 0 && (<>
        <p className="mt-2 text-xs font-medium text-amber-800">Costuma vir no kit. Se veio pouco, marque e digite só o que falta:</p>
        <ul className="divide-y divide-slate-100">{kit.map(linha)}</ul>
      </>)}
      <ul className="mt-1 divide-y divide-slate-100">
        {avulsas.map((l) => (
          <li key={l.id} className="flex flex-wrap items-center gap-2 py-1.5">
            <input aria-label="Nome do item" placeholder="Material e medida" className={`${inp} min-w-0 flex-1 basis-40 ${l.descricao.trim() ? '' : 'border-red-500'}`} value={l.descricao} onChange={(e) => mudar(l.id, { descricao: e.target.value })} />
            {quantidade(l)}
            <input list="unidades-avulso" maxLength={12} placeholder="un" aria-label={`Unidade de ${l.descricao || 'item novo'}`} className={`${inp} w-16`} value={l.unidade} onChange={(e) => mudar(l.id, { unidade: e.target.value })} />
            <button type="button" className="text-xs text-red-700 underline" onClick={() => aoMudar(linhas.filter((x) => x.id !== l.id))}>tirar</button>
          </li>
        ))}
      </ul>
      <datalist id="unidades-avulso">{UNIDADES.map((u) => <option key={u} value={u} />)}</datalist>
      <button type="button" className="mt-2 rounded border border-slate-400 px-3 py-1.5 text-sm font-medium" onClick={novo}>+ Adicionar item</button>
      {avulsas.length === 0 && <p className="mt-1 text-xs text-slate-500">Para qualquer material que não está na lista: peça da estrutura, ferramenta, consumível…</p>}
      {avulsas.length > 0 && <p className="text-xs text-slate-500">Escreva a medida junto do nome (ex.: Terminal final 35 mm), para a loja cotar a peça certa.</p>}
      {marcadas.length === 0 && <p role="alert" className="mt-1 text-sm text-red-700">Marque ao menos um item.</p>}
      {marcadas.some(falta) && <p role="alert" className="mt-1 text-sm text-red-700">Falta preencher o que está em vermelho.</p>}
      {repetidas.length > 0 && <p className="mt-2 text-xs text-amber-800">⚠️ {repetidas.join(', ')} já tem pedido aberto. Se este for no lugar do antigo, cancele o antigo em &quot;Pedidos&quot;, para a comparação não misturar os dois.</p>}
    </section>
  )
}
