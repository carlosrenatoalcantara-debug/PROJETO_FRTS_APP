/**
 * leitorAprendizado.js — 2026-12-13 (etapa 4)
 * Casos verificados e correções conhecidas do leitor. Nunca derruba a leitura:
 * banco fora do ar = leitura sem correções.
 */
import { chaveFabricante, esperadoDoCadastro, montarDicas } from '../dominio/leitura/placar.js'

const TTL_MS = 10 * 60000
const _cache = new Map()   // fabricante_chave → { em, erros }

/** Correções conhecidas ligadas em produção só com LEITOR_DICAS=1 (depois do placar A/B). */
export const dicasLigadas = (env = process.env) => String(env.LEITOR_DICAS ?? '').trim() === '1'

async function errosDoFabricante(tipo, chave) {
  const c = _cache.get(`${tipo}:${chave}`)
  if (c && Date.now() - c.em < TTL_MS) return c.erros
  const { LeitorCaso } = await import('../models/Leitor.js')
  const casos = await LeitorCaso.find({ tipo, fabricante_chave: chave, 'erros_conhecidos.0': { $exists: true } })
    .select('modelo erros_conhecidos').sort({ atualizado_em: -1 }).limit(20).lean().maxTimeMS(3000)
  const erros = casos.flatMap((c) => c.erros_conhecidos.map((e) => ({ ...e, modelo: c.modelo })))
  _cache.set(`${tipo}:${chave}`, { em: Date.now(), erros })
  return erros
}

/**
 * @returns {Promise<string>} texto para o prompt ('' = sem correções)
 * `ligado` null = segue LEITOR_DICAS; `excluirModelo` = deixa-um-fora (placar).
 */
export async function dicasParaLeitura({ tipo, fabricante, ligado = null, excluirModelo = null } = {}) {
  if (!(ligado ?? dicasLigadas())) return ''
  const chave = chaveFabricante(fabricante)
  if (!chave || chave.length < 3 || !['modulo', 'inversor'].includes(tipo)) return ''
  try {
    return montarDicas(await errosDoFabricante(tipo, chave), { excluirModelo })
  } catch (e) {
    console.warn('[leitor] correções conhecidas indisponíveis:', e?.message)
    return ''
  }
}

/** Equipamento aprovado com ficha de origem conhecida → caso do placar (upsert). */
export async function registrarCaso(equipamento, { url, sha256 = null, origem = 'safira_aprovada' } = {}) {
  if (!equipamento?._id || !url || !['modulo', 'inversor'].includes(equipamento.tipo)) return null
  const esperado = esperadoDoCadastro(equipamento.tipo, equipamento.especificacoes)
  if (Object.keys(esperado).length < 2) return null
  const { LeitorCaso } = await import('../models/Leitor.js')
  return LeitorCaso.findOneAndUpdate(
    { equipamento_id: equipamento._id },
    { $set: {
      tipo: equipamento.tipo, fabricante: equipamento.fabricante, fabricante_chave: chaveFabricante(equipamento.fabricante),
      modelo: equipamento.modelo, potencia_wp: Number(equipamento.especificacoes?.potencia_wp) || null,
      url, sha256, esperado, origem,
    } },
    { upsert: true, new: true },
  )
}

export function _limparCacheDicas() { _cache.clear() }
