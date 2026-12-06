import { Router } from 'express'
import mongoose from 'mongoose'
import { TemplateDocumento } from '../models/TemplateDocumento.js'
import { tenantDoReq } from '../dominio/tenancy/index.js'
import {
  CAMPOS, BLOCOS_SISTEMA, TIPOS_TEMPLATE, MODULOS_TEMPLATE, validarTemplate, camposDoTemplate,
} from '../dominio/templates/camposTemplate.js'
import { MODELOS_INICIAIS, MODELOS_SISTEMA, PADROES_CONTRATO_FV, modeloInicial } from '../dominio/templates/modelosIniciais.js'

/**
 * /api/templates — modelos de documento da organização (2026-12-05).
 *
 * GET    /                      lista (sem arquivados; `?arquivados=1` inclui)
 * GET    /catalogo              campos, blocos, tipos, modelos iniciais e do sistema
 * GET    /:id                   um template
 * POST   /                      cria (corpo completo, ou `{ modelo_inicial }`)
 * PUT    /:id                   edita — versão +1, a anterior vai ao histórico
 * POST   /:id/arquivar          some das listas (não apaga)
 * POST   /:id/restaurar
 * DELETE /:id                   apaga de vez — só template nunca usado em documento gerado
 *
 * Proteção na montagem (server.js): ler = qualquer área; escrever = Configurações.
 */
const router = Router()

const quem = (req) => req.auth?.nome || req.auth?.email || req.auth?.id || null
const idValido = (id) => mongoose.Types.ObjectId.isValid(id)
const doTenant = (req, extra = {}) => ({ ...extra, empresa_id: tenantDoReq(req) })

function serializar(t) {
  const o = t?.toObject ? t.toObject() : t
  if (!o) return null
  const { historico, ...resto } = o
  return { ...resto, campos_usados: camposDoTemplate(o) }
}

router.get('/catalogo', (_req, res) => {
  res.json({
    sucesso: true, campos: CAMPOS, blocos: BLOCOS_SISTEMA, tipos: TIPOS_TEMPLATE, modulos: MODULOS_TEMPLATE,
    modelos_iniciais: MODELOS_INICIAIS.map(({ chave, tipo, modulo, nome, descricao }) => ({ chave, tipo, modulo, nome, descricao })),
    modelos_sistema: MODELOS_SISTEMA,
    padroes: { contrato_fv: PADROES_CONTRATO_FV },
  })
})

router.get('/', async (req, res) => {
  try {
    const filtro = doTenant(req, req.query.arquivados === '1' ? {} : { arquivado: false })
    if (TIPOS_TEMPLATE.includes(req.query.tipo)) filtro.tipo = req.query.tipo
    const lista = await TemplateDocumento.find(filtro).sort({ tipo: 1, nome: 1 }).lean()
    res.json({ sucesso: true, templates: lista.map(serializar) })
  } catch (e) { res.status(500).json({ erro: e.message }) }
})

router.get('/:id', async (req, res) => {
  if (!idValido(req.params.id)) return res.status(400).json({ erro: 'ID inválido' })
  try {
    const t = await TemplateDocumento.findOne(doTenant(req, { _id: req.params.id })).lean()
    if (!t) return res.status(404).json({ erro: 'Template não encontrado' })
    res.json({ sucesso: true, template: serializar(t) })
  } catch (e) { res.status(500).json({ erro: e.message }) }
})

router.post('/', async (req, res) => {
  try {
    let entrada = req.body ?? {}
    let origem = null
    if (entrada.modelo_inicial) {
      const m = modeloInicial(entrada.modelo_inicial)
      if (!m) return res.status(400).json({ erro: 'Modelo inicial desconhecido.', codigo: 'MODELO_DESCONHECIDO' })
      origem = m.chave
      entrada = { ...m, ...(entrada.nome ? { nome: entrada.nome } : {}) }
    }
    const v = validarTemplate(entrada)
    if (!v.ok) return res.status(400).json({ erro: v.erros.join('; '), erros: v.erros, codigo: 'TEMPLATE_INVALIDO' })
    const t = await TemplateDocumento.create({
      ...v.template, empresa_id: tenantDoReq(req), origem_modelo: origem, versao: 1,
      criado_por: quem(req), atualizado_por: quem(req),
    })
    res.status(201).json({ sucesso: true, template: serializar(t) })
  } catch (e) { res.status(500).json({ erro: e.message }) }
})

router.put('/:id', async (req, res) => {
  if (!idValido(req.params.id)) return res.status(400).json({ erro: 'ID inválido' })
  try {
    const atual = await TemplateDocumento.findOne(doTenant(req, { _id: req.params.id })).lean()
    if (!atual) return res.status(404).json({ erro: 'Template não encontrado' })
    if (atual.arquivado) return res.status(409).json({ erro: 'Template arquivado: restaure antes de editar.', codigo: 'TEMPLATE_ARQUIVADO' })
    // Edição concorrente: quem salva com versão velha não sobrescreve o outro.
    if (req.body?.versao != null && Number(req.body.versao) !== atual.versao) {
      return res.status(409).json({ erro: 'O template foi alterado por outra pessoa. Recarregue antes de salvar.', codigo: 'VERSAO_DESATUALIZADA', versao_atual: atual.versao })
    }
    const v = validarTemplate({ ...req.body, tipo: atual.tipo })
    if (!v.ok) return res.status(400).json({ erro: v.erros.join('; '), erros: v.erros, codigo: 'TEMPLATE_INVALIDO' })
    const anterior = {
      versao: atual.versao, nome: atual.nome, descricao: atual.descricao, titulo: atual.titulo,
      notas_internas: atual.notas_internas, secoes: atual.secoes, valores_padrao: atual.valores_padrao,
      modulo: atual.modulo, atualizado_por: atual.atualizado_por, atualizado_em: atual.updatedAt,
    }
    const r = await TemplateDocumento.findOneAndUpdate(
      doTenant(req, { _id: atual._id, versao: atual.versao }),
      {
        $set: { ...v.template, tipo: atual.tipo, versao: atual.versao + 1, atualizado_por: quem(req) },
        $push: { historico: { $each: [anterior], $slice: -30 } },
      },
      { returnDocument: 'after' },
    )
    if (!r) return res.status(409).json({ erro: 'O template foi alterado por outra pessoa. Recarregue antes de salvar.', codigo: 'VERSAO_DESATUALIZADA' })
    res.json({ sucesso: true, template: serializar(r) })
  } catch (e) { res.status(500).json({ erro: e.message }) }
})

async function marcarArquivado(req, res, arquivado) {
  if (!idValido(req.params.id)) return res.status(400).json({ erro: 'ID inválido' })
  try {
    const r = await TemplateDocumento.findOneAndUpdate(
      doTenant(req, { _id: req.params.id }),
      { $set: { arquivado, arquivado_em: arquivado ? new Date() : null, arquivado_por: arquivado ? quem(req) : null } },
      { returnDocument: 'after' },
    )
    if (!r) return res.status(404).json({ erro: 'Template não encontrado' })
    res.json({ sucesso: true, template: serializar(r) })
  } catch (e) { res.status(500).json({ erro: e.message }) }
}
router.post('/:id/arquivar', (req, res) => marcarArquivado(req, res, true))
router.post('/:id/restaurar', (req, res) => marcarArquivado(req, res, false))

router.delete('/:id', async (req, res) => {
  if (!idValido(req.params.id)) return res.status(400).json({ erro: 'ID inválido' })
  try {
    const t = await TemplateDocumento.findOne(doTenant(req, { _id: req.params.id }), { _id: 1, nome: 1 }).lean()
    if (!t) return res.status(404).json({ erro: 'Template não encontrado' })
    const { DocumentoGerado } = await import('../models/DocumentoGerado.js')
    const usos = await DocumentoGerado.countDocuments({ template_ref: t._id })
    if (usos) {
      return res.status(409).json({ erro: `Já gerou ${usos} documento(s); apagar perderia a origem deles. Use Arquivar.`, codigo: 'TEMPLATE_EM_USO' })
    }
    await TemplateDocumento.deleteOne({ _id: t._id })
    res.json({ sucesso: true })
  } catch (e) { res.status(500).json({ erro: e.message }) }
})

export default router
