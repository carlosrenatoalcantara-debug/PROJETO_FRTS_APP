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

const STATUS = {
  URL_RECUSADA: 400, NAO_E_PDF: 422, SEM_FICHA: 422, EXTRACAO_VAZIA: 422, PDF_GRANDE: 413, DOWNLOAD_FALHOU: 502,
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
      extrair: async (buf) => (await extrairVariantesDoPdf(buf, { tipoEsperado: equipamento.tipo })).r,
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
