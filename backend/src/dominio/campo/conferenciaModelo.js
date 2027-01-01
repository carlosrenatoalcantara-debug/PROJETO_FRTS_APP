/**
 * conferenciaModelo.js — 2027-01-01
 *
 * O equipamento comprado já está homologado. Na instalação, o modelo da
 * etiqueta é comparado com o do projeto: se não for exatamente o mesmo, a
 * engenharia é avisada para corrigir o projeto (e a concessionária).
 * Puro: sem banco.
 */
export const CONFERENCIA = Object.freeze({ CONFERE: 'confere', DIVERGENTE: 'divergente', RESOLVIDA: 'resolvida' })
export const SOLUCAO = Object.freeze({ PROJETO_CORRIGIDO: 'projeto_corrigido', ETIQUETA_ERRADA: 'etiqueta_errada' })

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '')

/** Modelo sem a marca na frente ("Deye SUN-5K-G" → "SUN5KG"). Sufixo NUNCA sai: muda o produto. */
export function modeloNormalizado(modelo, fabricante = null) {
  const m = norm(modelo); const f = norm(fabricante)
  return f.length >= 2 && m.startsWith(f) && m.length > f.length + 2 ? m.slice(f.length) : m
}

/** Mesmo modelo, ignorando só espaço, traço, caixa e a marca escrita junto. */
export function mesmoModelo(previsto, lido, fabricante = null) {
  const a = modeloNormalizado(previsto, fabricante)
  return !!a && a === modeloNormalizado(lido, fabricante)
}

/** Texto digitado ou lido → modelo limpo, ou null se não serve. */
export function limparModelo(v) {
  if (typeof v !== 'string') return null
  // eslint-disable-next-line no-control-regex
  const t = v.replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)
  return norm(t).length >= 3 ? t : null
}

/** Aviso do sino com todas as divergências abertas do projeto. */
export function avisoDivergencia(projeto, divergentes = []) {
  if (!divergentes.length) return null
  const um = divergentes[0].conferencia_modelo
  return {
    titulo: divergentes.length === 1 ? 'Etiqueta diferente do projeto' : `${divergentes.length} etiquetas diferentes do projeto`,
    mensagem: `${String(projeto?.nome || 'Projeto').slice(0, 120)}: o projeto tem ${um.previsto ?? 'equipamento sem modelo'}, a etiqueta mostra ${um.lido}.`.slice(0, 500),
    link: projeto?._id ? `/fv/projetos/${projeto._id}/executivo` : null,
    projeto_id: projeto?._id ?? null,
  }
}
