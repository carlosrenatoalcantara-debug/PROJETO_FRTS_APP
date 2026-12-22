/**
 * No Forte Solar: Alice IA. Busca a folha do projeto (mesma sessão do usuário, sem guardar senha) e a
 * deixa em memória para o content script do portal. Abre o portal.
 *
 * Conversa com o cartão "Alice IA" da página de Homologação por eventos no `window` (texto simples: o
 * `detail` com objeto não atravessa do mundo da extensão para a página):
 *   • a extensão marca `<html data-alice-extensao="versão">` e dispara `alice:pronta`;
 *   • o cartão dispara `alice:enviar`; a extensão responde com `alice:estado` (texto).
 * Sem o cartão na tela (outras páginas do projeto), mostra o botão flutuante.
 */
(function () {
  if (document.documentElement.dataset.aliceExtensao) return
  const PORTAL = 'https://gdneoenergiacosern.neoenergia.com/pages/NformularioBasico.jsf'
  const ROTULO = 'Alice IA → portal Cosern'
  document.documentElement.dataset.aliceExtensao = chrome.runtime.getManifest().version
  const avisar = (t) => window.dispatchEvent(new CustomEvent('alice:estado', { detail: String(t) }))

  let ocupada = false
  async function enviar() {
    const m = location.pathname.match(/\/fv\/projetos\/([^/]+)/)
    if (!m) { avisar('Abra um projeto antes.'); return }
    if (ocupada) return
    ocupada = true
    avisar('Lendo a folha…')
    try {
      const r = await fetch(`/api/projetos-fv/${m[1]}/homologacao/folha`, { headers: { Authorization: `Bearer ${localStorage.getItem('accessToken')}` } })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      const folha = await r.json()
      await chrome.storage.session.set({ alice_folha: { projetoId: m[1], folha, em: Date.now() } })
      window.open(PORTAL, '_blank', 'noopener')
      avisar('Folha enviada. Faça o login no portal: o painel da Alice aparece lá.')
    } catch (e) { avisar(`Erro: ${e.message}`) } finally { ocupada = false }
  }
  window.addEventListener('alice:enviar', enviar)

  // Botão flutuante: só em página de projeto e só quando o cartão da Homologação não está na tela.
  const b = document.createElement('button')
  b.id = 'alice-botao'
  const foto = document.createElement('span')
  foto.innerHTML = globalThis.AliceAvatar?.img(28) ?? ''
  const texto = document.createElement('span')
  texto.textContent = ROTULO
  b.append(foto, texto)
  b.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:99999;display:none;align-items:center;gap:8px;padding:6px 12px 6px 6px;border-radius:999px;border:0;background:#0f172a;color:#fff;font:600 13px system-ui;cursor:pointer'
  b.onclick = enviar
  window.addEventListener('alice:estado', (e) => {
    texto.textContent = e.detail
    clearTimeout(b._t); b._t = setTimeout(() => { texto.textContent = ROTULO }, 5000)
  })
  document.body.appendChild(b)
  setInterval(() => {
    const mostrar = /\/fv\/projetos\//.test(location.pathname) && !document.querySelector('[data-alice-cartao]')
    b.style.display = mostrar ? 'flex' : 'none'
  }, 800)
  window.dispatchEvent(new CustomEvent('alice:pronta'))
})()
