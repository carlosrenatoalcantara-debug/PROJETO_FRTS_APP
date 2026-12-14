export default function Input({
  rotulo,
  erro,
  icone: Icone,
  className = '',
  helpText,          // consumido aqui — NÃO repassar ao <input> nativo (evita warning React)
  helptext,          // tolera variação de capitalização vinda de chamadores
  ...props
}) {
  const ajuda = helpText ?? helptext
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      {rotulo && (
        <label className="text-sm font-medium text-slate-700">
          {rotulo}
        </label>
      )}
      <div className="relative">
        {Icone && (
          <Icone size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
        )}
        <input
          className={`
            w-full px-3 py-2 text-sm rounded-lg border bg-white
            placeholder:text-slate-400 text-brand-ink
            focus:outline-none focus:ring-2 focus:ring-brand-forest focus:border-transparent
            disabled:bg-brand-cream disabled:text-brand-muted
            transition-colors
            ${erro ? 'border-red-400 focus:ring-red-400' : 'border-slate-300'}
            ${Icone ? 'pl-9' : ''}
          `}
          {...props}
        />
      </div>
      {erro && <p className="text-xs text-red-600">{erro}</p>}
      {!erro && ajuda && <p className="text-xs text-slate-400">{ajuda}</p>}
    </div>
  )
}
