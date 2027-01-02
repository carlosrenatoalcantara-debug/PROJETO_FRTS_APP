import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { textoDoTelhado } from '@fortesolar/fv-shared/telhado'
import { nomeDaTopologia } from '@fortesolar/fv-shared/projeto/cotacao-kit'

/**
 * Pedido de kit para o distribuidor — P1-COT-RESP-01. Rota pública /kit/:token,
 * sem login. Mostra só o pedido técnico e recebe o orçamento (PDF, foto, XLSX).
 */
const url = (t) => `/api/publico/kit/${encodeURIComponent(t)}`
const br = (n) => n.toLocaleString('pt-BR', { maximumFractionDigits: 2 })
const ler = async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.erro || 'Não foi possível concluir. Tente de novo.'); return j }

function faixa({ kwp_min: a, kwp_max: b }) {
  if (a !== null && b !== null) return `de ${br(a)} a ${br(b)} kWp`
  if (a !== null) return `a partir de ${br(a)} kWp`
  return b !== null ? `até ${br(b)} kWp` : 'o kit mais próximo'
}

export default function KitPublico() {
  const { token } = useParams()
  const [p, setP] = useState(null)
  const [erro, setErro] = useState(null)
  const [arquivos, setArquivos] = useState([])
  const [enviando, setEnviando] = useState(false)
  const [enviados, setEnviados] = useState([])

  useEffect(() => {
    let vivo = true
    fetch(url(token), { cache: 'no-store' }).then(ler).then((j) => vivo && setP(j.pedido)).catch((e) => vivo && setErro(e.message))
    return () => { vivo = false }
  }, [token])

  async function enviar(ev) {
    ev.preventDefault()
    if (!arquivos.length || enviando) return
    const form = ev.target
    setErro(null)
    const grande = arquivos.find((a) => a.size > p.limite_mb * 1024 * 1024)
    if (grande) { setErro(`${arquivos.length > 1 ? `${grande.name}: o` : 'O'} arquivo passa de ${p.limite_mb} MB. Mande um menor.`); return }
    setEnviando(true)
    let atual = null
    try {
      for (atual of arquivos) {
        const fd = new FormData(); fd.append('arquivo', atual)
        await ler(await fetch(`${url(token)}/arquivo`, { method: 'POST', body: fd }))
        const nome = atual.name
        setEnviados((l) => (l.includes(nome) ? l : [...l, nome]))
      }
      setArquivos([]); form.reset?.()
    } catch (e) { setErro(arquivos.length > 1 ? `${atual.name}: ${e.message} Os anteriores foram recebidos.` : e.message) } finally { setEnviando(false) }
  }

  if (!p) return <main className="mx-auto max-w-xl p-6">{erro ? <p role="alert" className="text-red-700">{erro}</p> : <p className="text-slate-500">Carregando…</p>}</main>
  const linhas = [
    ['Kit', p.topologias.map(nomeDaTopologia).join(' e ')], ['Potência', `${br(p.requisitos.kwp)} kWp (aceito: ${faixa(p)})`],
    ['Rede', `${p.requisitos.fases}, ${p.requisitos.tensao_v} V`], ['Instalação', textoDoTelhado(p.requisitos.telhado)],
    ['Marca', p.marca ? `${p.marca} (${p.aceita_equivalente ? 'aceita equivalente' : 'sem equivalente'})` : 'sem preferência'], ['Entrega', `${p.cidade}/${p.uf}`],
  ]
  return (
    <main className="mx-auto max-w-xl p-4">
      <h1 className="text-lg font-semibold text-slate-900">Cotação {p.codigo}</h1>
      <p className="text-sm text-slate-600">{p.empresa} pede preço de um kit fotovoltaico. Link válido até {new Date(p.expira_em).toLocaleDateString('pt-BR')}.</p>
      <dl className="mt-3 divide-y divide-slate-200 rounded border border-slate-200 text-sm">
        {linhas.map(([k, v]) => <div key={k} className="flex gap-3 px-3 py-2"><dt className="w-24 shrink-0 text-slate-500">{k}</dt><dd className="text-slate-900">{v}</dd></div>)}
      </dl>
      <form onSubmit={enviar} className="mt-4 rounded border border-slate-300 p-3">
        <label className="block text-sm font-medium text-slate-900">Seu orçamento (PDF, foto ou planilha XLSX, até {p.limite_mb} MB)
          <input type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.xlsx" className="mt-2 block w-full text-sm" onChange={(e) => { setArquivos([...(e.target.files ?? [])]); setErro(null) }} />
        </label>
        <p className="mt-2 text-xs text-slate-500">Inclua módulos, inversor, estrutura, cabos, proteções, total, frete, prazo e validade. Tem mais de um kit (string e micro, por exemplo)? Escolha todos os arquivos.</p>
        <button type="submit" disabled={!arquivos.length || enviando} className="mt-3 w-full rounded bg-emerald-700 px-4 py-2.5 text-sm font-medium text-white disabled:bg-slate-400">{enviando ? 'Enviando…' : 'Enviar orçamento'}</button>
        {erro && <p role="alert" className="mt-2 text-sm text-red-700">{erro}</p>}
      </form>
      {enviados.length > 0 && <p role="status" className="mt-3 rounded bg-emerald-50 px-3 py-2 text-sm text-emerald-900">Recebido: {enviados.join(', ')}. Obrigado! Se precisar corrigir, envie o arquivo novo por aqui.</p>}
    </main>
  )
}
