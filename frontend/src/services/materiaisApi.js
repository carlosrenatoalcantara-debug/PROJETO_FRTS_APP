/**
 * materiaisApi.js — P0-CATALOGO-MESTRE-MATERIAIS (Fase 1)
 * Camada de serviço do Catálogo Mestre de Materiais. URL relativa (proxy Vercel→Railway).
 */
const API = ''

async function _f(path, options = {}) {
  const res = await fetch(`${API}${path}`, { headers: { 'Content-Type': 'application/json' }, ...options })
  if (!res.ok) {
    const e = await res.json().catch(() => ({}))
    const detalhe = Array.isArray(e.erros) ? e.erros.join('; ') : (e.erro || '')
    throw new Error([e.mensagem, detalhe].filter(Boolean).join(' — ') || `HTTP ${res.status}`)
  }
  return res.json()
}

/** Lista paginada. filtros: { page, limit, categoria, classe, status, q } */
export function listarMateriais(filtros = {}) {
  const qs = new URLSearchParams(
    Object.entries(filtros).filter(([, v]) => v !== '' && v != null),
  ).toString()
  return _f(`/api/materiais${qs ? `?${qs}` : ''}`)
}

export const buscarMaterial   = (id)        => _f(`/api/materiais/${id}`)
export const criarMaterial    = (dados)     => _f('/api/materiais', { method: 'POST', body: JSON.stringify(dados) })
export const atualizarMaterial = (id, dados) => _f(`/api/materiais/${id}`, { method: 'PUT', body: JSON.stringify(dados) })
export const alterarStatusMaterial = (id, status) =>
  _f(`/api/materiais/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) })
export const registrarCompra  = (id, compra) =>
  _f(`/api/materiais/${id}/compras`, { method: 'POST', body: JSON.stringify(compra) })

/** Busca todos os materiais ativos (até 200) — usado para enriquecimento de preços no orçamento. */
export const listarAtivos = () =>
  _f('/api/materiais?status=ativo&limit=200').then((d) => d.itens || [])

/** Casamento do Catálogo Mestre (o mesmo do FV): itens [{descricao, categoria?, especificacoes?}]. */
export const casarMateriais = (itens) =>
  _f('/api/materiais/casar', { method: 'POST', body: JSON.stringify({ itens }) }).then((d) => d.itens || [])

/** A descrição de uma linha vira apelido do material escolhido (o próximo casamento acerta). */
export const adicionarAliasMaterial = (id, alias) =>
  _f(`/api/materiais/${id}/aliases`, { method: 'POST', body: JSON.stringify({ alias }) })

// Templates de Categoria (form dinâmico)
export const listarTemplates = () => _f('/api/categorias-material').then((d) => d.itens || [])
export const buscarTemplate  = (chave) => _f(`/api/categorias-material/${chave}`)
