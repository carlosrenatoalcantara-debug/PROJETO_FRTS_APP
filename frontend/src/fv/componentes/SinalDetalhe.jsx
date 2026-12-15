import { useState } from 'react'

/**
 * SinalDetalhe — só o sinal (⚠/⛔) na linha; a descrição abre ao passar o mouse, clicar ou
 * tocar. O texto fica sempre no DOM e ligado ao botão, para leitor de tela.
 */
export default function SinalDetalhe({ sinal, rotulo = null, descricao, cor = 'text-amber-700', id }) {
  const [aberto, setAberto] = useState(false)
  return (
    <span className="group relative inline-block align-middle">
      <button type="button" aria-label={rotulo ?? 'Ver aviso'} aria-describedby={id} aria-expanded={aberto}
        onClick={() => setAberto((a) => !a)} onBlur={() => setAberto(false)}
        onKeyDown={(e) => { if (e.key === 'Escape') setAberto(false) }}
        className={`rounded px-1 text-sm hover:bg-slate-100 ${cor}`}>
        {sinal}{rotulo && <span className="ml-1 text-xs">{rotulo}</span>}
      </button>
      <span id={id} role="tooltip"
        className={`absolute left-0 top-full z-20 w-80 max-w-[70vw] rounded border border-slate-300 bg-white p-2 text-xs font-normal shadow-lg group-hover:block ${cor} ${aberto ? 'block' : 'hidden'}`}>
        {descricao}
      </span>
    </span>
  )
}
