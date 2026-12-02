import { useContext, useEffect, useState } from 'react'
import { AuthContext } from '../context/AuthContext'
import { pode as podeRbac } from '../utils/rbac'
import { podeNivel } from '../utils/rbacBlocos'

/**
 * usePermissao — permissões por PESSOA e por BLOCO (2026-12-01).
 *
 * Fonte: `GET /api/minhas-permissoes` (o servidor resolve padrão do perfil +
 * ajustes da pessoa). Uma busca por usuário, compartilhada entre os
 * componentes. Enquanto carrega, vale a matriz antiga do perfil.
 *
 * `pode(chave, acao)` aceita bloco (`fv.comercial`, `financeiro`) ou módulo
 * antigo (`fv`, `crm`…, o maior nível entre os blocos do módulo).
 *
 * Sem usuário logado (fase legada) libera tudo — o servidor continua decidindo.
 */
const memoria = { id: null, efetivas: null, promessa: null }
const ouvintes = new Set()

function buscar(id) {
  if (memoria.id === id && (memoria.efetivas || memoria.promessa)) return memoria.promessa
  memoria.id = id
  memoria.efetivas = null
  memoria.promessa = fetch('/api/minhas-permissoes')
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      if (memoria.id !== id) return
      memoria.efetivas = d?.efetivas ?? null
      ouvintes.forEach((f) => f())
    })
    .catch(() => {})
    .finally(() => { if (memoria.id === id) memoria.promessa = null })
  return memoria.promessa
}

/** Força nova leitura (após o administrador mudar as permissões de alguém). */
export function recarregarPermissoes() {
  const id = memoria.id
  memoria.id = null
  if (id) buscar(id)
}

export function usePermissao() {
  // Sem AuthProvider (testes, páginas públicas) = anônimo; o servidor segue decidindo.
  const user = useContext(AuthContext)?.user ?? null
  const perfil = user?.perfil || user?.role || null
  const id = user?._id || user?.id || user?.email || null
  const anonimo = !user
  const [, setVersao] = useState(0)

  useEffect(() => {
    if (anonimo) return undefined
    const avisar = () => setVersao((v) => v + 1)
    ouvintes.add(avisar)
    buscar(id)
    return () => { ouvintes.delete(avisar) }
  }, [anonimo, id])

  const efetivas = !anonimo && memoria.id === id ? memoria.efetivas : null
  return {
    perfil,
    anonimo,
    efetivas,
    pode: (chave, acao = 'visualizar') => {
      if (anonimo) return true
      if (efetivas) return podeNivel(efetivas, chave, acao)
      return chave.includes('.') ? false : podeRbac(perfil, chave, acao)
    },
  }
}
