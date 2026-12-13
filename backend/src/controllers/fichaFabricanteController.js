/**
 * POST /api/equipamentos/:id/ficha — busca na ficha do fabricante (AE, modo web).
 *
 * multipart opcional: `pdf` (arquivo), `url` (link direto), `variante` (modelo
 * escolhido quando a ficha traz vários). Sem nada disso, usa a ficha que o
 * cadastro já guarda. SÓ LEITURA: devolve a proposta, não grava.
 */
import mongoose from 'mongoose'
import { Equipamento } from '../models/Equipamento.js'
import { buscarFicha, ErroFicha } from '../services/fichaFabricanteService.js'
import { extrairVariantesDoPdf } from './datasheetMultiController.js'
import { fichaParaMarkdown, FORMATO_FICHA } from '../dominio/equipamento/fichaTexto.js'
import { agruparRepetidos } from '../dominio/equipamento/identidade.js'
import { projetosQueUsam } from '../services/usoEquipamento.js'

const STATUS = {
  URL_RECUSADA: 400, NAO_E_PDF: 422, SEM_FICHA: 422, EXTRACAO_VAZIA: 422, PDF_GRANDE: 413, DOWNLOAD_FALHOU: 502, BUSCA_INDISPONIVEL: 503,
}
const TIPOS = new Set(['inversor', 'modulo'])

export async function buscarFichaDoEquipamento(req, res) {
  try {
    const { id } = req.params
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ ok: false, codigo: 'ID_INVALIDO', erro: 'ID inválido.' })
    const equipamento = await Equipamento.findById(id).lean()
    if (!equipamento) return res.status(404).json({ ok: false, codigo: 'NAO_ENCONTRADO', erro: 'Equipamento não encontrado.' })
    if (!TIPOS.has(equipamento.tipo)) {
      return res.status(422).json({ ok: false, codigo: 'TIPO_NAO_SUPORTADO', erro: 'Busca na ficha disponível para inversor, micro e módulo.' })
    }
    const texto = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null)
    const r = await buscarFicha({
      equipamento,
      pdf: req.file?.buffer ?? null,
      url: texto(req.body?.url),
      variante: texto(req.body?.variante),
      refazer: ['1', 'true', 'sim'].includes(String(req.body?.refazer ?? '').toLowerCase()),
      extrair: async (buf) => (await extrairVariantesDoPdf(buf, { tipoEsperado: equipamento.tipo, fabricante: equipamento.fabricante })).r,
    })
    res.json({ ok: true, ...r })
  } catch (err) {
    if (err instanceof ErroFicha) {
      return res.status(STATUS[err.codigo] ?? 422).json({ ok: false, codigo: err.codigo, erro: err.message })
    }
    console.error('[ficha-fabricante] falha:', err?.message)
    res.status(502).json({ ok: false, codigo: 'EXTRACAO_FALHOU', erro: 'A leitura da ficha falhou. Tente de novo em instantes.' })
  }
}

/**
 * GET /api/equipamentos/:id/ficha.md | ficha.json — a ficha guardada em texto.
 * O MD é derivado na hora (nunca guardado).
 */
export async function baixarFichaTexto(req, res) {
  try {
    const { id, formato } = req.params
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ erro: 'ID inválido.' })
    const eq = await Equipamento.findById(id).select('fabricante modelo ficha_fabricante').lean()
    const ficha = eq?.ficha_fabricante
    if (!ficha || ficha.formato !== FORMATO_FICHA) return res.status(404).json({ erro: 'Este equipamento ainda não tem ficha do fabricante guardada.' })
    const nome = `${eq.fabricante ?? ''} ${eq.modelo ?? ''}`.trim().replace(/[^\w.-]+/g, '_') || 'ficha'
    if (formato === 'md') {
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8')
      res.setHeader('Content-Disposition', `attachment; filename="${nome}.md"`)
      return res.send(fichaParaMarkdown(ficha))
    }
    res.setHeader('Content-Disposition', `attachment; filename="${nome}.json"`)
    return res.json(ficha)
  } catch (err) {
    console.error('[ficha-fabricante] download falhou:', err?.message)
    res.status(500).json({ erro: 'Não foi possível gerar a ficha.' })
  }
}

/**
 * GET /api/equipamentos/repetidos?tipo=inversor — o AE aponta cadastros
 * repetidos ou com provável erro de digitação e SUGERE quem remover.
 * Só leitura: a remoção é do operador, pelo excluir normal (que já recusa
 * equipamento em uso).
 */
export async function listarRepetidos(req, res) {
  try {
    const tipo = typeof req.query?.tipo === 'string' ? req.query.tipo : 'inversor'
    const lista = await Equipamento.find({ tipo })
      .select('tipo fabricante modelo especificacoes ficha_fabricante.formato ficha_fabricante.variantes_no_documento createdAt').lean()
    const grupos = agruparRepetidos(lista)
    const ids = grupos.flatMap((g) => g.itens.map((i) => i._id))
    const usos = {}
    for (const id of ids) usos[id] = (await projetosQueUsam([id], req.auth?.empresa_id ?? null)).total
    res.json({ ok: true, tipo, grupos: agruparRepetidos(lista, usos) })
  } catch (err) {
    console.error('[repetidos] falha:', err?.message)
    res.status(500).json({ ok: false, erro: 'Não foi possível verificar repetidos.' })
  }
}
