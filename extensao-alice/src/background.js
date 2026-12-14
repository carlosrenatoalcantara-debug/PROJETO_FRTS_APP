// Os dados do cliente ficam só em memória (storage.session): somem ao fechar o navegador.
// Content scripts só acessam storage.session se o nível de acesso for liberado aqui.
chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_AND_UNTRUSTED_CONTEXTS' })
