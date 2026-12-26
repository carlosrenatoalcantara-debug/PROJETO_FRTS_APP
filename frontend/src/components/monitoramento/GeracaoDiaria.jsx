/**
 * GeracaoDiaria.jsx — energia de cada dia do mês, em barras, com os mesmos números em tabela.
 * Dia em que nem todos os inversores enviaram dado sai mais claro e diz quantos enviaram.
 */
import { useState } from 'react'
import { diaBr, kwh } from './formato'

/** Topo do eixo em número redondo (1, 2 ou 5 × potência de dez). */
export function topoDoEixo(maior) {
  if (!(maior > 0)) return 1
  const base = 10 ** Math.floor(Math.log10(maior))
  return [1, 2, 5, 10].map((m) => m * base).find((v) => v >= maior)
}

export default function GeracaoDiaria({ mes, ultimoDia, dias, nome }) {
  const [ativo, setAtivo] = useState(null)
  const doMes = ultimoDia.startsWith(mes) ? Number(ultimoDia.slice(8)) : 0
  const lista = Array.from({ length: doMes }, (_, i) => {
    const d = `${mes}-${String(i + 1).padStart(2, '0')}`
    return { d, ...(dias[d] ?? { kwh: null, lidos: 0 }) }
  })
  if (!lista.some((x) => x.kwh != null)) return <p className="text-sm text-slate-500">Nenhuma leitura neste mês.</p>

  const cheio = Math.max(...lista.map((x) => x.lidos))
  const topo = topoDoEixo(Math.max(...lista.map((x) => x.kwh ?? 0)))
  const parcial = (x) => x.kwh != null && x.lidos < cheio
  const texto = (x) => (x.kwh == null ? 'sem leitura' : `${kwh(x.kwh)}${parcial(x) ? ` (${x.lidos} de ${cheio} inversores)` : ''}`)
  const foco = lista.find((x) => x.d === ativo)

  return (
    <div className="space-y-2">
      <p className="text-sm text-slate-700">
        {foco ? <><strong className="text-slate-900">{texto(foco)}</strong> em {diaBr(foco.d)}</> : 'Energia por dia (kWh)'}
      </p>
      <div className="flex gap-2">
        <div className="flex h-36 flex-col justify-between text-right text-xs tabular-nums text-slate-500" aria-hidden="true">
          <span>{topo.toLocaleString('pt-BR')}</span><span>{(topo / 2).toLocaleString('pt-BR')}</span><span>0</span>
        </div>
        <div className="min-w-0 flex-1">
          <div role="group" aria-label={`Energia por dia de ${nome}`} className="relative flex h-36 border-b border-slate-300" onMouseLeave={() => setAtivo(null)}>
            <span className="pointer-events-none absolute inset-x-0 top-0 border-t border-slate-200" />
            <span className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-slate-200" />
            {lista.map((x) => (
              <button key={x.d} type="button" aria-label={`${diaBr(x.d)}: ${texto(x)}`}
                onMouseEnter={() => setAtivo(x.d)} onFocus={() => setAtivo(x.d)} onBlur={() => setAtivo(null)} onClick={() => setAtivo(x.d)}
                className="relative flex h-full min-w-0 flex-1 cursor-default items-end justify-center px-px focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-400">
                <span style={{ height: `${((x.kwh ?? 0) / topo) * 100}%` }}
                  className={`block w-full max-w-[24px] rounded-t ${parcial(x) ? 'bg-primary-300' : 'bg-primary-600'} ${ativo && ativo !== x.d ? 'opacity-60' : ''}`} />
              </button>
            ))}
          </div>
          <div className="flex text-xs tabular-nums text-slate-500" aria-hidden="true">
            {lista.map((x, i) => <span key={x.d} className="min-w-0 flex-1 text-center">{i === 0 || (i + 1) % 5 === 0 ? i + 1 : ''}</span>)}
          </div>
        </div>
      </div>
      {lista.some(parcial) && <p className="text-xs text-slate-500">Barra clara: nem todos os inversores enviaram dado nesse dia.</p>}
      <details className="text-sm text-slate-700">
        <summary className="cursor-pointer">Ver os dias em tabela</summary>
        <table className="mt-2 text-sm">
          <thead><tr className="text-left text-xs text-slate-500"><th className="pr-6 font-medium">Dia</th><th className="font-medium">Energia</th></tr></thead>
          <tbody>{lista.map((x) => <tr key={x.d}><td className="pr-6 tabular-nums">{diaBr(x.d)}</td><td className="tabular-nums">{texto(x)}</td></tr>)}</tbody>
        </table>
      </details>
    </div>
  )
}
