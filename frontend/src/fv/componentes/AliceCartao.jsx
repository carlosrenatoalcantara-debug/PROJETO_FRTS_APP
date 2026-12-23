import { useEffect, useRef, useState } from 'react'
import { ALICE_SRC } from './aliceAvatar'
import { obterFolhaHomologacao, obterStatusHomologacao, registrarProtocoloHomologacao } from '../api/agregadosFvApi'

/**
 * Cartão "Alice IA" na Homologação (22/12/2026).
 *
 * Dois jeitos de usar a Alice no portal da Cosern:
 *  • FAVORITO (padrão, sem instalar nada): o operador arrasta "Alice IA" para a barra de favoritos uma vez.
 *    "Enviar ao portal Cosern" abre o portal numa aba ligada a esta; no portal, o favorito carrega o painel
 *    (public/alice/alice.js, gerado de extensao-alice/src) e pede a folha a esta aba por mensagem — só a
 *    origem do portal recebe, e a folha é lida na hora, com a sessão do operador;
 *  • EXTENSÃO (opcional): `<html data-alice-extensao>`; o botão dispara `alice:enviar` e a extensão
 *    responde com `alice:estado` (extensao-alice/src/content-forte.js).
 * Única gravação: o protocolo, quando o operador clica "Gravar protocolo" no painel (Passo 3, cliente
 * conferido). Protocolo diferente já gravado nunca é trocado daqui.
 */
export const LOJA_ALICE_URL = ''
export const PORTAL_COSERN = 'https://gdneoenergiacosern.neoenergia.com/pages/NformularioBasico.jsf'
const ORIGEM_PORTAL = 'https://gdneoenergiacosern.neoenergia.com'
const VALIDADE_MS = 2 * 60 * 60 * 1000

/** Código do favorito: carrega o painel do site do Forte Solar (sempre a versão atual). */
export const codigoFavorito = (origem) =>
  `javascript:(function(){var s=document.createElement('script');s.src='${origem}/alice/alice.js?v='+Date.now();document.body.appendChild(s)})()`

// Atende o portal enquanto esta aba (SPA) estiver aberta, mesmo depois de sair da Homologação.
let envio = null
let ouvindo = false
async function gravarProtocolo(projetoId, protocolo) {
  if (!envio || projetoId !== envio.projetoId) return { situacao: 'erro', erro: 'O projeto aberto no Forte Solar mudou. Envie de novo ao portal.' }
  if (!/^\d{6,}$/.test(String(protocolo ?? ''))) return { situacao: 'erro', erro: 'Número de protocolo inválido.' }
  try {
    const st = await obterStatusHomologacao(projetoId)
    const atual = String(st?.homologacao?.numero_protocolo ?? '').trim()
    if (atual) return { situacao: atual === protocolo ? 'ja_estava' : 'diferente', atual }
    await registrarProtocoloHomologacao(projetoId, protocolo)
    window.dispatchEvent(new CustomEvent('alice:protocolo-gravado', { detail: projetoId }))
    return { situacao: 'gravado' }
  } catch (e) { return { situacao: 'erro', erro: e?.message ?? 'falha ao gravar' } }
}
function ouvirPortal() {
  if (ouvindo) return
  ouvindo = true
  window.addEventListener('message', async (e) => {
    if (e.origin !== ORIGEM_PORTAL || !e.source) return
    if (e.data?.tipo === 'alice:gravar-protocolo') {
      const r = await gravarProtocolo(e.data.projetoId, e.data.protocolo)
      e.source.postMessage({ tipo: 'alice:protocolo', ...r }, ORIGEM_PORTAL)
      return
    }
    if (e.data?.tipo !== 'alice:pedir-folha') return
    const resposta = (folha) => e.source.postMessage({ tipo: 'alice:folha', projetoId: envio?.projetoId ?? null, folha }, ORIGEM_PORTAL)
    if (!envio || Date.now() - envio.em > VALIDADE_MS) { envio = null; resposta(null); return }
    try { resposta(await obterFolhaHomologacao(envio.projetoId)) } catch { resposta(null) }
  })
}

export default function AliceCartao({ projetoId = null, lojaUrl = LOJA_ALICE_URL }) {
  const [instalada, setInstalada] = useState(() => typeof document !== 'undefined' && !!document.documentElement.dataset.aliceExtensao)
  const [estado, setEstado] = useState(null)
  const [extensaoAberta, setExtensaoAberta] = useState(false)
  const [copia, setCopia] = useState(null)
  const favorito = useRef(null)

  useEffect(() => {
    const pronta = () => setInstalada(true)
    const aviso = (e) => setEstado(typeof e.detail === 'string' ? e.detail : null)
    window.addEventListener('alice:pronta', pronta)
    window.addEventListener('alice:estado', aviso)
    return () => { window.removeEventListener('alice:pronta', pronta); window.removeEventListener('alice:estado', aviso) }
  }, [])

  // href "javascript:" pelo DOM: o React avisa (e as versões novas bloqueiam) quando vai no JSX.
  useEffect(() => { favorito.current?.setAttribute('href', codigoFavorito(window.location.origin)) }, [instalada])

  async function copiarFavorito() {
    try { await navigator.clipboard.writeText(codigoFavorito(window.location.origin)); setCopia('Copiado.') }
    catch { setCopia('O navegador não deixou copiar.') }
  }

  function enviarPeloFavorito() {
    if (!projetoId) return
    ouvirPortal()
    envio = { projetoId, em: Date.now() }
    // Com nome e SEM noopener: o portal precisa do window.opener para pedir a folha a esta aba.
    window.open(PORTAL_COSERN, 'alice-portal')
    setEstado('Portal aberto. Faça o login, abra o formulário e clique no favorito "Alice IA".')
  }

  const botao = 'rounded-full bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-50'
  const blocoFavorito = (
    <div className="space-y-1 text-xs text-slate-700">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">1ª vez:</span>
        <a ref={favorito} href="#alice" onClick={(e) => e.preventDefault()} draggable
          title="Arraste para a barra de favoritos"
          className="inline-flex cursor-grab items-center gap-1.5 rounded-full border border-amber-300 bg-white py-0.5 pl-0.5 pr-3 font-semibold text-slate-900 shadow-sm">
          <img src={ALICE_SRC} alt="" width={20} height={20} draggable={false} className="pointer-events-none h-5 w-5 rounded-full" />Alice IA
        </a>
        <span>arraste este botão para a barra de favoritos (Ctrl+Shift+B mostra a barra).</span>
      </div>
      <div>
        Não conseguiu arrastar?{' '}
        <button type="button" onClick={copiarFavorito} className="font-medium text-slate-900 underline">Copiar o código</button>
        {' '}e, na barra de favoritos, clique com o botão direito › Adicionar página: nome <b>Alice IA</b>, URL = o código copiado.
        {copia && <span className="ml-1 font-medium" data-alice-copia>{copia}</span>}
      </div>
    </div>
  )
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
            <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('alice:enviar'))} className={botao}>
              Enviar ao portal Cosern
            </button>
            <span role="status" className="text-xs text-slate-600">{estado ?? 'Extensão pronta neste navegador.'}</span>
            <div className="w-full space-y-1 border-t border-amber-100 pt-2">
              <p className="text-xs text-slate-600">Para usar o favorito no lugar da extensão, crie-o abaixo, desligue a extensão em <code className="font-mono">edge://extensions</code> e recarregue esta página.</p>
              {blocoFavorito}
            </div>
          </div>
        ) : (
          <div className="mt-3 space-y-2">
            {blocoFavorito}
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" onClick={enviarPeloFavorito} disabled={!projetoId} className={botao}>
                Enviar ao portal Cosern
              </button>
              <span role="status" className="text-xs text-slate-600">{estado ?? 'No portal, depois do login, clique no favorito "Alice IA". Deixe esta aba aberta.'}</span>
            </div>
            <button type="button" onClick={() => setExtensaoAberta((v) => !v)} className="text-xs text-slate-500 underline">
              {extensaoAberta ? 'Esconder' : 'Prefere a extensão do navegador?'}
            </button>
            {extensaoAberta && (lojaUrl ? (
              <a href={lojaUrl} target="_blank" rel="noopener noreferrer" className={`${botao} inline-block`}>Instalar no Edge</a>
            ) : (
              <ol className="list-decimal space-y-1 pl-5 text-xs text-slate-700">
                <li>No <b>Edge</b> ou no <b>Chrome</b>, abra <code className="font-mono">edge://extensions</code> e ligue o <b>Modo do desenvolvedor</b>.</li>
                <li>Clique em <b>Carregar sem compactação</b> e escolha a pasta <b>OneDrive › Forte Solar › Alice IA - extensao</b>.</li>
                <li>Recarregue esta página.</li>
              </ol>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
