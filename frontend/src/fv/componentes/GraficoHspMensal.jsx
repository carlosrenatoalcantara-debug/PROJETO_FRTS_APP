/**
 * GraficoHspMensal — HSP mês a mês (kWh/m²·dia), horizontal e, quando houver,
 * no plano inclinado na latitude. Barras simples; o número fica escrito.
 */
const MESES = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
const ROTULOS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']

export default function GraficoHspMensal({ mensal, inclinado = null }) {
  if (!mensal) return null
  const h = MESES.map((m) => Number(mensal[m]))
  if (!h.every(Number.isFinite)) return null
  const t = inclinado ? MESES.map((m) => Number(inclinado[m])) : null
  const max = Math.max(...h, ...(t ?? []).filter(Number.isFinite))
  const pct = (v) => `${Math.max(4, (v / max) * 100)}%`
  return (
    <figure className="mt-3" data-testid="grafico-hsp-mensal">
      <div className="flex h-32 items-end gap-1" role="img"
        aria-label={`HSP mensal: ${ROTULOS.map((r, i) => `${r} ${h[i]}`).join(', ')}`}>
        {h.map((v, i) => (
          <div key={MESES[i]} className="flex h-full flex-1 flex-col items-center justify-end gap-0.5">
            <div className="flex h-full w-full items-end justify-center gap-px">
              <div className="w-1/2 rounded-t bg-amber-400" style={{ height: pct(v) }} title={`${ROTULOS[i]}: ${v} kWh/m²·dia (horizontal)`} />
              {t && Number.isFinite(t[i]) && (
                <div className="w-1/2 rounded-t bg-sky-400" style={{ height: pct(t[i]) }} title={`${ROTULOS[i]}: ${t[i]} kWh/m²·dia (inclinado)`} />
              )}
            </div>
            <span className="text-[10px] text-brand-muted">{ROTULOS[i]}</span>
            <span className="text-[10px] tabular-nums text-brand-ink">{v.toFixed(2)}</span>
          </div>
        ))}
      </div>
      <figcaption className="mt-1 flex flex-wrap gap-3 text-xs text-brand-muted">
        <span><span className="mr-1 inline-block h-2 w-2 rounded-sm bg-amber-400" />Horizontal (usado no cálculo)</span>
        {t && <span><span className="mr-1 inline-block h-2 w-2 rounded-sm bg-sky-400" />Inclinado na latitude (referência)</span>}
        <span>Menor mês: {ROTULOS[h.indexOf(Math.min(...h))]} ({Math.min(...h).toFixed(2)})</span>
      </figcaption>
    </figure>
  )
}
