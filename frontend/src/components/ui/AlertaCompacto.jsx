import { useId, useState } from 'react'
import { AlertTriangle, AlertCircle, Info, ChevronDown } from 'lucide-react'

/**
 * AlertaCompacto — rediagramação 2026-12-16.
 *
 * Aviso em UMA linha: ícone + resumo curto. Clicar abre os detalhes logo
 * abaixo. Os detalhes ficam no DOM (só ocultos), então leitores de tela e
 * buscas na página continuam achando o texto.
 *
 * Regra de segurança: só para AVISO/INFORMAÇÃO. Erro que bloqueia (limite
 * elétrico excedido, impedimento do motor) continua em faixa aberta.
 */
const ESTILO = {
  aviso: { Icone: AlertTriangle, cor: 'border-amber-300 bg-amber-50 text-amber-900', icone: 'text-amber-600' },
  erro:  { Icone: AlertCircle,   cor: 'border-red-300 bg-red-50 text-red-900',       icone: 'text-red-600' },
  info:  { Icone: Info,          cor: 'border-sky-200 bg-sky-50 text-sky-900',       icone: 'text-sky-600' },
}

export default function AlertaCompacto({ nivel = 'aviso', resumo, children, className = '', abertoInicial = false, testid }) {
  const [aberto, setAberto] = useState(abertoInicial)
  const id = useId()
  const { Icone, cor, icone } = ESTILO[nivel] ?? ESTILO.aviso
  const temDetalhe = children != null && children !== false
  return (
    <div className={`rounded border text-xs ${cor} ${className}`} data-testid={testid} data-nivel={nivel}>
      <button type="button" disabled={!temDetalhe} onClick={() => setAberto((v) => !v)}
        aria-expanded={temDetalhe ? aberto : undefined} aria-controls={temDetalhe ? id : undefined}
        title={temDetalhe ? (aberto ? 'Ocultar detalhes' : 'Ver detalhes') : undefined}
        className="flex w-full items-center gap-1.5 px-2 py-1 text-left disabled:cursor-default">
        <Icone size={14} aria-hidden className={`shrink-0 ${icone}`} />
        {/* Com detalhe, o resumo cabe numa linha; sem detalhe, ele É a mensagem e não pode ser cortado. */}
        <span className={`min-w-0 flex-1 font-medium ${temDetalhe ? 'truncate' : ''}`} title={typeof resumo === 'string' ? resumo : undefined}>{resumo}</span>
        {temDetalhe && <ChevronDown size={14} aria-hidden className={`shrink-0 transition-transform ${aberto ? 'rotate-180' : ''}`} />}
      </button>
      {temDetalhe && (
        <div id={id} hidden={!aberto} className="border-t border-black/5 px-2 py-1.5">
          {children}
        </div>
      )}
    </div>
  )
}
