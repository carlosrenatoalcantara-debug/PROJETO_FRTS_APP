import { Router } from 'express'
import {
  obterPropostaPublica,
  obterPropostaFVPublica,
  aceitarPropostaFVPublica,
  obterPdfPropostaFVPublica,
} from '../controllers/projetosFVController.js'
import { limitarPorIp } from '../security/limitePorChave.js'
import * as respostaKit from '../controllers/respostaKitController.js'

/**
 * Rotas PÚBLICAS (sem auth) — S5.
 * Servem apenas leitura de snapshots congelados via token de compartilhamento.
 * Nunca recalculam nada; nunca expõem dados internos (custos/margem/markup).
 */
const router = Router()

router.get('/proposta/:token', obterPropostaPublica)

// Pacote do instalador (envio para campo): leitura só, por token de link — 2026-12-07.
router.get('/campo/:token', async (req, res) => {
  try {
    const { pacotePorToken } = await import('../services/campoService.js')
    res.set('Cache-Control', 'no-store')
    res.json({ sucesso: true, pacote: await pacotePorToken(String(req.params.token ?? '').slice(0, 200)) })
  } catch (err) {
    if (!err?.status) console.error('[campo] pacote:', err?.message)
    res.status(err?.status || 500).json({ codigo: err?.codigo ?? 'ERRO_INTERNO', erro: err?.status ? err.message : 'Falha ao abrir o pacote.' })
  }
})

// Unifilar de campo: inversores/micros da obra e o registro do que o instalador leu
// (número de série, datalogger, senha cifrada). Só números — nenhuma foto chega aqui.
const falhaCampo = (res, err, msg) => {
  if (!err?.status) console.error('[campo] equipamentos:', err?.message)
  res.status(err?.status || 500).json({ codigo: err?.codigo ?? 'ERRO_INTERNO', erro: err?.status ? err.message : msg })
}
router.get('/campo/:token/equipamentos', async (req, res) => {
  try {
    const { equipamentosCampo } = await import('../services/campoService.js')
    res.set('Cache-Control', 'no-store')
    res.json({ sucesso: true, ...(await equipamentosCampo(String(req.params.token ?? '').slice(0, 200))) })
  } catch (err) { falhaCampo(res, err, 'Falha ao carregar os equipamentos.') }
})
router.post('/campo/:token/equipamentos/:ativoId', async (req, res) => {
  try {
    const { registrarEquipamentoCampo } = await import('../services/campoService.js')
    const b = req.body ?? {}
    const dados = {}
    for (const k of ['numero_serie', 'logger_id', 'senha', 'codigo']) if (typeof b[k] === 'string') dados[k] = b[k]
    res.json({ sucesso: true, ...(await registrarEquipamentoCampo(String(req.params.token ?? '').slice(0, 200), req.params.ativoId, dados)) })
  } catch (err) { falhaCampo(res, err, 'Falha ao gravar. Tente de novo.') }
})

// Modelo da etiqueta × modelo do projeto: diferença avisa a engenharia — 2027-01-01.
router.post('/campo/:token/equipamentos/:ativoId/modelo', async (req, res) => {
  try {
    const { conferirModeloCampo } = await import('../services/campoService.js')
    const { confere, modelo_etiqueta, codigo } = req.body ?? {}
    res.json({ sucesso: true, ...(await conferirModeloCampo(String(req.params.token ?? '').slice(0, 200), req.params.ativoId, { confere, modelo_etiqueta, codigo })) })
  } catch (err) { falhaCampo(res, err, 'Falha ao gravar. Tente de novo.') }
})

// Lista de material da obra: o instalador ajusta (texto) e fecha — 2026-12-08.
router.put('/campo/:token/lista', async (req, res) => {
  try {
    const { salvarListaObraCampo } = await import('../services/campoService.js')
    res.json({ sucesso: true, ...(await salvarListaObraCampo(String(req.params.token ?? '').slice(0, 200), req.body?.itens)) })
  } catch (err) { falhaCampo(res, err, 'Falha ao gravar a lista. Tente de novo.') }
})
router.post('/campo/:token/lista/fechar', async (req, res) => {
  try {
    const { fecharListaObraCampo } = await import('../services/campoService.js')
    res.json({ sucesso: true, ...(await fecharListaObraCampo(String(req.params.token ?? '').slice(0, 200))) })
  } catch (err) { falhaCampo(res, err, 'Falha ao fechar a lista. Tente de novo.') }
})

// Cotação de material: o fornecedor preenche os preços (sem login) — 2026-12-08.
router.get('/cotacao/:token', async (req, res) => {
  try {
    const { cotacaoPorToken } = await import('../services/cotacaoMaterialService.js')
    res.set('Cache-Control', 'no-store')
    res.json({ sucesso: true, cotacao: await cotacaoPorToken(req.params.token) })
  } catch (err) { falhaCampo(res, err, 'Falha ao abrir a cotação.') }
})
router.put('/cotacao/:token', async (req, res) => {
  try {
    const { responderCotacao } = await import('../services/cotacaoMaterialService.js')
    res.json({ sucesso: true, cotacao: await responderCotacao(req.params.token, req.body ?? {}) })
  } catch (err) { falhaCampo(res, err, 'Falha ao gravar a cotação. Tente de novo.') }
})

// Pedido de kit: o distribuidor vê o pedido e manda o orçamento, sem login — P1-COT-RESP-01.
// Abrir não muda nada. Enviar tem limite próprio, mais baixo que o da rota pública.
router.get('/kit/:token', ...respostaKit.pedidoPublico)
router.post('/kit/:token/arquivo', limitarPorIp({ max: 20, janelaMs: 10 * 60 * 1000 }), ...respostaKit.responderPublico)
// Arquivo recebido, por endereço assinado que vence em minutos (a tela logada é quem o gera).
router.get('/arquivo-kit/:assinado', ...respostaKit.arquivoPublico)

/**
 * FV-UX-035 — proposta do fluxo canônico: um link por GRUPO, com todas as
 * opções, e o aceite do cliente na própria página. Rota IRMÃ da de cima, não
 * substituta: aquela continua servindo os compartilhamentos do wizard legado.
 *
 * O aceite aqui grava, mas passa pelo MESMO domínio do aceite interno — a
 * escrita sem autenticação é deliberada e limitada a escolher uma opção da
 * proposta que o próprio token identifica.
 */
router.get('/proposta-fv/:token', obterPropostaFVPublica)
router.post('/proposta-fv/:token/aceitar', aceitarPropostaFVPublica)
// 2026-12-01 — PDF do que foi enviado (completo ou só a opção), com o termo de aceite.
router.get('/proposta-fv/:token/pdf', obterPdfPropostaFVPublica)

export default router
