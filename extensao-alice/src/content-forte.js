/**
 * No Forte Solar: botão "Alice → portal". Busca a folha do projeto (mesma sessão do usuário, sem
 * guardar senha) e a deixa em memória para o content script do portal. Abre o portal.
 */
(function () {
  if (document.getElementById('alice-botao')) return
  const PORTAL = 'https://gdneoenergiacosern.neoenergia.com/pages/NformularioBasico.jsf'
  const b = document.createElement('button')
  b.id = 'alice-botao'
  b.textContent = 'Alice → portal Cosern'
  b.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:99999;padding:8px 12px;border-radius:8px;border:0;background:#0f172a;color:#fff;font:600 13px system-ui;cursor:pointer'
  b.onclick = async () => {
    const m = location.pathname.match(/\/fv\/projetos\/([^/]+)/)
    if (!m) return
    b.disabled = true; b.textContent = 'Lendo a folha…'
    try {
      const r = await fetch(`/api/projetos-fv/${m[1]}/homologacao/folha`, { headers: { Authorization: `Bearer ${localStorage.getItem('accessToken')}` } })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      const folha = await r.json()
      await chrome.storage.session.set({ alice_folha: { projetoId: m[1], folha, em: Date.now() } })
      window.open(PORTAL, '_blank', 'noopener')
      b.textContent = 'Folha enviada. Abra o painel Alice no portal.'
    } catch (e) { b.textContent = `Erro: ${e.message}` } finally { setTimeout(() => { b.disabled = false; b.textContent = 'Alice → portal Cosern' }, 4000) }
  }
  document.body.appendChild(b)
})()
