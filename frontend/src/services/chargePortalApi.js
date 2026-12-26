/**
 * chargePortalApi.js — área do síndico. Sessão própria, só nesta aba
 * (sessionStorage): não se mistura com o login da equipe.
 */
const CHAVE = 'condominioSessao'
let memoria = null   // navegador sem sessionStorage
const guardar = (t) => { memoria = t; try { t ? sessionStorage.setItem(CHAVE, t) : sessionStorage.removeItem(CHAVE) } catch { /* fica na memória */ } }
const sessao = () => { try { return sessionStorage.getItem(CHAVE) ?? memoria } catch { return memoria } }

async function pedir(rota, corpo) {
  const token = sessao()
  const res = await fetch(`/api/charge-portal${rota}`, {
    method: corpo ? 'POST' : 'GET', body: corpo && JSON.stringify(corpo),
    headers: { ...(corpo ? { 'Content-Type': 'application/json' } : {}), ...(token && !corpo ? { Authorization: `Bearer ${token}` } : {}) },
  })
  if (!res.ok) {
    const e = await res.json().catch(() => ({}))
    if (e.codigo === 'SESSAO') guardar(null)
    throw Object.assign(new Error(e.erro || 'Não foi possível concluir agora.'), { codigo: e.codigo })
  }
  return res
}

export const portalApi = {
  temSessao: () => !!sessao(),
  sair: () => guardar(null),
  entrar: async (email, senha) => guardar((await (await pedir('/entrar', { email, senha })).json()).token),
  definirSenha: (token, senha) => pedir('/senha', { token, senha }),
  relatorios: async () => (await pedir('/relatorios')).json(),
  async baixar(id) {
    const res = await pedir(`/relatorios/${id}/pdf`)
    const url = URL.createObjectURL(await res.blob())
    const a = document.createElement('a')
    a.href = url
    a.download = res.headers.get('content-disposition')?.match(/filename="([^"]+)"/)?.[1] ?? 'relatorio.pdf'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  },
}
