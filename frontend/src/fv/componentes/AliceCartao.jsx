import { useEffect, useState } from 'react'
import { ALICE_SRC } from './aliceAvatar'

/**
 * Cartão "Alice IA" na Homologação (22/12/2026).
 *
 * A Alice é uma EXTENSÃO do Chrome/Edge: preenche o portal da Cosern com a folha abaixo. O cartão só
 * conversa com ela por eventos no `window` (ver extensao-alice/src/content-forte.js):
 *   • instalada: `<html data-alice-extensao>` ou o evento `alice:pronta`;
 *   • "Enviar ao portal" dispara `alice:enviar`; a extensão responde com `alice:estado` (texto).
 * Sem a extensão, mostra como instalar. Nada aqui grava no servidor.
 */
/** Link da Alice na loja do Edge (extensao-alice/LOJA_EDGE.md). Vazio = ainda não publicada. */
export const LOJA_ALICE_URL = ''

export default function AliceCartao({ lojaUrl = LOJA_ALICE_URL }) {
  const [instalada, setInstalada] = useState(() => typeof document !== 'undefined' && !!document.documentElement.dataset.aliceExtensao)
  const [estado, setEstado] = useState(null)
  const [comoInstalar, setComoInstalar] = useState(false)

  useEffect(() => {
    const pronta = () => setInstalada(true)
    const aviso = (e) => setEstado(typeof e.detail === 'string' ? e.detail : null)
    window.addEventListener('alice:pronta', pronta)
    window.addEventListener('alice:estado', aviso)
    return () => { window.removeEventListener('alice:pronta', pronta); window.removeEventListener('alice:estado', aviso) }
  }, [])

  return (
    <div data-alice-cartao className="mt-4 flex gap-4 rounded-lg border border-amber-200 bg-gradient-to-r from-amber-50 to-white p-4">
      <img src={ALICE_SRC} alt="Alice IA" width={64} height={64} className="h-16 w-16 shrink-0 rounded-full shadow" />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold text-slate-900">Alice IA</p>
        <p className="mt-0.5 text-xs text-slate-600">
          Preenche o formulário do portal da Cosern com a folha abaixo. Quem valida, avança e anexa é você.
        </p>
        {instalada ? (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('alice:enviar'))}
              className="rounded-full bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-700"
            >
              Enviar ao portal Cosern
            </button>
            <span role="status" className="text-xs text-slate-600">{estado ?? 'Pronta neste navegador.'}</span>
          </div>
        ) : (
          <div className="mt-3">
            <p className="text-xs font-medium text-amber-800">A Alice não está instalada neste navegador.</p>
            {lojaUrl && (
              <a href={lojaUrl} target="_blank" rel="noopener noreferrer"
                className="mt-2 inline-block rounded-full bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-700">
                Instalar no Edge
              </a>
            )}
            {!lojaUrl && <button type="button" onClick={() => setComoInstalar((v) => !v)} className="mt-1 block text-xs font-medium text-amber-900 underline">
              {comoInstalar ? 'Esconder' : 'Como instalar'}
            </button>}
            {!lojaUrl && comoInstalar && (
              <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs text-slate-700">
                <li>Use o <b>Edge</b> ou o <b>Chrome</b> (o navegador embutido do app Claude não carrega extensões).</li>
                <li>Abra <code className="font-mono">edge://extensions</code> (ou <code className="font-mono">chrome://extensions</code>) e ligue o <b>Modo do desenvolvedor</b>.</li>
                <li>Clique em <b>Carregar sem compactação</b> e escolha a pasta <b>OneDrive › Forte Solar › Alice IA - extensao</b>.</li>
                <li>Recarregue esta página: o botão <b>Enviar ao portal Cosern</b> aparece aqui.</li>
              </ol>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
