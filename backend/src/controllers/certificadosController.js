import { ErroCertificado, adicionarCertificado, listarCertificados, removerCertificado } from '../services/certificadosEquipamento.js'

const responder = (fn, status = 200) => async (req, res) => {
  try { res.status(status).json({ ok: true, ...(await fn(req)) }) } catch (err) {
    if (err instanceof ErroCertificado) return res.status(err.status).json({ ok: false, codigo: err.codigo, erro: err.message })
    console.error('[certificados]', err?.message)
    return res.status(500).json({ ok: false, codigo: 'ERRO_INTERNO', erro: 'Falha ao gravar o certificado. Tente de novo.' })
  }
}
function lerIds(v) {
  if (Array.isArray(v)) return v
  try { const l = JSON.parse(v || '[]'); return Array.isArray(l) ? l : [] } catch { return [] }
}

export const listar = responder((req) => listarCertificados(req.params.id))
export const adicionar = responder((req) => adicionarCertificado(req.params.id, req.body ?? {}, {
  arquivo: req.file ?? null, outrosIds: lerIds(req.body?.outros_ids), por: req.auth?.email ?? req.auth?.id ?? null,
}), 201)
export const remover = responder((req) => removerCertificado(req.params.id, req.params.certId))
