/**
 * /api/safira — robô que pesquisa fichas de módulos e inversores.
 *
 * Montado com a mesma proteção do catálogo (CATALOGO): GET para todos os
 * perfis; POST (rodar, aprovar, rejeitar) para quem pode editar o catálogo.
 */
import { Router } from 'express'
import { lerCota } from '../services/cotaBuscaGemini.js'
import mongoose from 'mongoose'
import {
  iniciarRodada, rodadaEmAndamento, ultimaRodada, listarPropostas,
  aprovarProposta, rejeitarProposta, escolherModelo, pesquisarModeloDigitado, religarProposta, catalogoDaProposta, ErroSafira, idsDoProjeto, propostasPorFicha,
} from '../services/safiraService.js'
import { uploadDatasheet } from '../middleware/uploadDatasheet.js'
import { unificar, religar, catalogoParaReligar } from '../services/safiraUnificar.js'
import { orfaosComSituacao, fichaParaFaltante } from '../services/safiraFaltantes.js'
import { situacaoDaMedicao, iniciarMedicao, ErroMedicao } from '../services/safiraMedicao.js'
import { lerChave, mudarChave, desfazerAutomatica } from '../services/safiraAutomatico.js'
import { situacaoDistribuidor, iniciarLeituraDistribuidor } from '../services/fichasDistribuidor.js'
import { situacaoEstudo, estudar, mudarConfigEstudo } from '../services/safiraEstudo.js'
import { guardarPdfEnviado } from '../services/fichasPdfPendentes.js'

const router = Router()
const STATUS = { EM_ANDAMENTO: 409, NAO_ENCONTRADA: 404, JA_DECIDIDA: 409, SEM_CAMPOS: 400, NADA_A_APLICAR: 409, EQUIPAMENTO_SUMIU: 410, ID_INVALIDO: 400, MESMO_CADASTRO: 400, TIPOS_DIFERENTES: 422, NAO_SAO_O_MESMO: 422, REFERENCIA_RESTANTE: 409, TIPO_INVALIDO: 400, SEM_ARQUIVO: 400, EXTRACAO_VAZIA: 422, SEM_FABRICANTE: 400, SEM_MODELO: 400, JA_EXISTE: 409, EM_BRANCO: 400, URL_RECUSADA: 400, NAO_E_PDF: 400, NAO_LIBERADO: 409, NADA_A_LER: 409 }
const quem = (req) => req.auth?.email ?? req.auth?.id ?? null

function falha(res, err) {
  if (err instanceof ErroSafira || err instanceof ErroMedicao) return res.status(STATUS[err.codigo] ?? 422).json({ ok: false, codigo: err.codigo, erro: err.message })
  console.error('[safira] erro:', err?.message)
  return res.status(500).json({ ok: false, codigo: 'ERRO_INTERNO', erro: 'Falha na Safira. Tente de novo.' })
}

router.get('/estado', async (_req, res) => {
  try {
    const [andamento, ultima, cota] = await Promise.all([rodadaEmAndamento(), ultimaRodada(), lerCota()])
    res.json({ ok: true, rodando: !!andamento, rodada: andamento ?? ultima ?? null, cota_busca: { usadas: cota.usadas, cota: cota.cota } })
  } catch (err) { falha(res, err) }
})

router.post('/rodar', async (req, res) => {
  try {
    let ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((x) => mongoose.Types.ObjectId.isValid(x)) : null
    // Botão do projeto: a Safira descobre sozinha os equipamentos que ele usa.
    if (req.body?.projeto_id) {
      if (!mongoose.Types.ObjectId.isValid(req.body.projeto_id)) return res.status(400).json({ ok: false, codigo: 'ID_INVALIDO', erro: 'Projeto inválido.' })
      ids = [...new Set([...(ids ?? []), ...(await idsDoProjeto(req.body.projeto_id, req.auth?.empresa_id ?? null))])]
      if (!ids.length) return res.json({ ok: true, rodada: null, alvos: [], ignorados: [], marcas: 0, aviso: 'O projeto não usa equipamento do catálogo.' })
    }
    const r = await iniciarRodada({ gatilho: 'manual', por: quem(req), ids: ids?.length ? ids : null })
    res.status(r.rodada ? 202 : 200).json({ ok: true, ...r })
  } catch (err) { falha(res, err) }
})

router.get('/propostas', async (req, res) => {
  try {
    res.json({ ok: true, propostas: await listarPropostas({ status: req.query.status ?? null, limite: req.query.limite }) })
  } catch (err) { falha(res, err) }
})

router.post('/propostas/:id/aprovar', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ ok: false, codigo: 'ID_INVALIDO', erro: 'ID inválido.' })
    res.json({ ok: true, ...(await aprovarProposta(req.params.id, req.body?.campos, quem(req), { valores: req.body?.valores, identidade: req.body?.identidade, aproximada: req.body?.aproximada === true })) })
  } catch (err) { falha(res, err) }
})

/** Medição de acerto: última, previsão de custo e se a aprovação automática pode ligar. */
router.get('/medicao', async (_req, res) => {
  try {
    const [m, chave] = await Promise.all([situacaoDaMedicao(), lerChave()])
    res.json({ ok: true, ...m, chave })
  } catch (err) { falha(res, err) }
})

/** Lê o gabarito de verdade (pode custar). `amostra: true` lê poucas fichas e prevê o total. */
router.post('/medicao', async (req, res) => {
  try { res.status(202).json({ ok: true, ...(await iniciarMedicao({ amostra: req.body?.amostra !== false, por: quem(req) })) }) } catch (err) { falha(res, err) }
})

/** Liga ou desliga a aprovação automática dos verdes. Ligar exige medição aprovada. */
router.post('/aprovacao-automatica', async (req, res) => {
  try { res.json({ ok: true, chave: await mudarChave(req.body?.ligada, quem(req)) }) } catch (err) { falha(res, err) }
})

/** Estudo por conta própria: gasto do mês, o que conferiu e o que descobriu. */
router.get('/estudo', async (_req, res) => {
  try { res.json({ ok: true, ...(await situacaoEstudo()) }) } catch (err) { falha(res, err) }
})
router.post('/estudo', async (req, res) => {
  try { res.status(202).json({ ok: true, ...(await estudar({ soFila: req.body?.so_fila === true })) }) } catch (err) { falha(res, err) }
})
/** Liga, desliga ou muda o limite de gasto por mês. */
router.post('/estudo/config', async (req, res) => {
  try { res.json({ ok: true, config: await mudarConfigEstudo({ ligado: req.body?.ligado, limite_mes: req.body?.limite_mes }, quem(req)) }) } catch (err) { falha(res, err) }
})

/** Fichas do distribuidor (BelEnergy): o que falta ler e quanto custa. */
router.get('/distribuidor', async (_req, res) => {
  try { res.json({ ok: true, ...(await situacaoDistribuidor()) }) } catch (err) { falha(res, err) }
})

/** Lê a próxima leva (usa a IA paga). Só por pedido de quem está na tela. */
router.post('/distribuidor', async (req, res) => {
  try { res.status(202).json({ ok: true, ...(await iniciarLeituraDistribuidor({ por: quem(req), todas: req.body?.todas === true })) }) } catch (err) { falha(res, err) }
})

router.post('/propostas/:id/desfazer', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ ok: false, codigo: 'ID_INVALIDO', erro: 'ID inválido.' })
    res.json(await desfazerAutomatica(req.params.id, quem(req)))
  } catch (err) { falha(res, err) }
})

/** Equipamento de projeto: o operador digita o modelo certo e a Safira pesquisa na hora. */
router.post('/propostas/:id/pesquisar-modelo', async (req, res) => {
  try { res.json({ ok: true, ...(await pesquisarModeloDigitado(req.params.id, req.body?.modelo)) }) } catch (err) { falha(res, err) }
})

/** Opções do catálogo (mesma marca e potência) para os projetos desta proposta. */
router.get('/propostas/:id/catalogo', async (req, res) => {
  try { res.json({ ok: true, opcoes: await catalogoDaProposta(req.params.id) }) } catch (err) { falha(res, err) }
})

/** Religa os projetos desta proposta a um cadastro do catálogo. */
router.post('/propostas/:id/religar', async (req, res) => {
  try { res.json({ ok: true, ...(await religarProposta(req.params.id, req.body?.para, quem(req))) }) } catch (err) { falha(res, err) }
})

/** O operador diz qual modelo da ficha é o certo (a leitura ficou em dúvida). */
router.post('/propostas/:id/escolher', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ ok: false, codigo: 'ID_INVALIDO', erro: 'ID inválido.' })
    res.json({ ok: true, ...(await escolherModelo(req.params.id, req.body?.modelo)) })
  } catch (err) { falha(res, err) }
})

router.post('/propostas/:id/rejeitar', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ ok: false, codigo: 'ID_INVALIDO', erro: 'ID inválido.' })
    res.json(await rejeitarProposta(req.params.id, quem(req)))
  } catch (err) { falha(res, err) }
})

/**
 * Ficha enviada pelo operador (multipart: pdf, tipo). Lê pelo pipeline do
 * cadastro e devolve as propostas (uma por modelo do PDF). Não grava no catálogo,
 * salvo `so_projetos=true`: módulo usado em projeto e comprovado pela ficha nasce na hora.
 */
router.post('/ficha', uploadDatasheet('pdf', 'PDF da ficha'), async (req, res) => {
  try {
    if (req.file && req.file.mimetype !== 'application/pdf' && !/\.pdf$/i.test(req.file.originalname ?? '')) {
      return res.status(400).json({ ok: false, codigo: 'NAO_PDF', erro: 'Envie a ficha em PDF.' })
    }
    const r = await propostasPorFicha({ buffer: req.file?.buffer, arquivo: req.file?.originalname ?? null, tipo: req.body?.tipo || 'inversor', soProjetos: req.body?.so_projetos === 'true' })
    // O PDF original vai para a fila do OneDrive (o servidor não o guarda no cadastro).
    await guardarPdfEnviado({ buffer: req.file?.buffer, nome: req.file?.originalname ?? null, tipo: req.body?.tipo || 'inversor',
      modelos: (r.propostas ?? []).flatMap((p) => [p.modelo, p.fonte?.modelo_ficha, ...(p.variantes ?? [])]) })
    res.status(201).json({ ok: true, ...r })
  } catch (err) { falha(res, err) }
})

/** Busca no catálogo para religar um órfão escolhido à mão (marca, modelo, potência). */
router.get('/orfaos/catalogo', async (req, res) => {
  try { res.json({ ok: true, opcoes: await catalogoParaReligar({ tipo: req.query?.tipo, q: req.query?.q }) }) } catch (err) { falha(res, err) }
})

/** Placas dos projetos cujo cadastro sumiu, com a sugestão do catálogo (só leitura). */
router.get('/orfaos', async (req, res) => {
  const tipo = req.query?.tipo === 'inversor' ? 'inversor' : 'modulo'
  try { res.json({ ok: true, orfaos: await orfaosComSituacao({ tipo }) }) } catch (err) { falha(res, err) }
})

/** Pesquisa agora os equipamentos de projeto sem cadastro: todos, ou só os `ids`. */
router.post('/orfaos/pesquisar', async (req, res) => {
  try {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String).slice(0, 200) : null
    if (ids && !ids.length) return res.status(400).json({ ok: false, codigo: 'EM_BRANCO', erro: 'Escolha ao menos um equipamento.' })
    const r = await iniciarRodada({ gatilho: 'manual', por: quem(req), faltantes: { tipo: req.body?.tipo === 'inversor' ? 'inversor' : 'modulo', ids } })
    res.status(r.rodada ? 202 : 200).json({ ok: true, ...r })
  } catch (err) { falha(res, err) }
})

/** Ficha (pdf ou url) anexada a um equipamento de projeto sem cadastro. */
router.post('/orfaos/ficha', uploadDatasheet('pdf', 'PDF da ficha'), async (req, res) => {
  try {
    const tipo = req.body?.tipo === 'inversor' ? 'inversor' : 'modulo'
    const r = await fichaParaFaltante({ tipo, id: req.body?.id, buffer: req.file?.buffer ?? null, url: req.body?.url ?? null, arquivo: req.file?.originalname ?? null })
    if (req.file?.buffer) {
      await guardarPdfEnviado({ buffer: req.file.buffer, nome: req.file.originalname ?? null, tipo, modelos: [r.proposta.modelo, r.proposta.fonte?.modelo_ficha, ...(r.proposta.variantes ?? [])] })
    }
    res.status(201).json({ ok: true, ...r })
  } catch (err) { falha(res, err) }
})

/** Religa a placa órfã ao cadastro escolhido. Sem `confirmar: true` só conta. */
router.post('/religar', async (req, res) => {
  try {
    const { de, para, confirmar } = req.body ?? {}
    res.json({ ok: true, ...(await religar({ deId: de, paraId: para, simular: confirmar !== true, por: quem(req) })) })
  } catch (err) { falha(res, err) }
})

/**
 * Unificar dois cadastros do mesmo equipamento. Sem `confirmar: true` só
 * simula (o que seria preenchido, conflitos, quantos projetos serão trocados).
 */
router.post('/unificar', async (req, res) => {
  try {
    const { manter, remover, confirmar } = req.body ?? {}
    res.json({ ok: true, ...(await unificar({ manterId: manter, removerId: remover, simular: confirmar !== true, por: quem(req) })) })
  } catch (err) { falha(res, err) }
})

export default router
