import { useContrato } from '../../providers/ContratoProvider'

/**
 * FaixaLiberacao — o que o Gate decidiu, numa linha, no fim do Acordo aprovado.
 * (Antes era a aba "Liberação", sem ação nenhuma.) A decisão é a MESMA que o
 * servidor usa para bloquear (`GET /:id/gate`); a tela só mostra.
 */
const NOME = { engenharia: 'Engenharia', homologacao: 'Homologação', obra: 'Compra e obra' }

export default function FaixaLiberacao() {
  const { fases, gateAutoritativo, carregando } = useContrato()
  const entradas = Object.entries(fases ?? {})
  if (carregando || entradas.length === 0) return null
  const bloqueadas = entradas.filter(([, f]) => !f.liberado)

  return (
    <div aria-label="Liberação" className={`mt-6 rounded border px-3 py-2 text-sm ${
      bloqueadas.length ? 'border-brand-line bg-white' : 'border-emerald-200 bg-emerald-50'}`}>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-brand-muted">Liberado</span>
        {entradas.map(([chave, f]) => (
          <span key={chave} className={f.liberado ? 'font-medium text-emerald-800' : 'text-brand-muted'}>
            {f.liberado ? '✓' : '✕'} {NOME[chave] ?? chave}
          </span>
        ))}
        {!gateAutoritativo && <span className="text-xs text-amber-700">(não confirmado pelo servidor)</span>}
      </p>
      {bloqueadas.map(([chave, f]) => (
        <p key={chave} className="mt-0.5 text-xs text-brand-muted">
          {NOME[chave] ?? chave}: {f.mensagem ?? f.motivo ?? 'bloqueada'}
        </p>
      ))}
      {bloqueadas.some(([chave]) => chave !== 'obra') && (
        <p className="mt-0.5 text-xs text-brand-muted">Abre com o acordo aprovado (orçamento aceito e congelado).</p>
      )}
    </div>
  )
}
