/** ei360Api.js — conexão com a DeyeCloud (monitoramento). A credencial só vai, nunca volta. */
async function pedir(caminho, opcoes = {}) {
  const res = await fetch(`/api/ei360${caminho}`, { headers: { 'Content-Type': 'application/json' }, ...opcoes })
  const corpo = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(corpo.erro || `HTTP ${res.status}`), { codigo: corpo.codigo, empresas: corpo.empresas })
  return corpo
}

export const buscarDeye = () => pedir('/deye')
export const salvarDeye = (dados) => pedir('/deye', { method: 'PUT', body: JSON.stringify(dados) })
export const removerDeye = () => pedir('/deye', { method: 'DELETE' })
export const coletarDeye = () => pedir('/deye/coletar', { method: 'POST' })
