import { useEffect, useState } from 'react'
import { calcularFinanceiro } from '../api/agregadosFvApi'

/**
 * IndicadoresDaOpcao — o retorno financeiro DENTRO do cartão da opção (2026-12-01).
 *
 * Substitui a página Financeiro: cada opção da proposta mostra, numa linha,
 * payback · TIR · VPL · economia do 1º ano, e as premissas ficam recolhidas.
 *
 * Nada é calculado aqui: o número vem do contrato financeiro V1 do servidor
 * (`POST /:id/financeiro/calcular`) para AQUELA opção (cada opção é um projeto).
 * Ausente é "—" e a lacuna é nomeada; TIR só aparece se convergiu.
 *
 * Depois do aceite, o servidor calcula sobre o orçamento APROVADO (congelado),
 * a cotação de origem e o snapshot técnico — o cartão declara isso.
 */
const MOEDA = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
const NUM = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })

const LACUNA = {
  investimento_r: 'investimento (salve o orçamento)',
  geracao_anual_kwh: 'geração anual',
  tarifa_kwh: 'tarifa',
  inflacao_energia_aa_pct: 'inflação energética',
  reajuste_tarifa_aa_pct: 'reajuste tarifário',
  potencia_wp: 'potência',
  consumo_anual_kwh: 'consumo anual',
}

const moeda = (v) => (typeof v === 'number' && Number.isFinite(v) ? MOEDA.format(v) : '—')
const num = (v, suf = '') => (typeof v === 'number' && Number.isFinite(v) ? `${NUM.format(v)}${suf}` : '—')

/** A linha curta. Pura — exportada para teste. */
export function linhaDosIndicadores(f) {
  if (!f) return []
  return [
    ['Payback', f.payback?.anos != null ? num(f.payback.anos, ' anos')
      : (f.payback?.dentro_horizonte === false ? 'não se paga' : '—')],
    ['TIR', f.tir?.convergiu ? num(f.tir.valor_aa_pct, '% a.a.') : '—'],
    ['VPL', moeda(f.vpl?.valor_r)],
    ['Economia 1º ano', moeda(f.economia?.anual_1ano_r)],
  ]
}

export default function IndicadoresDaOpcao({ projetoId, congelado = false, className = '' }) {
  const [f, setF] = useState(null)
  const [erro, setErro] = useState(null)
  const [carregando, setCarregando] = useState(true)

  useEffect(() => {
    let vivo = true
    setCarregando(true)
    setErro(null)
    calcularFinanceiro(projetoId)
      .then((r) => { if (vivo) setF(r?.financeiro ?? null) })
      .catch((e) => { if (vivo) setErro(e.message) })
      .finally(() => { if (vivo) setCarregando(false) })
    return () => { vivo = false }
  }, [projetoId])

  if (carregando) return <p className={`text-xs text-brand-muted ${className}`}>Calculando retorno…</p>
  if (erro) return <p className={`text-xs text-red-700 ${className}`}>Retorno indisponível: {erro}</p>
  if (!f) return null

  const p = f.premissas ?? {}
  const lacunas = f.lacunas ?? []
  return (
    <div className={`text-xs ${className}`} data-testid={`indicadores-${projetoId}`}>
      <p className="flex flex-wrap gap-x-3 gap-y-0.5">
        {linhaDosIndicadores(f).map(([rot, val]) => (
          <span key={rot}>
            <span className="text-brand-muted">{rot}</span>{' '}
            <strong className={val === '—' ? 'font-normal text-brand-muted' : 'text-brand-ink'}>{val}</strong>
          </span>
        ))}
        {congelado && <span className="text-emerald-700">· do orçamento congelado</span>}
      </p>
      {lacunas.length > 0 && (
        <p className="mt-0.5 text-amber-800">
          Falta: {lacunas.map((c) => LACUNA[c] ?? c).join(', ')}. Nenhum valor foi assumido.
        </p>
      )}
      <details className="mt-0.5">
        <summary className="cursor-pointer select-none text-brand-muted hover:text-brand-ink">Premissas</summary>
        <p className="mt-1 text-brand-muted">
          TMA {num(p.taxa_desconto_aa_pct, '% a.a.')} · inflação energética {num(p.inflacao_energia_aa_pct, '% a.a.')}
          {' '}· reajuste {num(p.reajuste_tarifa_aa_pct, '% a.a.')} · degradação {num(p.degradacao_aa_pct, '% a.a.')}
          {' '}· tarifa {p.tarifa_kwh != null ? `R$ ${NUM.format(p.tarifa_kwh)}/kWh` : '—'}
          {' '}· horizonte {num(p.horizonte_anos, ' anos')}
          {f.payback_descontado?.anos != null && ` · payback descontado ${num(f.payback_descontado.anos, ' anos')}`}
          {f.economia?.horizonte_r != null && ` · economia em ${p.horizonte_anos ?? '—'} anos ${moeda(f.economia.horizonte_r)}`}
        </p>
        {f.tir?.convergiu === false && f.tir?.motivo && <p className="text-brand-muted">TIR não convergiu: {f.tir.motivo}</p>}
        <p className="text-[11px] text-brand-muted">
          Investimento {moeda(f.entradas?.investimento_r)} · geração {num(f.entradas?.geracao_anual_kwh, ' kWh/ano')}
          {' '}· contrato {f.contrato_versao ?? '—'}
        </p>
      </details>
    </div>
  )
}
