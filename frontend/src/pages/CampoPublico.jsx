import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import MemorialCalculo from '../fv/componentes/MemorialCalculo'
import { Documento as MemorialDescritivo } from '../fv/componentes/MemorialDescritivoCosern'
import EquipamentosCampo from '../components/campo/EquipamentosCampo'

/**
 * Pacote do instalador — 2026-12-07. Rota pública /campo/:token (sem login).
 *
 * Só leitura: a revisão congelada do Projeto Executivo (unifilar + memorial de
 * cálculo), o memorial descritivo, o parecer de acesso e a lista de material.
 */
const rev = (n) => `Rev ${String(n).padStart(2, '0')}`
const data = (d) => (d ? new Date(d).toLocaleDateString('pt-BR') : '—')
const moeda = (v) => (v === null || v === undefined ? '' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }))
const rotulo = (k) => k.replace(/_/g, ' ').replace(/\b(kw|kwp|a|v)\b/gi, (x) => x.toUpperCase())

function Secao({ titulo, children, aberta = false }) {
  return (
    <details className="mt-4 rounded border border-slate-200 bg-white" open={aberta}>
      <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-slate-900">{titulo}</summary>
      <div className="border-t border-slate-200 p-4">{children}</div>
    </details>
  )
}

export default function CampoPublico() {
  const { token } = useParams()
  const [p, setP] = useState(null)
  const [erro, setErro] = useState(null)

  useEffect(() => {
    let vivo = true
    fetch(`/api/publico/campo/${encodeURIComponent(token)}`, { cache: 'no-store' })
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.erro || `Erro ${r.status}`); return j })
      .then((j) => vivo && setP(j.pacote))
      .catch((e) => vivo && setErro(e.message))
    return () => { vivo = false }
  }, [token])

  if (erro) return <main className="mx-auto max-w-3xl p-6"><p className="rounded border border-red-200 bg-red-50 p-4 text-sm text-red-800" role="alert">{erro}</p></main>
  if (!p) return <main className="mx-auto max-w-3xl p-6 text-sm text-slate-500">Carregando…</main>

  const itens = p.lista_material?.itens ?? []
  const grupos = [...new Set(itens.map((i) => i.grupo))]
  const parecer = p.parecer

  return (
    <main className="mx-auto max-w-5xl bg-slate-50 p-4 sm:p-6">
      <header className="rounded border border-slate-200 bg-white p-4">
        <p className="text-xs uppercase tracking-wide text-slate-500">Forte Solar · Projeto Executivo {rev(p.revisao)}</p>
        <h1 className="text-lg font-semibold text-slate-900">{p.obra.nome}</h1>
        <p className="text-sm text-slate-700">{[p.obra.endereco, p.obra.cidade].filter(Boolean).join(' — ')}</p>
        {p.obra.latitude && p.obra.longitude && (
          <a className="text-xs text-sky-700 underline" target="_blank" rel="noreferrer"
            href={`https://www.google.com/maps?q=${p.obra.latitude},${p.obra.longitude}`}>abrir no mapa</a>
        )}
        <p className="mt-1 text-xs text-slate-500">Emitido em {data(p.emitido_em)} · link válido até {data(p.expira_em)}{p.instalador?.nome ? ` · ${p.instalador.nome}` : ''}</p>
      </header>

      <Secao titulo="Diagrama unifilar" aberta>
        {p.unifilar_svg
          ? <div className="overflow-auto bg-white" aria-label="Unifilar" dangerouslySetInnerHTML={{ __html: p.unifilar_svg }} />
          : <p className="text-sm text-amber-800">O unifilar não pôde ser desenhado nesta revisão.</p>}
      </Secao>

      <Secao titulo="Inversores e micros — registrar números" aberta>
        <EquipamentosCampo token={token} />
      </Secao>

      <Secao titulo="Lista de material">
        {itens.length === 0 ? <p className="text-sm text-slate-500">{p.lista_material?.impedimento?.motivo ?? 'Sem itens.'}</p> : (
          <table className="w-full text-sm">
            <thead><tr className="text-left text-[11px] uppercase tracking-wide text-slate-500">
              <th className="pr-3">Item</th><th className="pr-3">Onde</th><th className="pr-3 text-right">Qtd.</th>{p.mostrar_preco && <th className="text-right">Preço ref.</th>}
            </tr></thead>
            {grupos.map((g) => (
              <tbody key={g}>
                <tr><td colSpan={4} className="pt-3 text-xs font-semibold text-slate-700">{g}</td></tr>
                {itens.filter((i) => i.grupo === g).map((i, k) => (
                  <tr key={k} className="border-t border-slate-200 align-top">
                    <td className="py-1.5 pr-3"><div className="font-medium">{i.descricao}</div>{i.nota && <div className="text-xs italic text-slate-500">{i.nota}</div>}</td>
                    <td className="py-1.5 pr-3 text-xs text-slate-600">{i.origens.join('; ')}</td>
                    <td className="whitespace-nowrap py-1.5 pr-3 text-right">{i.quantidade !== null ? `${i.quantidade} ${i.unidade}` : 'conforme obra'}</td>
                    {p.mostrar_preco && <td className="whitespace-nowrap py-1.5 text-right">{moeda(i.preco)}</td>}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        )}
      </Secao>

      <Secao titulo="Parecer de acesso">
        {!parecer ? <p className="text-sm text-slate-500">Parecer ainda não registrado.</p> : (
          <div className="text-sm">
            <p><strong>Nº do parecer:</strong> {parecer.numero_parecer ?? '—'} {parecer.emitido_em ? `· emitido em ${data(parecer.emitido_em)}` : ''}</p>
            {!parecer.confirmado && <p className="text-xs text-amber-800">Dados ainda não conferidos pela engenharia.</p>}
            <dl className="mt-2 grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2">
              {Object.entries(parecer.dados).map(([k, v]) => (
                <div key={k} className="flex justify-between border-b border-slate-100 py-1"><dt className="text-slate-500">{rotulo(k)}</dt><dd className="font-medium">{String(v)}</dd></div>
              ))}
            </dl>
          </div>
        )}
      </Secao>

      <Secao titulo="Memorial descritivo">
        {p.memorial_descritivo ? <MemorialDescritivo m={p.memorial_descritivo} /> : <p className="text-sm text-slate-500">Indisponível.</p>}
      </Secao>

      <Secao titulo="Memorial de cálculo">
        {p.memorial_calculo ? <MemorialCalculo congelado={p.memorial_calculo} /> : <p className="text-sm text-slate-500">Indisponível.</p>}
      </Secao>

      <p className="mt-4 break-all text-center font-mono text-[10px] text-slate-400">{rev(p.revisao)} · hash {p.hash}</p>
    </main>
  )
}
