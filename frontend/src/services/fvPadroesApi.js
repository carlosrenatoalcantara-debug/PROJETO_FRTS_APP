/**
 * fvPadroesApi.js — padrões do módulo FV da EMPRESA (singleton EmpresaConfig).
 * Mesmo padrão de politicaComercialApi.js. URL relativa (proxy Vercel→Railway).
 */
async function _f(path, options = {}) {
  const res = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...options })
  if (!res.ok) {
    const e = await res.json().catch(() => ({}))
    throw new Error(e.mensagem || e.erro || `HTTP ${res.status}`)
  }
  return res.json()
}

/** `{ eficiencia_padrao: number|null, telhado_na_necessidade: boolean, cotacao_kit: boolean }`. Falha de rede propaga — quem usa decide o fallback. */
export async function buscarFvPadroes() {
  const d = await _f('/api/empresa')
  const v = d?.config?.fv_padroes?.eficiencia_padrao
  return { eficiencia_padrao: typeof v === 'number' ? v : null,
    telhado_na_necessidade: d?.config?.fv_padroes?.telhado_na_necessidade === true,
    cotacao_kit: d?.config?.fv_padroes?.cotacao_kit === true,
    resposta_kit: d?.config?.fv_padroes?.resposta_kit === true,
    lista_kit: d?.config?.fv_padroes?.lista_kit === true }
}

/** `eficiencia_padrao: null` limpa e volta ao padrão do sistema. */
export function salvarFvPadroes(fv_padroes) {
  return _f('/api/empresa', { method: 'PUT', body: JSON.stringify({ fv_padroes }) })
}

/**
 * FV-COM-001 — política comercial FV da empresa (`fv_padroes.comercial`):
 * inflação energética, custos acessórios e regra de preço. Leitura tolerante:
 * sem configuração ou sem rede devolve `{}` — quem usa mostra a lacuna.
 */
export async function politicaComercialFv() {
  try {
    const d = await _f('/api/empresa')
    const c = d?.config?.fv_padroes?.comercial
    return c && typeof c === 'object' && !Array.isArray(c) ? c : {}
  } catch {
    return {}
  }
}

/** Grava a política inteira (substitui `fv_padroes.comercial`). */
export function salvarPoliticaComercialFv(comercial) {
  return salvarFvPadroes({ comercial })
}

/** Leitura tolerante para telas de projeto: sem configuração/rede devolve `null`. */
export async function eficienciaPadraoConfigurada() {
  try {
    return (await buscarFvPadroes()).eficiencia_padrao
  } catch {
    return null
  }
}
