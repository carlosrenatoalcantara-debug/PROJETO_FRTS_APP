/**
 * Lista de material CONGELADA no Projeto Executivo (2026-12-08) — somente
 * leitura. É a mesma que vai ao instalador pelo link; a lista viva (editável,
 * com cadastro no catálogo) fica na Engenharia.
 */
const moeda = (v) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? '—'
  : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }))

export default function ListaMaterialCongelada({ lista, mostrarPreco = true }) {
  if (!lista) return null
  const itens = lista.itens ?? []
  const grupos = [...new Set(itens.map((i) => i.grupo))]
  return (
    <div aria-label="Lista de material do Executivo">
      {lista.origem === 'viva' && (
        <p className="mb-2 text-xs text-amber-800">
          Esta revisão foi emitida antes de a lista ser congelada: mostrando a lista atual da Engenharia.
        </p>
      )}
      {itens.length === 0 ? <p className="text-sm text-brand-muted">{lista.impedimento?.motivo ?? 'Sem itens.'}</p> : (
        <table className="w-full text-sm">
          <thead><tr className="text-left text-[11px] uppercase tracking-wide text-brand-muted">
            <th className="pr-3">Item</th><th className="pr-3">Onde</th><th className="pr-3 text-right">Qtd.</th>{mostrarPreco && <th className="text-right">Preço ref.</th>}
          </tr></thead>
          {grupos.map((g) => (
            <tbody key={g}>
              <tr><td colSpan={4} className="pt-3 text-xs font-semibold text-brand-ink">{g}</td></tr>
              {itens.filter((i) => i.grupo === g).map((i, k) => (
                <tr key={k} className="border-t border-brand-line align-top">
                  <td className="py-1.5 pr-3"><div className="font-medium">{i.descricao}{i.kit && <span className="ml-1 rounded bg-sky-100 px-1.5 text-[11px] font-normal text-sky-800">vem no kit</span>}</div>{i.nota && <div className="text-xs italic text-brand-muted">{i.nota}</div>}</td>
                  <td className="py-1.5 pr-3 text-xs text-brand-muted">{(i.origens ?? []).join('; ')}</td>
                  <td className="whitespace-nowrap py-1.5 pr-3 text-right">{i.quantidade !== null && i.quantidade !== undefined ? `${i.quantidade} ${i.unidade}` : 'conforme obra'}</td>
                  {mostrarPreco && <td className="whitespace-nowrap py-1.5 text-right">{moeda(i.preco)}</td>}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      )}
    </div>
  )
}
