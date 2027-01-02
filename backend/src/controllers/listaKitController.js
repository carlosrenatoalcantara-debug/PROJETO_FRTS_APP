/** Rotas da tabela de preços do distribuidor — P1-COT-LISTA-01. Com a chave desligada, não existem (404). */
import multer from 'multer'
import { exigirTenant } from '../dominio/tenancy/index.js'
import { listaKitLigada, respostaKitLigada } from '../services/chavesFv.js'
import { listarRespostas } from '../services/respostaKitService.js'
import * as svc from '../services/listaKitService.js'

const desligado = (res) => res.status(404).json({ codigo: 'RECURSO_DESLIGADO', erro: 'Recurso desligado.' })
const ligada = async (_req, res, next) => ((await listaKitLigada()) ? next() : desligado(res))
const receber = multer({ storage: multer.memoryStorage(), limits: { fileSize: svc.LIMITE_MB * 1024 * 1024, files: 1, fields: 2, parts: 3, fieldSize: 500 } }).single('arquivo')
const umArquivo = (req, res, next) => receber(req, res, (err) => {
  if (!err) return next()
  const grande = err.code === 'LIMIT_FILE_SIZE'
  res.status(grande ? 413 : 400).json({ codigo: grande ? 'ARQUIVO_GRANDE' : 'ENVIO_INVALIDO', erro: grande ? `O arquivo passa de ${svc.LIMITE_MB} MB.` : 'Mande um arquivo por vez.' })
})
const rota = (fn) => async (req, res) => {
  try {
    const c = { empresaId: exigirTenant(req, 'listaKit'), por: req.auth?.email ?? req.auth?.userId ?? null }
    res.json({ sucesso: true, ...(await fn(req, c)) })
  } catch (err) {
    if (err?.name === 'ErroTenantAusente') return res.status(403).json({ erro: err.message })
    if (!err?.status) console.error('❌ Erro na lista de preços:', err?.message)
    res.status(err?.status || 500).json({ codigo: err?.codigo ?? null, erro: err?.status ? err.message : 'Não foi possível concluir. Tente de novo.', ...(err?.erros ? { erros: err.erros } : {}) })
  }
}
const texto = (v) => (typeof v === 'string' ? v : null)

export const listar = [ligada, rota((_req, c) => svc.listarListas(c))]
export const importar = [ligada, umArquivo, rota((req, c) => svc.importarLista({ ...c, distribuidorId: texto(req.body?.distribuidor_id), escopo: texto(req.body?.escopo), buffer: req.file?.buffer }))]
export const previa = [ligada, rota((req, c) => svc.previaDaLista({ ...c, listaId: req.params.lid, mapa: req.body?.abas, validaAte: texto(req.body?.valida_ate) }))]
export const publicar = [ligada, rota(async (req, c) => ({ ...(await svc.publicarLista({ ...c, listaId: req.params.lid, semErros: req.body?.sem_erros === true })), ...(await svc.listarListas(c)) }))]
export const retirar = [ligada, rota(async (req, c) => { await svc.retirarLista({ ...c, listaId: req.params.lid }); return svc.listarListas(c) })]
export const buscar = [ligada, rota((req, c) => svc.kitsParaOProjeto({ ...c, projetoId: req.params.id, filtros: req.query }))]
/** Usar o kit entra pela conferência da resposta: precisa das duas chaves. */
export const usar = [ligada, async (_req, res, next) => ((await respostaKitLigada()) ? next() : desligado(res)), rota(async (req, c) => {
  const projetoId = req.params.id
  const r = await svc.usarKitDaLista({ ...c, projetoId, listaId: req.body?.lista_id, aba: req.body?.aba, linha: req.body?.linha })
  return { ...r, ...(await listarRespostas({ ...c, projetoId })) }
})]
