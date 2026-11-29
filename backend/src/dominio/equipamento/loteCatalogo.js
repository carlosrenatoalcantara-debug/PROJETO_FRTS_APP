/**
 * loteCatalogo.js — regras do cadastro em lote vindo de PDF (upload rápido).
 *
 * Corrige o que aconteceu em 2026-11-29 com a ficha Deye G3:
 *   • fabricante "Não especificado no documento" era gravado como fabricante;
 *   • "SUN2000 G3-US-220" virava cadastro NOVO ao lado de "SUN2000G3-US-220";
 *   • um 2º PDF sobrescrevia valores já cadastrados sem avisar (18 A → 72 A).
 *
 * Puro: quem consulta o banco passa a lista de existentes.
 */
import { fabricanteAusente, chaveModelo, relacaoEntre } from './identidade.js'
import { extrairFabricanteModelo } from '../../utils/catalogo/fabricanteModeloFallback.js'
import { mesmoValorFicha } from './fichaTexto.js'

const presente = (v) => v !== null && v !== undefined && !(typeof v === 'string' && !v.trim()) && !(Array.isArray(v) && !v.length)

/**
 * Fabricante do item. Ausente → o de um cadastro do MESMO modelo já existente
 * → o deduzido pelo nome do modelo (ex.: SUN2000G3… = Deye) → null (não grava).
 * @returns {{fabricante: string|null, como: 'informado'|'catalogo'|'pelo_modelo'|null}}
 */
export function resolverFabricante(item, existentes = []) {
  if (!fabricanteAusente(item?.fabricante)) return { fabricante: String(item.fabricante).trim(), como: 'informado' }
  const k = chaveModelo(item?.modelo)
  const doCatalogo = existentes.find((e) => (!item?.tipo || e.tipo === item.tipo) && chaveModelo(e.modelo) === k && !fabricanteAusente(e.fabricante))
  if (doCatalogo) return { fabricante: doCatalogo.fabricante, como: 'catalogo' }
  const pelo = extrairFabricanteModelo(String(item?.modelo ?? '')).fabricante
  return pelo ? { fabricante: pelo, como: 'pelo_modelo' } : { fabricante: null, como: null }
}

/** Cadastro existente que é o MESMO modelo (grafia/caixa/espaço). Digitação NÃO conta. */
export function acharExistente(item, existentes = []) {
  return existentes.find((e) => relacaoEntre({ ...item, tipo: item.tipo ?? e.tipo }, e) === 'duplicado') ?? null
}

/**
 * Completa o cadastro existente sem sobrescrever: só preenche o que está
 * vazio; o que diverge volta como lista para o operador decidir (Editar →
 * Buscar na ficha).
 */
export function completarSemSobrescrever(atual = {}, novo = {}) {
  const especificacoes = { ...(atual || {}) }
  const preenchidos = []
  const divergencias = []
  for (const [campo, valor] of Object.entries(novo || {})) {
    if (!presente(valor)) continue
    if (!presente(especificacoes[campo])) { especificacoes[campo] = valor; preenchidos.push(campo) } else if (!mesmoValorFicha(especificacoes[campo], valor)) {
      divergencias.push({ campo, cadastro: especificacoes[campo], pdf: valor })
    }
  }
  return { especificacoes, preenchidos, divergencias }
}
