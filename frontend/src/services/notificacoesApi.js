// Sino — avisos da própria pessoa (ex.: cliente abriu a proposta).
async function _f(url, opts = {}) {
  const r = await fetch(url, { cache: 'no-store', ...opts, headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) } })
  const j = await r.json().catch(() => null)
  if (!r.ok) {
    const e = new Error(j?.erro || `Falha (${r.status})`)
    e.status = r.status
    throw e
  }
  return j
}

export const listarNotificacoes = (limite = 20) => _f(`/api/notificacoes?limite=${limite}`)
export const marcarLida = (id) => _f(`/api/notificacoes/${encodeURIComponent(id)}/lida`, { method: 'POST' })
export const marcarTodasLidas = () => _f('/api/notificacoes/lidas', { method: 'POST' })

/** Config de quem recebe o aviso "cliente abriu a proposta" (EmpresaConfig.notificacoes). */
export async function buscarConfigNotificacoes() {
  const c = (await _f('/api/empresa'))?.config?.notificacoes?.proposta_visualizada
  return {
    ativo: c?.ativo !== false,
    modo: ['vendedor', 'administradores', 'usuarios'].includes(c?.modo) ? c.modo : 'vendedor',
    usuarios: Array.isArray(c?.usuarios) ? c.usuarios.map(String) : [],
  }
}
export function salvarConfigNotificacoes(proposta_visualizada) {
  return _f('/api/empresa', { method: 'PUT', body: JSON.stringify({ notificacoes: { proposta_visualizada } }) })
}
