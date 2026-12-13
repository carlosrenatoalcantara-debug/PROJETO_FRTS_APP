/**
 * textosPropostaApi.js — textos da proposta FV de grupo (EmpresaConfig.textos_proposta_fv).
 * Os padrões vêm do servidor (fonte única: backend/src/dominio/proposta/textosProposta.js).
 * URL relativa (proxy Vercel→Railway).
 */
async function _f(path, options = {}) {
  const res = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...options })
  if (!res.ok) {
    const e = await res.json().catch(() => ({}))
    throw new Error(e.mensagem || e.erro || `HTTP ${res.status}`)
  }
  return res.json()
}

/** `{ padrao: {secoes, marcadores, textos, valores}, gravado: object }`. Falha de rede propaga. */
export async function buscarTextosProposta() {
  const [padrao, empresa] = await Promise.all([
    _f('/api/empresa/textos-proposta-fv/padrao'),
    _f('/api/empresa'),
  ])
  const g = empresa?.config?.textos_proposta_fv
  return {
    padrao: { secoes: padrao.secoes, marcadores: padrao.marcadores, textos: padrao.textos, valores: padrao.valores },
    gravado: g && typeof g === 'object' && !Array.isArray(g) ? g : {},
  }
}

/** Grava o objeto inteiro: `{ secoes, pagamento, garantia_servico }`. */
export function salvarTextosProposta(textos_proposta_fv) {
  return _f('/api/empresa', { method: 'PUT', body: JSON.stringify({ textos_proposta_fv }) })
}
