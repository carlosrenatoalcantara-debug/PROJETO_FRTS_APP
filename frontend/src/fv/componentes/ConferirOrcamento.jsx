import { useState } from 'react'
import { confirmarOrcamentoMaterial } from '../api/agregadosFvApi'
import { moeda, qtd } from './QuadroCotacao'

/**
 * Conferência do orçamento lido — 2027-01-02. Verde = bateu; amarelo = olhar;
 * vermelho = a loja não cotou. Nada é gravado sem o botão no fim.
 */
const br = (v) => (v === null || v === undefined ? '' : String(v).replace('.', ','))
const COR = { certo: 'border-emerald-300 bg-emerald-50', conferir: 'border-amber-300 bg-amber-50', diferente: 'border-amber-400 bg-amber-50', faltou: 'border-red-300 bg-red-50', antes: 'border-slate-300 bg-slate-50' }
const ROTULO = { certo: '✓ bateu', conferir: '? confira', diferente: '⚠️ produto diferente', faltou: '✗ a loja não cotou', antes: 'já estava salvo' }

function inicial(dados) {
  const antes = new Map((dados.atual ?? []).map((p) => [p.id, p]))
  return Object.fromEntries(dados.sugestao.itens.map((s) => {
    const a = antes.get(s.id)
    // Segundo orçamento da mesma loja (complemento): o que já tinha preço continua.
    if (s.situacao === 'faltou' && a) return [s.id, { situacao: 'antes', linha: '', valor: br(a.valor_unitario), alternativa: a.alternativa === true, motivos: [], quantidade: a.quantidade_cotada ?? null, descricao: a.descricao_loja ?? null }]
    return [s.id, { situacao: s.situacao, linha: s.linhas.length > 1 ? 'varias' : s.linhas.length ? String(s.linhas[0]) : '', linhas: s.linhas,
      valor: br(s.valor_unitario), alternativa: s.alternativa, motivos: s.motivos, quantidade: s.quantidade_cotada, descricao: null }]
  }))
}

export default function ConferirOrcamento({ projetoId, dados, aoCancelar, aoSalvar }) {
  const { leitura, itens, sugestao } = dados
  const [v, setV] = useState(() => inicial(dados))
  const [frete, setFrete] = useState(br(leitura.frete ?? dados.frete_atual))
  const [catalogo, setCatalogo] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState(null)
  const linha = (n) => leitura.linhas.find((l) => l.n === Number(n))
  const mudar = (id, x) => setV((t) => ({ ...t, [id]: { ...t[id], ...x } }))
  const nomeDaLoja = (x) => (x.linha === '' ? x.descricao : (x.linha === 'varias' ? x.linhas : [x.linha]).map((n) => linha(n)?.descricao).filter(Boolean).join(' + '))

  function ligar(id, n) {
    if (n === '') return mudar(id, { situacao: 'faltou', linha: '', linhas: [], valor: '', alternativa: false, motivos: [], quantidade: null, descricao: null })
    if (n === 'varias') return setV((t) => ({ ...t, [id]: inicial(dados)[id] }))
    const p = sugestao.pares[id].find((x) => x.n === Number(n))
    return mudar(id, { situacao: p.alternativa ? 'diferente' : p.motivos.length ? 'conferir' : 'certo', linha: n, linhas: [Number(n)],
      valor: br(p.valor_unitario), alternativa: p.alternativa, motivos: p.motivos, quantidade: p.quantidade_cotada })
  }
  const semPreco = itens.filter((i) => !String(v[i.id].valor).trim())
  const faltam = itens.filter((i) => !String(v[i.id].valor).trim() || v[i.id].alternativa)
  const usadas = new Set(Object.values(v).flatMap((x) => (x.linha === 'varias' ? x.linhas : x.linha === '' ? [] : [Number(x.linha)])))
  const sobras = leitura.linhas.filter((l) => !usadas.has(l.n))

  async function salvar() {
    setSalvando(true); setErro(null)
    try {
      aoSalvar(await confirmarOrcamentoMaterial(projetoId, dados.cotacaoId, {
        precos: itens.map((i) => { const x = v[i.id]; return { id: i.id, valor_unitario: String(x.valor).trim(), disponivel: true, alternativa: x.alternativa,
          descricao_loja: nomeDaLoja(x) || null, quantidade_cotada: x.quantidade } }),
        frete, validade_dias: leitura.validade_dias, atualizar_catalogo: catalogo,
        orcamento: { numero: leitura.numero, emitido_em: leitura.emitido_em, total: leitura.total, desconto: leitura.desconto_compra?.valor ?? null },
      }))
    } catch (e) { setErro(e.message); setSalvando(false) }
  }

  return (
    <section className="mt-4 rounded border-2 border-slate-400 p-3" aria-label="Conferir orçamento">
      <h4 className="text-sm font-semibold text-slate-900">Confira o orçamento de {dados.fornecedor}</h4>
      <p className="text-xs text-slate-600">
        {[leitura.numero && `nº ${leitura.numero}`, leitura.emitido_em && leitura.emitido_em.split('-').reverse().join('/'), `total ${moeda(leitura.total)}`, `${leitura.linhas.length} item(ns) lido(s)`].filter(Boolean).join(' · ')}
      </p>
      {leitura.fecha && !leitura.nao_lidas && <p className="text-xs text-emerald-700">✓ A soma do que li bate com o total do papel.</p>}
      {leitura.desconto_compra && <p className="mt-1 text-xs text-slate-700">A loja deu {moeda(leitura.desconto_compra.valor)} ({qtd(leitura.desconto_compra.percentual)}%) de desconto na compra inteira. Os preços abaixo são os de cada item, sem esse desconto.</p>}
      {leitura.avisos.map((a) => <p key={a} className="mt-1 text-sm text-amber-800">⚠️ {a}</p>)}
      {faltam.length > 0 && (
        <div role="alert" className="mt-2 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">
          <p className="font-semibold">⚠️ {dados.fornecedor} não cotou {faltam.length} de {itens.length} itens do pedido:</p>
          <ul className="list-disc pl-5">{faltam.map((i) => <li key={i.id}>{i.descricao}{v[i.id].alternativa ? ' (cotou produto diferente)' : ''}</li>)}</ul>
          <p className="mt-1 text-xs">O total desta loja não vai concorrer como o mais barato.</p>
        </div>
      )}
      <ul className="mt-3 space-y-2">
        {itens.map((i) => {
          const x = v[i.id]
          return (
            <li key={i.id} className={`rounded border p-2 ${COR[x.situacao]}`}>
              <p className="text-sm font-medium">{i.descricao} <span className="text-xs font-normal text-slate-600">· {qtd(i.quantidade)} {i.unidade ?? ''}</span></p>
              <p className="text-xs">{ROTULO[x.situacao]}</p>
              <select aria-label={`Linha do orçamento para ${i.descricao}`} className="mt-1 w-full min-w-0 rounded border border-slate-300 bg-white px-1 py-1 text-sm" value={x.linha} onChange={(e) => ligar(i.id, e.target.value)}>
                <option value="">{x.situacao === 'antes' ? 'manter o preço já salvo' : 'a loja não cotou'}</option>
                {sugestao.itens.find((s) => s.id === i.id).linhas.length > 1 && <option value="varias">{sugestao.itens.find((s) => s.id === i.id).linhas.map((n) => linha(n).descricao).join(' + ')}</option>}
                {leitura.linhas.map((l) => <option key={l.n} value={String(l.n)}>{l.descricao} ({qtd(l.quantidade)} {l.unidade})</option>)}
              </select>
              {x.motivos.map((m) => <p key={m} className="mt-1 text-xs text-amber-900">• {m}</p>)}
              <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                <label>R$ <input inputMode="decimal" aria-label={`Preço de ${i.descricao}`} className="w-24 rounded border border-slate-300 bg-white px-2 py-1" value={x.valor} onChange={(e) => mudar(i.id, { valor: e.target.value })} />{i.unidade ? `/${i.unidade}` : ''}</label>
                {String(x.valor).trim() && <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={x.alternativa} onChange={(e) => mudar(i.id, { alternativa: e.target.checked })} /> é diferente do que pedi</label>}
              </div>
            </li>
          )
        })}
      </ul>
      {sobras.length > 0 && (
        <details className="mt-2 text-sm"><summary className="cursor-pointer">A loja cotou {sobras.length} item(ns) que não liguei ao pedido</summary>
          <ul className="list-disc pl-5 text-xs">{sobras.map((l) => <li key={l.n}>{l.descricao}: {qtd(l.quantidade)} {l.unidade} × {moeda(l.valor_unitario)}</li>)}</ul>
        </details>
      )}
      <label className="mt-3 block text-sm">Frete R$ <input inputMode="decimal" aria-label="Frete" className="w-24 rounded border border-slate-300 px-2 py-1" value={frete} onChange={(e) => setFrete(e.target.value)} /></label>
      <label className="mt-2 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={catalogo} onChange={(e) => setCatalogo(e.target.checked)} /> Atualizar também o preço no catálogo de Materiais (vale para FV e EV)</label>
      {erro && <p role="alert" className="mt-2 text-sm text-red-700">{erro}</p>}
      <div className="mt-3 flex flex-wrap gap-3">
        <button type="button" disabled={salvando || semPreco.length === itens.length} onClick={salvar} className="rounded bg-slate-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
          {salvando ? 'Salvando…' : faltam.length ? `Conferi, salvar com ${faltam.length} faltando` : 'Conferi, salvar'}
        </button>
        <button type="button" className="text-sm underline" onClick={aoCancelar}>descartar</button>
      </div>
    </section>
  )
}
