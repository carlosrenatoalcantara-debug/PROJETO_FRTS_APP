import { useCallback, useEffect, useState } from 'react'
import Button from '../ui/Button'

/**
 * Medição de acerto da Safira (2027-01-01): ela lê fichas cuja resposta certa já
 * é conhecida. O teste pequeno vem primeiro porque a leitura por IA pode custar.
 * É esta medição que permite (ou não) ligar a aprovação automática.
 */
async function chamar(url, opcoes = {}) {
  const res = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...opcoes })
  const corpo = await res.json().catch(() => null)
  if (!res.ok || !corpo?.ok) throw new Error(corpo?.erro || `Erro ${res.status}`)
  return corpo
}
const reais = (v) => (Number.isFinite(v) ? (v < 0.01 ? 'menos de R$ 0,01' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })) : null)
const br = (v) => String(v).replace('.', ',')
const data = (d) => new Date(d).toLocaleDateString('pt-BR')

function Resultado({ m }) {
  const r = m.resumo
  if (!r || !r.valores) return null
  const erros = (m.casos ?? []).flatMap((c) => (c.campos ?? []).filter((f) => f.resultado === 'erro').map((f) => ({ ...f, c })))
  const naoLidas = (m.casos ?? []).filter((c) => !c.campos)
  return (
    <div className="space-y-2" data-testid="medicao-resultado">
      <p><strong className="text-lg text-slate-900">{br(r.acerto_pct)}% de acerto</strong> em {data(m.em)}: {r.acertos} de {r.valores} valores, em {r.lidas} de {r.fichas} fichas.</p>
      <p>{r.erros_silenciosos === 0 ? 'Nenhum valor importante errado passou sem eu perceber.' : `${r.erros_silenciosos} valor(es) importante(s) errado(s) passaram sem eu perceber.`}{r.faltaram > 0 ? ` ${r.faltaram} eu não consegui ler (isso não é perigoso: eu pergunto a você).` : ''}</p>
      {(erros.length > 0 || naoLidas.length > 0) && (
        <details>
          <summary className="cursor-pointer underline">Ver o que errei ou não li</summary>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {erros.map((f) => <li key={`${f.c.modelo}-${f.key}`}><a href={f.c.url} target="_blank" rel="noreferrer" className="underline">{f.c.fabricante} {f.c.modelo}</a>: {f.label}, li {String(f.lido)}, o certo é {f.certo}.{f.c.percebido ? ' As contas da ficha acusaram o erro.' : ''}</li>)}
            {naoLidas.map((c) => <li key={c.modelo}><a href={c.url} target="_blank" rel="noreferrer" className="underline">{c.fabricante} {c.modelo}</a>: {c.estado}</li>)}
          </ul>
        </details>
      )}
    </div>
  )
}

export default function MedicaoSafira() {
  const [s, setS] = useState(null)
  const [erro, setErro] = useState(null)
  const [ocupado, setOcupado] = useState(false)

  const carregar = useCallback(async () => {
    try { setS(await chamar('/api/safira/medicao')); setErro(null) } catch (e) { setErro(e.message) }
  }, [])
  useEffect(() => { carregar() }, [carregar])
  useEffect(() => {
    if (!s?.rodando) return undefined
    const t = setInterval(carregar, 10000)
    return () => clearInterval(t)
  }, [s?.rodando, carregar])

  async function agir(url, corpo) {
    setOcupado(true); setErro(null)
    try { await chamar(url, { method: 'POST', body: JSON.stringify(corpo) }); await carregar() } catch (e) { setErro(e.message) } finally { setOcupado(false) }
  }

  if (!s) return erro ? <p className="text-sm text-slate-500">Medição de acerto indisponível: {erro}</p> : null
  const u = s.ultima
  const mostra = s.completa ?? (u?.amostra && u.status === 'concluida' ? u : null)
  const tipos = [['modulo', 'Placas'], ['inversor', 'Inversores']]
  const podeLigar = tipos.some(([t]) => s.liberado?.[t]?.liberado)
  const ligada = !!s.chave?.ligada

  return (
    <section aria-label="Acerto da Safira" className="space-y-3 rounded border border-slate-200 bg-white p-4 text-sm text-slate-700">
      <h2 className="font-semibold text-slate-800">Quanto eu acerto?</h2>
      <p>Leio {s.fichas} fichas que já têm a resposta certa conferida e comparo valor por valor. Não mexe no catálogo.</p>

      {s.rodando && <p role="status" className="text-slate-900">Medindo: {u.feitas} de {u.total} fichas. Pode sair desta tela.</p>}
      {u?.status === 'falhou' && <p className="text-red-700">A última medição parou. {u.erro}</p>}
      {mostra && <Resultado m={mostra} />}

      {!s.rodando && (
        <div className="flex flex-wrap items-center gap-2">
          {!s.testada ? (
            <>
              <Button tamanho="sm" carregando={ocupado} disabled={ocupado} onClick={() => agir('/api/safira/medicao', { amostra: true })}>Testar com {s.fichas_teste ?? 5} fichas</Button>
              <span className="text-xs text-slate-500">A leitura usa a IA paga. O teste mostra quanto custa antes de ler todas.</span>
            </>
          ) : (
            <>
              <Button tamanho="sm" carregando={ocupado} disabled={ocupado} onClick={() => agir('/api/safira/medicao', { amostra: false })}>{s.completa ? 'Medir de novo' : `Medir as ${s.fichas} fichas`}</Button>
              <span className="text-xs text-slate-500">{s.custo_previsto === null ? 'Não consegui estimar o custo: quem leu o teste não foi o Gemini.' : `Custo estimado: ${reais(s.custo_previsto)}. O valor exato é o da conta do Google.`}</span>
            </>
          )}
        </div>
      )}
      {u?.custo?.pedidos > 0 && !s.rodando && <p className="text-xs text-slate-500">A última leitura ({u.feitas} fichas) custou cerca de {reais(u.custo.reais)}.</p>}

      <div className="border-t border-slate-100 pt-3">
        <label className="flex items-start gap-2">
          <input type="checkbox" className="mt-1" checked={ligada} disabled={ocupado || (!ligada && !podeLigar)}
            onChange={(e) => agir('/api/safira/aprovacao-automatica', { ligada: e.target.checked })} />
          <span>
            <span className="font-medium text-slate-900">Aprovar sozinha o que está verde</span>
            <span className="block text-xs text-slate-600">Só completa cadastro que já existe. Amarelo, vermelho e cadastro novo continuam com você, e dá para desfazer.</span>
          </span>
        </label>
        <ul className="mt-2 space-y-1 text-xs text-slate-600">
          <li>Baterias: meço a leitura, mas a aprovação é sempre sua.</li>
          {tipos.map(([t, nome]) => <li key={t}>{nome}: {s.liberado?.[t]?.liberado ? 'liberado. ' : 'travado. '}{s.liberado?.[t]?.motivo}</li>)}
        </ul>
      </div>
      {erro && <p role="alert" className="text-red-700">{erro}</p>}
    </section>
  )
}
