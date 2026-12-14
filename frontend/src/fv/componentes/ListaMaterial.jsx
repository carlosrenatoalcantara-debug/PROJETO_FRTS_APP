import { useCallback, useEffect, useState } from 'react'
import { cadastrarMaterialDaLista, obterListaMaterial } from '../api/agregadosFvApi'

/**
 * Lista de material elétrico — 2026-12-07.
 *
 * O servidor tira os itens do MESMO modelo do unifilar e casa cada um com o
 * Catálogo Mestre (o mesmo do EV). Tem preço de referência → aparece; não
 * tem → fica em branco; não existe no catálogo → pergunta se quer cadastrar.
 * Metragem de cabo e infraestrutura: padrão de obra (25 m por condutor etc.), ajustado pelo instalador no link.
 */
const GRUPOS = ['CC', 'CA', 'Quadro', 'Aterramento', 'Infraestrutura']
const moeda = (v) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? ''
  : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }))
const lerNum = (t) => {
  const n = Number(String(t ?? '').replace(',', '.'))
  return String(t ?? '').trim() === '' || !Number.isFinite(n) || n < 0 ? null : n
}

function Cadastro({ item, onFeito, onCancelar }) {
  const [preco, setPreco] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState(null)
  async function salvar() {
    setSalvando(true); setErro(null)
    try { await cadastrarMaterialDaLista(item, preco); onFeito() } catch (e) { setErro(e.message) } finally { setSalvando(false) }
  }
  return (
    <div className="mt-1 rounded border border-sky-200 bg-sky-50 p-2 text-xs" role="dialog" aria-label={`Cadastrar ${item.descricao}`}>
      <p className="text-brand-ink">Cadastrar <strong>{item.descricao}</strong> no catálogo de materiais?</p>
      <label className="mt-1 flex items-center gap-2">
        Preço de referência (R$/{item.unidade}, opcional)
        <input value={preco} onChange={(e) => setPreco(e.target.value)} inputMode="decimal"
          className="w-24 rounded border border-brand-line px-1 py-0.5" aria-label="Preço de referência" />
      </label>
      {erro && <p className="mt-1 text-red-700" role="alert">{erro}</p>}
      <div className="mt-1 flex gap-2">
        <button type="button" onClick={salvar} disabled={salvando}
          className="rounded bg-sky-700 px-2 py-0.5 font-medium text-white disabled:opacity-50">{salvando ? 'Cadastrando…' : 'Cadastrar'}</button>
        <button type="button" onClick={onCancelar} className="underline">cancelar</button>
      </div>
    </div>
  )
}

export default function ListaMaterial({ projetoId }) {
  const [dados, setDados] = useState(null)
  const [erro, setErro] = useState(null)
  const [qtd, setQtd] = useState({})
  const [cadastrando, setCadastrando] = useState(null)

  const carregar = useCallback(async () => {
    try { setDados(await obterListaMaterial(projetoId)); setErro(null) } catch (e) { setErro(e.message) }
  }, [projetoId])
  useEffect(() => { carregar() }, [carregar])

  const itens = dados?.itens ?? []
  const quantidade = (it) => (it.quantidade !== null && it.quantidade !== undefined ? it.quantidade : lerNum(qtd[it.chave]))
  const subtotal = (it) => {
    const q = quantidade(it); const p = it.material?.preco
    return q === null || p === null || p === undefined ? null : q * p
  }
  const faltam = itens.filter((it) => subtotal(it) === null).length
  const total = itens.reduce((s, it) => s + (subtotal(it) ?? 0), 0)

  return (
    <section className="mt-6 rounded border border-brand-line bg-white p-4" aria-label="Lista de material elétrico">
      <h3 className="text-sm font-semibold text-brand-ink">Lista de material elétrico</h3>
      <p className="mt-0.5 text-xs text-brand-muted">Do diagrama unifilar. Preço do catálogo de materiais (o mesmo do EV); sem preço, fica em branco.</p>
      {erro && <p className="mt-2 text-sm text-red-700" role="alert">{erro}</p>}
      {!dados && !erro && <p className="mt-2 text-sm text-brand-muted">Carregando…</p>}
      {dados?.impedimento && <p className="mt-2 text-sm text-amber-800">{dados.impedimento.motivo}</p>}
      {dados && !dados.impedimento && itens.length === 0 && <p className="mt-2 text-sm text-brand-muted">Nenhum material novo a comprar.</p>}

      {itens.length > 0 && (
        <table className="mt-2 w-full text-sm">
          <thead><tr className="text-left text-[11px] uppercase tracking-wide text-brand-muted">
            <th className="pr-3">Item</th><th className="pr-3">Onde</th><th className="pr-3 text-right">Qtd.</th>
            <th className="pr-3 text-right">Preço ref.</th><th className="text-right">Subtotal</th>
          </tr></thead>
          {GRUPOS.filter((g) => itens.some((i) => i.grupo === g)).map((g) => (
            <tbody key={g}>
              <tr><td colSpan={5} className="pt-3 text-xs font-semibold text-brand-ink">{g}</td></tr>
              {itens.filter((i) => i.grupo === g).map((it) => (
                <tr key={it.chave} className="border-t border-brand-line align-top">
                  <td className="py-1.5 pr-3">
                    <div className="font-medium text-brand-ink">{it.material?.descricao ?? it.descricao}</div>
                    {it.nota && <div className="text-xs italic text-brand-muted">{it.nota}</div>}
                    {!it.material && it.sem_template && (
                      <div className="text-xs text-amber-800">Categoria “{it.categoria}” sem modelo de cadastro no catálogo.</div>
                    )}
                    {!it.material && !it.sem_template && cadastrando !== it.chave && (
                      <button type="button" className="text-xs text-sky-700 underline" onClick={() => setCadastrando(it.chave)}>
                        Não está no catálogo — cadastrar?
                      </button>
                    )}
                    {cadastrando === it.chave && (
                      <Cadastro item={it} onCancelar={() => setCadastrando(null)}
                        onFeito={async () => { setCadastrando(null); await carregar() }} />
                    )}
                  </td>
                  <td className="py-1.5 pr-3 text-xs text-brand-muted">{(it.origens ?? []).join('; ')}</td>
                  <td className="whitespace-nowrap py-1.5 pr-3 text-right">
                    {it.quantidade !== null && it.quantidade !== undefined
                      ? `${it.quantidade} ${it.unidade}`
                      : <input value={qtd[it.chave] ?? ''} onChange={(e) => setQtd((q) => ({ ...q, [it.chave]: e.target.value }))}
                          placeholder="informar" inputMode="decimal" aria-label={`Quantidade de ${it.descricao}`}
                          className="w-20 rounded border border-brand-line px-1 py-0.5 text-right" />}
                  </td>
                  <td className="whitespace-nowrap py-1.5 pr-3 text-right">{moeda(it.material?.preco)}</td>
                  <td className="whitespace-nowrap py-1.5 text-right">{moeda(subtotal(it))}</td>
                </tr>
              ))}
            </tbody>
          ))}
          <tfoot><tr className="border-t-2 border-brand-line">
            <td colSpan={4} className="pt-2 text-right text-xs text-brand-muted">
              Total{faltam ? ` parcial (${faltam} ${faltam === 1 ? 'item' : 'itens'} sem quantidade ou preço)` : ''}
            </td>
            <td className="pt-2 text-right font-semibold" aria-label="Total">{moeda(total)}</td>
          </tr></tfoot>
        </table>
      )}
    </section>
  )
}
