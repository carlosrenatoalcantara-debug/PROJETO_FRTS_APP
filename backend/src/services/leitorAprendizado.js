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

export const ORIGEM_PLACAR = 'placar_leitor'

/**
 * Divergência leitor × cadastro → proposta da Safira para uma pessoa arbitrar.
 * Marcar = a ficha está certa (o cadastro é corrigido). Não marcar / rejeitar =
 * o cadastro está certo → erro confirmado do leitor (vira correção conhecida).
 * @param {object} caso      LeitorCaso (lean)
 * @param {Array}  campos    compararLeitura → só os ERRO
 * @param {object} lido      especificações lidas da variante
 */
export function propostaDeArbitragem(caso, campos, lido, { variante = null } = {}) {
  return {
    equipamento_id: caso.equipamento_id, tipo: caso.tipo, fabricante: caso.fabricante, modelo: caso.modelo,
    status: 'pendente',
    campos: campos.map((f) => ({ key: f.key, label: f.label, atual: f.esperado, proposto: f.lido, situacao: 'diverge' })),
    especificacoes_ficha: lido,
    fonte: { origem: ORIGEM_PLACAR, url: caso.url, modelo_ficha: variante, caso_id: caso._id },
    mensagem: 'Placar do leitor: a leitura da ficha oficial diverge do cadastro. Marque os campos em que a FICHA está certa '
      + '(o cadastro é corrigido). Campos não marcados — ou a proposta rejeitada — contam como erro do leitor e ensinam a leitura.',
  }
}

/** Grava a decisão da pessoa no caso: o que vira gabarito e o que vira erro confirmado do leitor. */
export async function registrarDecisaoPlacar(proposta, aplicados = []) {
  const casoId = proposta?.fonte?.caso_id
  if (proposta?.fonte?.origem !== ORIGEM_PLACAR || !casoId) return null
  const { LeitorCaso } = await import('../models/Leitor.js')
  const caso = await LeitorCaso.findById(casoId)
  if (!caso) return null
  const ok = new Set(aplicados)
  const esperado = { ...(caso.esperado ?? {}) }
  const erros = (caso.erros_conhecidos ?? []).filter((e) => !(proposta.campos ?? []).some((c) => c.key === e.key))
  for (const c of proposta.campos ?? []) {
    if (ok.has(c.key)) esperado[c.key] = c.proposto   // a ficha estava certa: novo gabarito
    else erros.push({ key: c.key, label: c.label, lido: c.proposto, esperado: c.atual, em: new Date() })
  }
  caso.esperado = esperado
  caso.markModified('esperado')
  caso.erros_conhecidos = erros
  await caso.save()
  _cache.clear()
  return caso
}

export function _limparCacheDicas() { _cache.clear() }
