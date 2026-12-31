/**
 * /api/charge — Forte Charge. Montada com o bloco `charge` (no início só o
 * administrador) e sempre dentro da empresa do token.
 */
import { Router } from 'express'
import multer from 'multer'
import * as S from '../services/chargeService.js'
import { receberArquivos } from '../services/chargeEntrada.js'
import * as D from '../services/chargePasta.js'
import * as E from '../services/chargeEnvio.js'
import * as P from '../services/chargePortalService.js'
import { protegerBloco } from '../middleware/rbacMiddleware.js'
import { renderizarRelatorioCharge } from '../services/chargePdf.js'
import { ErroArquivo } from '../dominio/charge/relatorioPlataforma.js'
import { Empresa } from '../models/Empresa.js'

const router = Router()
const LIMITE_MB = 10
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: LIMITE_MB * 1024 * 1024, files: 2 } })
const variosArquivos = multer({ storage: multer.memoryStorage(), limits: { fileSize: LIMITE_MB * 1024 * 1024, files: 12 } })
const comLimite = (ler) => (req, res, next) => ler(req, res, (err) => {
  if (!err) return next()
  const grande = err.code === 'LIMIT_FILE_SIZE'
  return res.status(grande ? 413 : 400).json({ erro: grande ? `Arquivo maior que ${LIMITE_MB} MB.` : 'Envio inválido.', codigo: 'ENVIO_INVALIDO' })
})
const receber = (campos) => comLimite(upload.fields(campos.map((name) => ({ name, maxCount: 1 }))))
const arquivo = (req, campo) => {
  const f = req.files?.[campo]?.[0]
  if (!f) throw new S.ErroCharge(400, 'FALTA_ARQUIVO', `Envie o arquivo ${campo.toUpperCase()}.`)
  if (campo !== 'csv' && f.buffer.subarray(0, 5).toString('latin1') !== '%PDF-') throw new S.ErroCharge(400, 'NAO_E_PDF', 'O arquivo enviado não é um PDF.')
  return f.buffer
}

const tratar = (fn) => async (req, res) => {
  try { await fn(req, res, req.auth.empresa_id, req.auth.email ?? req.auth.nome ?? String(req.auth.id ?? '')) } catch (e) {
    if (e instanceof S.ErroCharge || e instanceof ErroArquivo) return res.status(e.status).json({ erro: e.message, codigo: e.codigo })
    if (e?.name === 'CastError' || e?.name === 'ValidationError') return res.status(400).json({ erro: 'Dados inválidos.', codigo: 'DADOS_INVALIDOS' })
    if (e?.codigo === 'CIFRA_INDISPONIVEL') return res.status(503).json({ erro: e.message, codigo: e.codigo })
    console.error('[CHARGE]', req.method, e?.name)   // sem a mensagem: pode citar nome ou telefone
    return res.status(500).json({ erro: 'Falha interna no Forte Charge.', codigo: 'CHARGE_ERRO' })
  }
}

router.get('/locais', tratar(async (_q, res, emp) => res.json({ itens: await S.listarLocais(emp) })))
router.post('/locais', tratar(async (req, res, emp) => res.status(201).json(await S.criarLocal(emp, req.body))))
router.put('/locais/:id', tratar(async (req, res, emp) => res.json(await S.atualizarLocal(emp, req.params.id, req.body))))

router.post('/entrada', comLimite(variosArquivos.array('arquivos', 12)), tratar(async (req, res, emp, usuario) => {
  // O multer entrega o nome em latin1.
  const arquivos = (req.files ?? []).map((f) => ({ nome: Buffer.from(f.originalname, 'latin1').toString('utf8'), buffer: f.buffer }))
  res.json(await receberArquivos({ empresa: emp, local_id: req.body?.local_id, arquivos, usuario }))
}))
router.post('/importar', receber(['csv', 'pdf']), tratar(async (req, res, emp, usuario) => {
  res.json(await S.importar({ empresa: emp, csv: arquivo(req, 'csv'), pdf: arquivo(req, 'pdf'), local_id: req.body?.local_id || null, usuario, gravar: req.body?.gravar === 'sim' }))
}))
router.put('/recargas/:id', tratar(async (req, res, emp, usuario) => {
  await S.complementarRecarga(emp, req.params.id, req.body ?? {}, usuario); res.json({ sucesso: true })
}))

router.post('/locais/:id/fatura/ler', receber(['fatura']), tratar(async (req, res, emp) => res.json(await S.lerFatura(emp, req.params.id, arquivo(req, 'fatura')))))
router.put('/locais/:id/fatura', tratar(async (req, res, emp, usuario) => {
  await S.confirmarFatura(emp, req.params.id, req.body, usuario); res.json({ sucesso: true })
}))

// ── Pasta de cada condomínio ──
router.get('/pastas', tratar(async (_q, res, emp) => res.json({ itens: await D.listarPastas(emp) })))
router.post('/locais/:id/documentos', comLimite(upload.single('arquivo')), tratar(async (req, res, emp, usuario) => {
  if (!req.file) throw new S.ErroCharge(400, 'FALTA_ARQUIVO', 'Envie o arquivo.')
  res.status(201).json(await D.guardarDocumento({ empresa: emp, local_id: req.params.id, tipo: req.body?.tipo, referencia: req.body?.referencia || null, nome: Buffer.from(req.file.originalname, 'latin1').toString('utf8'), buffer: req.file.buffer, usuario }))
}))
router.get('/documentos/:id', tratar(async (req, res, emp) => {
  const d = await D.abrirDocumento(emp, req.params.id)
  res.set({ 'Content-Type': d.mime, 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(d.arquivo)}`, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' }).send(d.conteudo)
}))
router.delete('/documentos/:id', tratar(async (req, res, emp) => { await D.excluirDocumento(emp, req.params.id); res.json({ sucesso: true }) }))

router.get('/locais/:id/mes/:mes', tratar(async (req, res, emp) => res.json(await S.montarMes(emp, req.params.id, req.params.mes))))
router.post('/locais/:id/mes/:mes/fechar', tratar(async (req, res, emp, usuario) => {
  res.status(201).json(await S.fecharMes(emp, req.params.id, req.params.mes, req.body ?? {}, usuario))
}))
router.put('/fechamentos/:id/pagamento', tratar(async (req, res, emp, usuario) => {
  await S.registrarPagamento(emp, req.params.id, req.body ?? {}, usuario); res.json({ sucesso: true })
}))

// ── Acesso dos síndicos: dá entrada a gente de fora, então só quem administra o bloco ──
const ADMINISTRA = protegerBloco('charge', { acao: 'administrar' })
router.get('/acessos', ADMINISTRA, tratar(async (_q, res, emp) => res.json({ itens: await P.listarAcessos(emp) })))
router.post('/acessos', ADMINISTRA, tratar(async (req, res, emp, usuario) => res.status(201).set('Cache-Control', 'no-store').json(await P.criarAcesso(emp, req.body, usuario))))
router.put('/acessos/:id', ADMINISTRA, tratar(async (req, res, emp) => res.json(await P.atualizarAcesso(emp, req.params.id, req.body))))
router.post('/acessos/:id/link', ADMINISTRA, tratar(async (req, res, emp) => res.set('Cache-Control', 'no-store').json(await P.gerarLink(emp, req.params.id))))

router.get('/envios', ADMINISTRA, tratar(async (_q, res, emp) => res.json({ itens: await E.listarEnvios(emp) })))
router.put('/locais/:id/envio', ADMINISTRA, tratar(async (req, res, emp, usuario) => { await E.ligarEnvio(emp, req.params.id, req.body?.ativo, usuario); res.json({ sucesso: true }) }))

const tipoPedido = (req) => (req.query.tipo === 'interno' ? 'interno' : 'cliente')
export async function enviarPdf(res, emp, dados, tipo) {
  const empresa = await Empresa.findById(emp).lean()
  const pdf = await renderizarRelatorioCharge(dados, { tipo, emissor: { nome: empresa?.empresa_config?.razaoSocial || empresa?.empresa_config?.nomeFantasia || empresa?.nome || 'Forte Solar', logo: empresa?.branding?.logo ?? null } })
  const nome = `forte-charge-${dados.mes}-${tipo}${dados.previa ? '-previa' : `-rev${dados.revisao}`}.pdf`
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${nome}"`, 'Cache-Control': 'no-store' }).send(pdf)
}
router.get('/fechamentos/:id/pdf', tratar(async (req, res, emp) => enviarPdf(res, emp, await S.dadosDoPdfFechado(emp, req.params.id), tipoPedido(req))))
router.get('/locais/:id/mes/:mes/previa', tratar(async (req, res, emp) => enviarPdf(res, emp, await S.dadosDoPdfPrevia(emp, req.params.id, req.params.mes), tipoPedido(req))))

export default router
