/** Rotas da resposta do distribuidor — P1-COT-RESP-01. Com a chave desligada, não existem (404). */
import multer from 'multer'
import { exigirTenant } from '../dominio/tenancy/index.js'
import { respostaKitLigada } from '../services/chavesFv.js'
import { novoLinkDoKit } from '../services/cotacaoKitService.js'
import * as svc from '../services/respostaKitService.js'
import { arranjoDaOpcao, composicaoDoKit, situacaoDoKit } from '../dominio/cotacao/kitNoProjeto.js'
import { criarOpcaoFV, salvarEtapaProjetoFV } from './projetosFVController.js'

const falha = (res, err) => {
  if (err?.name === 'ErroTenantAusente') return res.status(403).json({ erro: err.message })
  if (!err?.status) console.error('❌ Erro na resposta do distribuidor:', err?.message)
  res.status(err?.status || 500).json({ codigo: err?.codigo ?? null, erro: err?.status ? err.message : 'Não foi possível concluir. Tente de novo.',
    ...(err?.erros ? { erros: err.erros } : {}), ...(err?.confirmar ? { confirmar: err.confirmar } : {}) })
}
const ligada = async (_req, res, next) => ((await respostaKitLigada()) ? next() : res.status(404).json({ codigo: 'RECURSO_DESLIGADO', erro: 'Recurso desligado.' }))

const receber = multer({ storage: multer.memoryStorage(), limits: { fileSize: svc.LIMITE_MB * 1024 * 1024, files: 1, fields: 0, parts: 1 } }).single('arquivo')
const umArquivo = (req, res, next) => receber(req, res, (err) => {
  if (!err) return next()
  const grande = err.code === 'LIMIT_FILE_SIZE'
  res.status(grande ? 413 : 400).json({ codigo: grande ? 'ARQUIVO_GRANDE' : 'ENVIO_INVALIDO', erro: grande ? `O arquivo passa de ${svc.LIMITE_MB} MB. Mande um menor.` : 'Mande um arquivo por vez.' })
})

// ─── Quem está logado ───────────────────────────────────────────────────────
const rota = (fn) => async (req, res) => {
  try {
    const onde = { empresaId: exigirTenant(req, 'respostaKit'), projetoId: req.params.id, por: req.auth?.email ?? req.auth?.userId ?? null }
    res.json({ sucesso: true, ...(await fn(req, { ...onde, ...(req.params.cotacaoId ? { cotacaoId: req.params.cotacaoId } : {}), ...(req.params.rid ? { respostaId: req.params.rid } : {}) })) })
  } catch (err) { falha(res, err) }
}
const comLista = (fn) => rota(async (req, c) => { const r = await fn(req, c); return { ...r, ...(await svc.listarRespostas(c)) } })

export const listar = [ligada, rota((_req, c) => svc.listarRespostas(c))]
export const novoLink = [ligada, rota((_req, c) => novoLinkDoKit(c))]
export const anexar = [ligada, umArquivo, comLista((req, c) => svc.anexarResposta({ ...c, buffer: req.file?.buffer }))]
export const digitar = [ligada, comLista((req, c) => svc.digitarResposta({ ...c, chave: req.body?.chave }))]
export const outroKit = [ligada, comLista((_req, c) => svc.outroKitDoArquivo(c))]
export const conferir = [ligada, comLista((req, c) => svc.conferirResposta({ ...c, dados: req.body?.dados }))]
export const aprovar = [ligada, comLista((req, c) => svc.aprovarResposta({ ...c, dados: req.body?.dados, confirmou: req.body?.confirmou }))]
export const rejeitar = [ligada, comLista((_req, c) => svc.rejeitarResposta(c))]
export const reabrir = [ligada, comLista((_req, c) => svc.reabrirResposta(c))]
export const substituir = [ligada, comLista((req, c) => svc.substituirResposta({ ...c, antigaId: req.body?.antiga_id }))]
export const planilha = [ligada, rota((_req, c) => svc.textoDaPlanilha(c))]

/** Roda um handler que já existe, com as MESMAS regras (congelamento, telhado, grupo), sem repetir nada aqui. */
async function usar(handler, req, { params, body }) {
  const r = { status: 200, corpo: null }
  const res = { status(n) { r.status = n; return res }, json(c) { r.corpo = c; return res }, set() { return res } }
  await handler(Object.create(req, { params: { value: params }, body: { value: body } }), res)
  if (r.status >= 400) throw Object.assign(new Error(r.corpo?.erro ?? r.corpo?.mensagem ?? 'Não foi possível gravar na opção.'), { status: r.status >= 500 ? undefined : r.status, codigo: r.corpo?.codigo })
  return r.corpo
}

/**
 * Proposta aprovada → opção do orçamento. Usa uma opção vazia do cliente ou cria
 * outra; grava os equipamentos reais pelo caminho de sempre e roda o dimensionamento.
 */
export const aplicar = [ligada, comLista(async (req, c) => {
  const a = await svc.reservarAplicacao({ ...c, confirmou: req.body?.confirmou })
  if (a.pronta) return { opcao_id: String(a.r.aplicada.projeto_id) }
  try {
    let projeto = await svc.reservarOpcaoVazia({ ...a, empresaId: c.empresaId })
    if (!projeto) {
      const nova = await usar(criarOpcaoFV, req, { params: { id: String(a.p._id) }, body: {} })
      projeto = await svc.marcarOpcaoDoKit({ projetoId: nova.item._id, empresaId: c.empresaId, kit: a.kit })
    }
    const comp = composicaoDoKit(a.r.dados, a.catalogo)
    const antes = arranjoDaOpcao(projeto)
    const tipos = [...new Set(comp.inversores.map((i) => i.tipo))]
    const topologia = tipos.length === 1 && ['string', 'micro', 'hibrido', 'otimizador'].includes(tipos[0]) ? tipos[0] : a.r.dados.topologia
    const novo = { ...(antes ?? { id: 'principal', rotulo: 'Arranjo principal', tipo: 'principal' }), ...comp, topologia }
    const montar = (arr) => (antes ? projeto.arranjos.map((x) => (x === antes ? arr : x)) : [...(projeto.arranjos ?? []), arr])
    const situacao = situacaoDoKit({ ...projeto, arranjos: montar(novo) }, a.catalogo)
    novo.configuracao_eletrica = { ...(antes?.configuracao_eletrica ?? {}), quantidade_modulos_por_string: null, quantidade_strings_paralelo: null, ...(situacao.strings ?? {}) }
    const params = { id: String(projeto._id) }
    await usar(salvarEtapaProjetoFV, req, { params, body: { etapa: 'arranjos', dados: { lista: montar(novo) } } })
    const [m] = comp.paineis; const [i] = comp.inversores
    const { quantidade: _q, ...inversor } = i
    await usar(salvarEtapaProjetoFV, req, { params, body: { etapa: 'equipamentos', dados: {
      ...(projeto.equipamentos ?? {}), paineis: [{ ...m, quantidade: comp.paineis.reduce((s, x) => s + x.quantidade, 0) }], inversor } } })
    await svc.concluirAplicacao({ ...a, projeto })
    return { opcao_id: params.id, situacao }
  } catch (e) { await svc.soltarAplicacao(a); throw e }
})]

// ─── Distribuidor, sem login ────────────────────────────────────────────────
const publica = (fn) => async (req, res) => { res.set('Cache-Control', 'no-store'); res.set('Referrer-Policy', 'no-referrer'); try { await fn(req, res) } catch (err) { falha(res, err) } }
export const pedidoPublico = [ligada, publica(async (req, res) => res.json({ sucesso: true, pedido: await svc.pedidoPublico(req.params.token) }))]
/** O token é conferido ANTES de aceitar o arquivo: link inválido não faz o servidor receber 10 MB. */
export const responderPublico = [ligada, publica(async (req, res) => { await svc.pedidoPorToken(req.params.token); await new Promise((ok) => { umArquivo(req, res, ok); res.on('finish', ok) })
  if (res.headersSent) return
  await svc.receberArquivo({ cotacao: await svc.pedidoPorToken(req.params.token), buffer: req.file?.buffer, origem: 'link' })
  res.status(201).json({ sucesso: true })   // igual para arquivo novo e repetido
})]
export const arquivoPublico = [ligada, async (req, res) => {
  try {
    const pagina = req.query.pagina === undefined ? null : Number(req.query.pagina)
    const a = await svc.arquivoAssinado(req.params.assinado, { pagina })
    res.set({ 'Content-Type': a.mime, 'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Referrer-Policy': 'no-referrer',
      'Content-Disposition': a.nome ? `attachment; filename="${a.nome}"` : 'inline' })
    res.send(a.dados)
  } catch (err) { falha(res, err) }
}]
