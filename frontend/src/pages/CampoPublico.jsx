import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import MemorialCalculo from '../fv/componentes/MemorialCalculo'
import { Documento as MemorialDescritivo } from '../fv/componentes/MemorialDescritivoCosern'
import EquipamentosCampo from '../components/campo/EquipamentosCampo'
import ListaObraCampo from '../components/campo/ListaObraCampo'

/**
 * Pacote do instalador — 2026-12-07. Rota pública /campo/:token (sem login).
 *
 * A revisão congelada do Projeto Executivo (unifilar + memorial de
 * cálculo), o memorial descritivo, o parecer de acesso e a lista de material — que o
 * instalador ajusta durante a obra e fecha no fim (2026-12-08).
 */
const rev = (n) => `Rev ${String(n).padStart(2, '0')}`
const data = (d) => (d ? new Date(d).toLocaleDateString('pt-BR') : '—')
const rotulo = (k) => k.replace(/_/g, ' ').replace(/\b(kw|kwp|a|v)\b/gi, (x) => x.toUpperCase())

function Secao({ titulo, children, aberta = false }) {
  return (
    <details className="mt-4 rounded border border-brand-line bg-white" open={aberta}>
      <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-brand-ink">{titulo}</summary>
      <div className="border-t border-brand-line p-4">{children}</div>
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
  if (!p) return <main className="mx-auto max-w-3xl p-6 text-sm text-brand-muted">Carregando…</main>

  const itens = p.lista_material?.itens ?? []
  const parecer = p.parecer

  return (
    <main className="mx-auto max-w-5xl bg-brand-cream p-4 sm:p-6">
      <header className="rounded border border-brand-line bg-white p-4">
        <p className="text-xs uppercase tracking-wide text-brand-muted">Forte Solar · Projeto Executivo {rev(p.revisao)}</p>
        <h1 className="text-lg font-semibold text-brand-ink">{p.obra.nome}</h1>
        <p className="text-sm text-brand-ink">{[p.obra.endereco, p.obra.cidade].filter(Boolean).join(' — ')}</p>
        {p.obra.latitude && p.obra.longitude && (
          <a className="text-xs text-sky-700 underline" target="_blank" rel="noreferrer"
            href={`https://www.google.com/maps?q=${p.obra.latitude},${p.obra.longitude}`}>abrir no mapa</a>
        )}
        <p className="mt-1 text-xs text-brand-muted">Emitido em {data(p.emitido_em)} · link válido até {data(p.expira_em)}{p.instalador?.nome ? ` · ${p.instalador.nome}` : ''}</p>
      </header>

      <Secao titulo="Diagrama unifilar" aberta>
        {p.unifilar_svg
          ? <div className="overflow-auto bg-white" aria-label="Unifilar" dangerouslySetInnerHTML={{ __html: p.unifilar_svg }} />
          : <p className="text-sm text-amber-800">O unifilar não pôde ser desenhado nesta revisão.</p>}
      </Secao>

      <Secao titulo="Inversores e micros — registrar números" aberta>
        <EquipamentosCampo token={token} />
      </Secao>

      <Secao titulo="Lista de material — ajuste na obra" aberta>
        {p.lista_obra
          ? <ListaObraCampo token={token} inicial={p.lista_obra} precosRef={p.mostrar_preco ? itens.map((i) => i.preco ?? null) : []} />
          : <p className="text-sm text-brand-muted">{p.lista_material?.impedimento?.motivo ?? 'Sem itens.'}</p>}
      </Secao>

      <Secao titulo="Parecer de acesso">
        {!parecer ? <p className="text-sm text-brand-muted">Parecer ainda não registrado.</p> : (
          <div className="text-sm">
            <p><strong>Nº do parecer:</strong> {parecer.numero_parecer ?? '—'} {parecer.emitido_em ? `· emitido em ${data(parecer.emitido_em)}` : ''}</p>
            {!parecer.confirmado && <p className="text-xs text-amber-800">Dados ainda não conferidos pela engenharia.</p>}
            <dl className="mt-2 grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2">
              {Object.entries(parecer.dados).map(([k, v]) => (
                <div key={k} className="flex justify-between border-b border-brand-line py-1"><dt className="text-brand-muted">{rotulo(k)}</dt><dd className="font-medium">{String(v)}</dd></div>
              ))}
            </dl>
          </div>
        )}
      </Secao>

      <Secao titulo="Memorial descritivo">
        {p.memorial_descritivo ? <MemorialDescritivo m={p.memorial_descritivo} /> : <p className="text-sm text-brand-muted">Indisponível.</p>}
      </Secao>

      <Secao titulo="Memorial de cálculo">
        {p.memorial_calculo ? <MemorialCalculo congelado={p.memorial_calculo} /> : <p className="text-sm text-brand-muted">Indisponível.</p>}
      </Secao>

      <p className="mt-4 break-all text-center font-mono text-[10px] text-brand-muted">{rev(p.revisao)} · hash {p.hash}</p>
    </main>
  )
}
