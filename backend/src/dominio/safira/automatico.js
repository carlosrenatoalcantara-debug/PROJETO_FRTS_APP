/** Regras puras da aprovação automática e do aviso no sino (2027-01-01). */
import { NIVEL } from './veredito.js'

const vazio = (v) => v === null || v === undefined || v === ''

export function igualProfundo(a, b) {
  if (a === b) return true
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false
  if (a instanceof Date || b instanceof Date) return new Date(a).getTime() === new Date(b).getTime()
  const [ka, kb] = [Object.keys(a), Object.keys(b)]
  return ka.length === kb.length && Array.isArray(a) === Array.isArray(b) && ka.every((k) => igualProfundo(a[k], b[k]))
}

/**
 * Verde, de cadastro que já existe e que ninguém mexeu desde a pesquisa.
 * Cadastro novo continua com a pessoa: cria equipamento e mexe em projeto.
 */
export function podeSozinha(p, eq, mesmoValor) {
  const v = p?.veredito
  if (!eq || p.novo || v?.nivel !== NIVEL.VERDE || v.recomenda !== 'aprovar' || v.pergunta || !v.aprovar?.length) return false
  const campos = new Map((p.campos ?? []).map((c) => [c.key, c]))
  return v.aprovar.every((k) => {
    const c = campos.get(k)
    if (!c) return false
    const agora = k === 'fabricante' || k === 'modelo' ? eq[k] : eq.especificacoes?.[k]
    if (vazio(agora) || vazio(c.atual)) return vazio(agora) && vazio(c.atual)
    return typeof agora === 'object' ? igualProfundo(agora, c.atual) : mesmoValor(agora, c.atual)
  })
}

/** O que mudou no cadastro, campo a campo. `null` = não existia. */
export function diferencas(antes, depois) {
  const out = []
  for (const g of ['fabricante', 'modelo']) if (antes[g] !== depois[g]) out.push({ onde: [g], antes: antes[g], depois: depois[g] })
  for (const g of ['especificacoes', 'fonte_dados']) {
    const [a, d] = [antes[g] ?? {}, depois[g] ?? {}]
    for (const k of new Set([...Object.keys(a), ...Object.keys(d)])) {
      if (!igualProfundo(a[k] ?? null, d[k] ?? null)) out.push({ onde: [g, k], antes: a[k] ?? null, depois: d[k] ?? null })
    }
  }
  return out
}

const n = (q, um, varios) => `${q} ${q === 1 ? um : varios}`

/** Texto do sino; null quando a rodada não trouxe nada novo para a pessoa. */
export function avisoDaSafira({ abertas = [], novas = 0, sozinhas = 0 } = {}) {
  if (!novas && !sozinhas) return null
  // Um equipamento pode ter proposta antiga e nova: conta uma vez, a mais recente, como na tela.
  const vistos = new Map()
  for (const p of abertas) {
    const k = String(p.fonte?.chave_projeto ?? p.equipamento_id ?? p._id)
    if (!vistos.has(k)) vistos.set(k, p)
  }
  const fila = [...vistos.values()]
  const nivel = (x) => fila.filter((p) => p.veredito?.nivel === x).length
  const partes = [
    nivel(NIVEL.VERDE) ? n(nivel(NIVEL.VERDE), 'pronto para aprovar', 'prontos para aprovar') : null,
    nivel(NIVEL.AMARELO) ? n(nivel(NIVEL.AMARELO), 'precisa de uma conferência sua', 'precisam de uma conferência sua') : null,
    nivel(NIVEL.VERMELHO) ? n(nivel(NIVEL.VERMELHO), 'para o engenheiro', 'para o engenheiro') : null,
    sozinhas ? `aprovei ${n(sozinhas, 'sozinha, e dá para desfazer', 'sozinha, e dá para desfazer')}` : null,
  ].filter(Boolean)
  return {
    titulo: fila.length ? `Safira: ${n(fila.length, 'equipamento espera você', 'equipamentos esperam você')}` : `Safira completou ${n(sozinhas, 'cadastro', 'cadastros')}`,
    mensagem: partes.length ? `${partes.join(' · ')}.` : null,
    link: '/equipamentos/safira',
  }
}
