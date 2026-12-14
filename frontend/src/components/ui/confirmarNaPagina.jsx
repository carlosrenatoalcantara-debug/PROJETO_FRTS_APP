import { createRoot } from 'react-dom/client'

/**
 * Confirmação e aviso DENTRO da página. O `confirm()`/`alert()` do navegador é
 * bloqueado em alguns ambientes (devolve "não" sem perguntar) e o botão parecia
 * não fazer nada. Uso: `if (!(await confirmarNaPagina('Excluir X?'))) return`.
 */
function Dialogo({ titulo, mensagem, botao, cancelar, perigo, responder }) {
  return (
    <div role="dialog" aria-modal="true" aria-label={titulo}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4"
      onKeyDown={(e) => { if (e.key === 'Escape' && cancelar) responder(false) }}>
      <div className="w-full max-w-lg rounded-lg bg-white p-5 shadow-xl">
        <h2 className="font-bold text-brand-ink">{titulo}</h2>
        <p className="mt-2 max-h-[60vh] overflow-y-auto whitespace-pre-line text-sm text-brand-ink">{mensagem}</p>
        <div className="mt-5 flex justify-end gap-3">
          {cancelar && (
            <button type="button" className="rounded border border-brand-line px-3 py-1.5 text-sm text-brand-ink hover:bg-brand-cream"
              onClick={() => responder(false)}>{cancelar}</button>
          )}
          <button type="button" autoFocus
            className={`rounded px-3 py-1.5 text-sm text-white ${perigo ? 'bg-red-600 hover:bg-red-700' : 'bg-emerald-700 hover:bg-emerald-800'}`}
            onClick={() => responder(true)}>{botao}</button>
        </div>
      </div>
    </div>
  )
}

function abrir(props) {
  return new Promise((resolve) => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const raiz = createRoot(host)
    const responder = (sim) => {
      raiz.unmount()
      host.remove()
      resolve(sim)
    }
    raiz.render(<Dialogo {...props} responder={responder} />)
  })
}

export function confirmarNaPagina(mensagem, { titulo = 'Confirmar', botao = 'Confirmar', cancelar = 'Cancelar', perigo = false } = {}) {
  return abrir({ titulo, mensagem, botao, cancelar, perigo })
}

export function avisarNaPagina(mensagem, { titulo = 'Aviso' } = {}) {
  return abrir({ titulo, mensagem, botao: 'OK', cancelar: null, perigo: false }).then(() => undefined)
}

export default confirmarNaPagina
