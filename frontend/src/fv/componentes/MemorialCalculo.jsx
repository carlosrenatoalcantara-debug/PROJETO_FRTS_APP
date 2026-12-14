import { useCallback, useEffect, useState } from 'react'
import { obterMemorialCalculo } from '../api/agregadosFvApi'

/**
 * Memorial de cálculo — 2026-12-07.
 *
 * Mostra o que o servidor montou a partir do MESMO modelo elétrico do
 * unifilar. Nada é calculado aqui: cada linha traz fórmula, valores
 * substituídos, resultado e critério prontos.
 */

const fmt = (n, casas = 2) => (n === null || n === undefined || !Number.isFinite(Number(n))
  ? '—' : Number(n).toLocaleString('pt-BR', { maximumFractionDigits: casas }))

const SITUACAO = {
  completo: { rotulo: 'Completo', cor: 'border-emerald-300 bg-emerald-50 text-emerald-800' },
  com_lacunas: { rotulo: 'Completo, com lacunas de cadastro', cor: 'border-amber-300 bg-amber-50 text-amber-800' },
  nao_conforme: { rotulo: 'Há item não conforme', cor: 'border-red-300 bg-red-50 text-red-800' },
  impedido: { rotulo: 'Não pode ser montado', cor: 'border-red-300 bg-red-50 text-red-800' },
}

function Selo({ conforme }) {
  if (conforme === true) return <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">OK</span>
  if (conforme === false) return <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-red-800">NÃO CONFORME</span>
  return null
}

function Linha({ l }) {
  return (
    <tr className="border-t border-brand-line align-top">
      <td className="py-1.5 pr-3 font-medium text-brand-ink">{l.rotulo}</td>
      <td className="py-1.5 pr-3 text-xs text-brand-muted">
        {l.formula && <div className="font-mono">{l.formula}</div>}
        {l.calculo && <div className="font-mono text-brand-muted">{l.calculo}</div>}
        {l.nota && <div className="italic text-brand-muted">{l.nota}</div>}
      </td>
      <td className="whitespace-nowrap py-1.5 pr-3 text-right font-semibold text-brand-ink">
        {l.valor ?? '—'}{l.unidade ? ` ${l.unidade}` : ''}
      </td>
      <td className="py-1.5 text-xs text-brand-muted">
        <div className="flex flex-wrap items-center gap-1">{l.criterio && <span>{l.criterio}</span>}<Selo conforme={l.conforme} /></div>
      </td>
    </tr>
  )
}

function Tabela({ linhas }) {
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-left text-[11px] uppercase tracking-wide text-brand-muted">
          <th className="pb-1 pr-3">Grandeza</th><th className="pb-1 pr-3">Cálculo</th>
          <th className="pb-1 pr-3 text-right">Resultado</th><th className="pb-1">Critério</th>
        </tr>
      </thead>
      <tbody>{linhas.map((l, i) => <Linha key={`${l.rotulo}-${i}`} l={l} />)}</tbody>
    </table>
  )
}

export default function MemorialCalculo({ projetoId, congelado = null }) {
  const [estado, setEstado] = useState({ carregando: !congelado, erro: null, memorial: congelado })

  const carregar = useCallback(async () => {
    if (!projetoId || congelado) return
    setEstado((e) => ({ ...e, carregando: true, erro: null }))
    try {
      const r = await obterMemorialCalculo(projetoId)
      setEstado({ carregando: false, erro: null, memorial: r?.memorial ?? null })
    } catch (e) {
      setEstado({ carregando: false, erro: e.message, memorial: null })
    }
  }, [projetoId, congelado])
  useEffect(() => { carregar() }, [carregar])

  const { carregando, erro, memorial: m } = estado
  const sit = SITUACAO[m?.situacao] ?? null
  const id = m?.identificacao ?? {}

  return (
    <section aria-label="Memorial de cálculo" className="mt-6 rounded border border-brand-line bg-white p-4 print:border-0 print:p-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold text-brand-ink">Memorial de cálculo</h3>
        <div className="flex gap-2 print:hidden">
          {!congelado && (
            <button type="button" className="rounded border border-slate-400 px-3 py-1 text-xs font-medium" onClick={carregar} disabled={carregando}>
              {carregando ? 'Calculando…' : 'Atualizar'}
            </button>
          )}
          <button type="button" className="rounded bg-brand-deep px-3 py-1 text-xs font-medium text-white disabled:opacity-50"
            onClick={() => window.print()} disabled={!m || m.situacao === 'impedido'}>Imprimir</button>
        </div>
      </div>
      <p className="mt-1 text-xs text-brand-muted">
        {congelado
          ? 'Versão congelada: é exatamente o que foi entregue naquele marco, mesmo que o projeto tenha mudado depois.'
          : 'Montado dos dados atuais com o mesmo modelo elétrico do diagrama unifilar — muda quando o projeto muda.'}
      </p>

      {erro && <p className="mt-3 text-sm text-red-700" role="alert">{erro}</p>}
      {carregando && !m && <p className="mt-3 text-sm text-brand-muted">Carregando…</p>}

      {m && (
        <>
          {sit && <p className={`mt-3 rounded border px-3 py-2 text-sm font-medium ${sit.cor}`}>{sit.rotulo}</p>}
          {m.impedimento && <p className="mt-2 text-sm text-red-800">{m.impedimento.motivo}</p>}

          <div className="mt-4 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2 lg:grid-cols-3">
            <p><span className="text-brand-muted">Cliente:</span> {id.cliente ?? '—'}</p>
            <p><span className="text-brand-muted">UC:</span> {id.unidade_consumidora ?? '—'}</p>
            <p><span className="text-brand-muted">Local:</span> {id.local ?? '—'}</p>
            <p><span className="text-brand-muted">Tipo:</span> {id.tipo ?? '—'}{id.topologia ? ` · ${id.topologia}` : ''}</p>
            <p><span className="text-brand-muted">Potência:</span> {fmt(id.potencia_cc_kwp)} kWp · {fmt(id.potencia_ca_kw)} kW</p>
            <p><span className="text-brand-muted">Responsável técnico:</span>{' '}
              {id.responsavel_tecnico ? `${id.responsavel_tecnico.nome}${id.responsavel_tecnico.registro ? ` — ${id.responsavel_tecnico.registro}` : ''} (${id.responsavel_tecnico.documento})` : 'não cadastrado'}
            </p>
          </div>

          <h4 className="mt-5 text-sm font-semibold text-brand-ink">Premissas</h4>
          <Tabela linhas={m.premissas ?? []} />

          {(m.secoes ?? []).map((s) => (
            <div key={s.id} className="mt-5 break-inside-avoid">
              <h4 className="text-sm font-semibold text-brand-ink">{s.titulo}</h4>
              {s.subtitulo && <p className="text-xs text-brand-muted">{s.subtitulo}</p>}
              <Tabela linhas={s.linhas} />
            </div>
          ))}

          {m.ampliacao?.por_fase?.length > 0 && (
            <div className="mt-5 break-inside-avoid" aria-label="Carga por fase">
              <h4 className="text-sm font-semibold text-brand-ink">Ampliação — corrente por fase</h4>
              <table className="mt-1 text-sm">
                <thead><tr className="text-left text-[11px] uppercase tracking-wide text-brand-muted">
                  <th className="pr-6">Fase</th><th className="pr-6 text-right">Existente</th><th className="pr-6 text-right">Novo</th><th className="text-right">Total</th>
                </tr></thead>
                <tbody>
                  {m.ampliacao.por_fase.map((f) => (
                    <tr key={f.fase} className="border-t border-brand-line">
                      <td className="pr-6 font-medium">{f.fase}</td>
                      <td className="pr-6 text-right">{fmt(f.existente_a)} A</td>
                      <td className="pr-6 text-right">{fmt(f.novo_a)} A</td>
                      <td className="text-right font-semibold">{fmt(f.total_a)} A</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {m.conclusao && (
            <div className="mt-5 rounded border border-brand-line bg-brand-cream p-3 text-sm">
              <h4 className="font-semibold text-brand-ink">Conclusão</h4>
              <p className="mt-1">
                {m.conclusao.conformes} de {m.conclusao.conferidos} critério(s) conferido(s) atendem.
                {' '}Disjuntor de conexão {m.conclusao.resumo?.disjuntor_ac_a ?? '—'} A, cabo {m.conclusao.resumo?.cabo_ac_mm2 ?? '—'} mm²,
                {' '}corrente {fmt(m.conclusao.resumo?.corrente_ac_a)} A.
              </p>
              {m.conclusao.nao_conformes?.length > 0 && (
                <ul className="mt-1 list-disc pl-5 text-red-800">{m.conclusao.nao_conformes.map((r) => <li key={r}>{r}</li>)}</ul>
              )}
            </div>
          )}

          {m.lacunas?.length > 0 && (
            <p className="mt-3 text-xs text-amber-800">Lacunas de cadastro: {m.lacunas.join(' · ')}</p>
          )}
        </>
      )}
    </section>
  )
}
