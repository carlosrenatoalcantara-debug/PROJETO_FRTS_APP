/**
 * Matcher do Catálogo Mestre de Materiais — 2026-12-07.
 *
 * Acha, para cada item pedido (FV ou EV), o material cadastrado na empresa:
 *   1. EXACT_CANONICAL — mesma identidade (categoria + valores dos atributos de
 *      identidade do template, sem depender da unidade digitada). É o caminho do item gerado pelo unifilar e
 *      do material cadastrado pelo botão "Cadastrar" dessa lista;
 *   2. EXACT_ALIAS — a descrição do item, normalizada, igual à descrição ou a
 *      um alias do material (itens antigos/EV, que só têm texto);
 *   3. NOT_FOUND — a tela pergunta se quer cadastrar.
 * Nunca escolhe por semelhança: errar o material erra o preço.
 */
import { Material } from '../models/Material.js'
import { CategoriaMaterial } from '../models/CategoriaMaterial.js'
import { normalizarTexto } from '../utils/catalogo/chaveCanonicaMaterial.js'
import { atributosIdentidade } from './categoriaTemplateService.js'

/** Valor de identidade comparável: número normalizado ("6,0" = "6"), texto sem acento/caixa. */
function valorComparavel(v) {
  const t = String(v ?? '').trim()
  const n = Number(t.replace(',', '.'))
  return t !== '' && Number.isFinite(n) && /^[\d.,]+$/.test(t) ? String(n) : normalizarTexto(t)
}

/**
 * Assinatura de identidade: categoria + valores dos atributos de identidade do
 * template (sem unidade — a unidade é do template, não do cadastro).
 * `null` sem template ou com atributo de identidade faltando.
 */
export function assinaturaIdentidade(item, template) {
  if (!template) return null
  const chaves = atributosIdentidade(template)
  if (!chaves.length) return null
  const mapa = new Map((item.especificacoes ?? []).filter((e) => e?.chave != null).map((e) => [String(e.chave).trim(), e.valor]))
  const partes = []
  for (const c of chaves.slice().sort()) {
    const v = valorComparavel(mapa.get(c))
    if (!v) return null
    partes.push(`${c}=${v}`)
  }
  return `${normalizarTexto(item.categoria)}|${partes.join(';')}`
}

/**
 * @param {Array<{descricao, categoria?, especificacoes?}>} itens
 * @param {*} empresaId
 * @returns {Promise<Array>} itens com `material` ({_id, descricao, unidade, preco, preco_atualizado_em}|null) e `match`
 */
export async function casarItens(itens, empresaId) {
  const categorias = [...new Set(itens.map((i) => i.categoria).filter(Boolean))]
  const templates = new Map((await CategoriaMaterial.find({ empresa_id: empresaId ?? null, chave: { $in: categorias } }).lean())
    .map((t) => [t.chave, t]))
  const textos = itens.map((i) => normalizarTexto(i.descricao))

  // Toda a empresa: o alias pode estar num material de outra categoria (cadastro antigo/EV).
  const candidatos = await Material.find({ empresa_id: empresaId ?? null, status: 'ativo' }).select('descricao unidade categoria especificacoes aliases precoReferencia').lean()

  const porIdentidade = new Map()
  const porTexto = new Map()
  for (const m of candidatos) {
    const ass = assinaturaIdentidade(m, templates.get(m.categoria))
    if (ass && !porIdentidade.has(ass)) porIdentidade.set(ass, m)
    for (const t of [m.descricao, ...(m.aliases ?? [])]) if (t) porTexto.set(normalizarTexto(t), m)
  }

  return itens.map((item, i) => {
    const ass = assinaturaIdentidade(item, templates.get(item.categoria))
    let m = ass ? porIdentidade.get(ass) ?? null : null
    let match = m ? 'EXACT_CANONICAL' : null
    if (!m && textos[i]) { m = porTexto.get(textos[i]) ?? null; match = m ? 'EXACT_ALIAS' : null }
    return {
      ...item,
      sem_template: !templates.get(item.categoria),
      match: match ?? 'NOT_FOUND',
      material: m ? {
        _id: m._id, descricao: m.descricao, unidade: m.unidade,
        preco: m.precoReferencia?.valor ?? null, preco_atualizado_em: m.precoReferencia?.atualizadoEm ?? null,
      } : null,
    }
  })
}
