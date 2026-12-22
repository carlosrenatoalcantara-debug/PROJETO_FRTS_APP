/**
 * No Forte Solar: botão "Alice → portal". Busca a folha do projeto (mesma sessão do usuário, sem
 * guardar senha) e a deixa em memória para o content script do portal. Abre o portal.
 */
(function () {
  if (document.getElementById('alice-botao')) return
  const PORTAL = 'https://gdneoenergiacosern.neoenergia.com/pages/NformularioBasico.jsf'
  const b = document.createElement('button')
  b.id = 'alice-botao'
  const ROTULO = 'Alice IA → portal Cosern'
  const foto = document.createElement('span')
  foto.innerHTML = globalThis.AliceAvatar?.img(28) ?? ''
  const texto = document.createElement('span')
  texto.textContent = ROTULO
  b.append(foto, texto)
  b.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:99999;display:flex;align-items:center;gap:8px;padding:6px 12px 6px 6px;border-radius:999px;border:0;background:#0f172a;color:#fff;font:600 13px system-ui;cursor:pointer'
  b.onclick = async () => {
    const m = location.pathname.match(/\/fv\/projetos\/([^/]+)/)
    if (!m) return
    b.disabled = true; texto.textContent = 'Lendo a folha…'
    try {
      const r = await fetch(`/api/projetos-fv/${m[1]}/homologacao/folha`, { headers: { Authorization: `Bearer ${localStorage.getItem('accessToken')}` } })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      const folha = await r.json()
      await chrome.storage.session.set({ alice_folha: { projetoId: m[1], folha, em: Date.now() } })
      window.open(PORTAL, '_blank', 'noopener')
      texto.textContent = 'Folha enviada. Abra o painel Alice no portal.'
    } catch (e) { texto.textContent = `Erro: ${e.message}` } finally { setTimeout(() => { b.disabled = false; texto.textContent = ROTULO }, 4000) }
  }
  document.body.appendChild(b)
})()
