import { Router } from 'express'
import { valorCampo } from '@fortesolar/fv-shared/inversores/dicionario'
import { aplicarEscopo } from '../dominio/tenancy/index.js'   // Fase 0.5 — M-4
import mongoose from 'mongoose'
import {
  gerarMemorial,
  gerarCarta,
  obterDadosART,
  obterChecklist,
  atualizarChecklist,
  atualizarStatusHomologacao,
  obterStatusHomologacao,
  testarFreezimento,
  // FV-UX-040: o MESMO guard usado pelos endpoints do controller. Estas duas
  // rotas moram aqui e escaparam da FV-UX-034.
  _exigirGateHomologacao,
} from '../controllers/homologacaoController.js'
import { ProjetoFV } from '../models/ProjetoFV.js'
import { UnidadeBeneficiaria } from '../models/UnidadeBeneficiaria.js'
import { Equipamento } from '../models/Equipamento.js'
import { AuditLog } from '../models/AuditLog.js'
import {
  gerarChecklist, validarDocumentos, montarPacoteDocumental, STATUS_HOMOLOGACAO,
} from '../utils/homologacao/homologacaoAssistida.js'
import { obterRegras, CONCESSIONARIAS_COM_REGRAS } from '../utils/homologacao/concessionariaProvider.js'
import { Cliente } from '../models/Cliente.js'
import { EmpresaConfig } from '../models/EmpresaConfig.js'
import {
  montarFolha, validarDadosFolha, formatarDocumento, MOTIVOS, MODALIDADES, RAMAL_TIPOS, RAMAL_ISOLACOES, PROTECAO_TIPOS,
} from '../dominio/homologacao/folhaHomologacao.js'
import { composicaoDoProjeto, composicaoSeparada } from '../services/arranjosService.js'
import { CATEGORIAS_COSERN } from '../dominio/homologacao/padraoEntradaCosern.js'
import { arranjoDaOpcao } from '../dominio/proposta/arranjoDaOpcao.js'
import { ipDoCliente } from '../security/ipDoCliente.js'
import { planoPastaCliente } from '../dominio/homologacao/pastaCliente.js'
import { validarEnvio, montarMensagem } from '../dominio/formalizacao/envioDocumentos.js'
import { enviarEmail } from '../services/mailService.js'

const router = Router({ mergeParams: true })

// ── helpers ────────────────────────────────────────────────────────────────
async function _carregarProjeto(projetoId, req) {
  if (!mongoose.Types.ObjectId.isValid(projetoId)) return null
  const projeto = await ProjetoFV.findOne(aplicarEscopo({ _id: projetoId }, req, { contexto: 'homolog' })).lean()
  if (!projeto) return null
  // Equipamentos referenciados (paineis + inversores)
  const ids = []
  for (const e of (projeto?.equipamentos?.paineis || [])) if (e?._id || e?.equipamento_id) ids.push(e._id || e.equipamento_id)
  if (projeto?.equipamentos?.inversor?._id) ids.push(projeto.equipamentos.inversor._id)
  if (projeto?.equipamentos?.inversor?.equipamento_id) ids.push(projeto.equipamentos.inversor.equipamento_id)
  const equipamentos = ids.length
    ? await Equipamento.find({ _id: { $in: ids } }).lean()
    : []
  const beneficiarias = await UnidadeBeneficiaria.find(aplicarEscopo({ projetoId }, req, { contexto: 'homolog.benef' })).lean().catch(() => [])
  return { projeto, equipamentos, beneficiarias }
}

async function _auditar(req, acao, projetoId, detalhe = null) {
  try {
    if (mongoose.connection.readyState !== 1) return
    await AuditLog.create({
      timestamp: new Date(), usuario: req.auth?.id || req.auth?.email || 'anonymous',
      perfil: req.auth?.perfil || null, empresa: req.auth?.empresa_id || null,
      modulo: 'homologacao', acao, metodo: 'EVENT',
      path: `projeto:${projetoId}${detalhe ? ' ' + String(detalhe).slice(0, 240) : ''}`,
      status: 200,
      ip: ipDoCliente(req),
    })
  } catch { /* silencioso */ }
}

// ─── 2026-12-05 · Folha de homologação (Formalização) ────────────────────
// Campos na ordem do portal, cada um com origem; o que falta aparece.
// Não passa pelo Gate: homologação corre a partir do aceite (decisão 05/12).
/** Potência CA da INSTALAÇÃO (existente + novo): é o que a concessionária avalia. */
function _potenciaCa(projeto) {
  try {
    const t = composicaoSeparada(projeto)
    if (!t.existente) return arranjoDaOpcao(projeto).potencia_ca_kw
    let ca = 0
    for (const i of t.total.inversores) {
      const kw = Number(i.potencia_kw)
      if (!Number.isFinite(kw)) return null
      ca += kw * (Number(i.quantidade) || 1)
    }
    return ca > 0 ? Number(ca.toFixed(3)) : null
  } catch { return null }
}

/**
 * Área dos módulos (m²) pelas dimensões do cadastro ("2279x1134x30 mm").
 * `null` se algum modelo não tiver dimensão: não estima.
 */
/** Área média por módulo (m²) quando o cadastro não tem a dimensão (regra da empresa, 14/12/2026). */
export const AREA_MEDIA_MODULO_M2 = 3

async function _areaModulos(modulos) {
  if (!modulos.length) return { area: null, semDimensao: [] }
  // Casa pelo id; sem id (digitado à mão), pelo fabricante + modelo do catálogo.
  const porId = modulos.map((m) => m.equipamento_id).filter((x) => x && mongoose.Types.ObjectId.isValid(x))
  const docs = new Map((porId.length ? await Equipamento.find({ _id: { $in: porId } }, { especificacoes: 1, ficha_fabricante: 1 }).lean() : []).map((d) => [String(d._id), d]))
  const esc = (t) => String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  for (const m of modulos) {
    if (docs.has(String(m.equipamento_id)) || !m.modelo) continue
    const d = await Equipamento.findOne({ tipo: 'modulo', modelo: new RegExp(`^${esc(String(m.modelo).trim())}$`, 'i') }, { especificacoes: 1, ficha_fabricante: 1 }).lean()
    if (d) docs.set(String(m.equipamento_id ?? m.modelo), d)
  }
  let total = 0
  const semDimensao = []
  for (const m of modulos) {
    const d = docs.get(String(m.equipamento_id)) ?? docs.get(String(m.modelo))
    const esp = d?.especificacoes ?? {}
    const txt = String(esp.dimensoes ?? d?.ficha_fabricante?.especificacoes?.dimensoes ?? '')
    const x = txt.match(/(\d{3,4})\s*[x×*]\s*(\d{3,4})/i)
    // Cadastros que guardam comprimento e largura em campos separados (mm).
    const c = Number(esp.comprimento_mm ?? esp.altura_mm), l = Number(esp.largura_mm)
    const dim = x ? [Number(x[1]), Number(x[2])] : (c > 0 && l > 0 ? [c, l] : null)
    const qtd = Number(m.quantidade)
    if (!Number.isFinite(qtd) || qtd <= 0) return { area: null, semDimensao: [] }
    if (!dim) { semDimensao.push([m.marca, m.modelo].filter(Boolean).join(' ') || 'módulo'); total += AREA_MEDIA_MODULO_M2 * qtd; continue }
    total += (dim[0] / 1000) * (dim[1] / 1000) * qtd
  }
  // Sem dimensão no cadastro: área média por módulo; a folha diz quais modelos foram estimados.
  return { area: Math.round(total * 10) / 10, semDimensao }
}

async function _folha(req) {
  const dados = await _carregarProjeto(req.params.projetoId, req)
  if (!dados) return null
  const { projeto, beneficiarias } = dados
  const [cliente, empresa] = await Promise.all([
    projeto.clienteId && mongoose.Types.ObjectId.isValid(projeto.clienteId)
      ? Cliente.findOne(aplicarEscopo({ _id: projeto.clienteId }, req, { contexto: 'homolog.cliente' })).lean()
      : null,
    EmpresaConfig.findOne({ chave: 'default' }, { empresa_config: 1 }).lean(),
  ])
  const folha = projeto.homologacao?.folha ?? {}
  const separada = (() => { try { return composicaoSeparada(projeto) } catch { return null } })()
  // Equipamentos: o NOVO (esta solicitação) e, numa ampliação, o EXISTENTE à parte.
  const composicao = separada?.novo ?? null
  const composicaoExistente = separada?.existente ?? null
  const { area: areaModulosM2, semDimensao: modulosSemDimensao } = await _areaModulos([...(composicaoExistente?.modulos ?? []).filter((m) => m.situacao !== 'desinstalado'), ...(composicao?.modulos ?? [])])
  // Cadastro dos inversores: corrente CC por MPPT e corrente CA de saída.
  const idsInv = (composicao?.inversores ?? []).map((i) => i.equipamento_id).filter((x) => x && mongoose.Types.ObjectId.isValid(x))
  const catalogoInversores = {}
  const inversoresDocs = {}
  if (idsInv.length) {
    for (const eq of await Equipamento.find({ _id: { $in: idsInv } }).lean()) {
      inversoresDocs[String(eq._id)] = eq
      // Só `especificacoes` (fonte única), pelo mesmo dicionário do unifilar.
      const esp = eq.especificacoes ?? {}
      const n = (x) => { const y = Number(x); return x !== null && x !== undefined && x !== '' && Number.isFinite(y) && y > 0 ? y : null }
      catalogoInversores[String(eq._id)] = {
        corrente_max_por_mppt: n(valorCampo(esp, 'corrente_max_por_mppt')) ?? n(esp.corrente_max_entrada_dc_a),
        corrente_ac_saida: n(valorCampo(esp, 'corrente_ac_saida')),
      }
    }
  }
  // Proteção CA: a MESMA do unifilar do projeto (saída do inversor, ou soma dos
  // micros da fase mais carregada, + 5 % → disjuntor padrão). Best-effort.
  let protecaoCa = null
  let protecaoCc = null
  let circuitoCA = null
  try {
    const refMod = projeto?.equipamentos?.paineis?.[0]?.equipamento_id
    const moduloCatalogo = refMod && mongoose.Types.ObjectId.isValid(refMod) ? await Equipamento.findById(refMod).lean() : null
    const { gerarUnifilarDoProjeto } = await import('../dominio/unifilar/index.js')
    const { carregarOtimizadoresDoProjeto } = await import('../dominio/unifilar/carregarCatalogo.js')
    const otimizadoresCatalogo = await carregarOtimizadoresDoProjeto(projeto)
    const u = gerarUnifilarDoProjeto(projeto, { moduloCatalogo, inversoresCatalogo: inversoresDocs, otimizadoresCatalogo })
    const e = u?.especificacoes
    const disj = Number(e?.disjuntor_ac_a)
    if (Number.isFinite(disj) && disj > 0) protecaoCa = { disjuntor_a: disj, corrente_a: Number(e?.corrente_ac_a) || null }
    protecaoCc = { tipo: e?.protecao_cc ?? null, fusivel_a: Number(e?.fusivel_string_a) || null }
    // Distância e queda CA do unifilar (2026-12-15): vão ao memorial descritivo.
    circuitoCA = { cabo_mm2: e?.cabo_ac_mm2 ?? null, queda: e?.queda_ca ?? null }
  } catch { /* sem unifilar: a folha sugere pela corrente do inversor */ }
  // Placas e inversores desta solicitação com ficha de modelo parecido: não dá para homologar assim.
  const idsSolicitacao = [...(composicao?.modulos ?? []), ...(composicao?.inversores ?? [])].map((i) => i.equipamento_id).filter((x) => x && mongoose.Types.ObjectId.isValid(x))
  const equipamentosCatalogo = idsSolicitacao.length
    ? await Equipamento.find({ _id: { $in: idsSolicitacao }, ficha_aproximada: { $ne: null } }, { fabricante: 1, modelo: 1, ficha_aproximada: 1 }).lean() : []
  const montada = montarFolha({ equipamentosCatalogo, projeto, cliente, empresa, beneficiarias, dados: folha.dados ?? {}, potenciaCaKw: _potenciaCa(projeto),
    composicao, composicaoExistente, catalogoInversores, protecaoCa, protecaoCc, areaModulosM2, modulosSemDimensao })
  // Pedido ao comercial atendido quando o bloqueio some (o comercial completou o cadastro).
  let pedido = folha.pedido_comercial ?? null
  if (pedido && !pedido.atendido_em && !montada.bloqueios.some((b) => pedido.codigos?.includes(b.codigo))) {
    pedido = { ...pedido, atendido_em: new Date() }
    await ProjetoFV.updateOne({ _id: projeto._id }, { $set: { 'homologacao.folha.pedido_comercial.atendido_em': pedido.atendido_em } })
  }
  return {
    // Contexto interno (memorial descritivo); a rota da folha não o devolve.
    _ctx: { projeto, composicao, composicaoExistente, cliente, circuitoCA },
    pedido_comercial: pedido,
    sucesso: true,
    ...montada,
    categorias_padrao: CATEGORIAS_COSERN.map((c) => ({ chave: c.chave,
      rotulo: `${c.chave} — ${c.fases === 1 ? 'monofásico' : 'trifásico'} ${c.tensao} V, disjuntor ${c.disjuntor_a} A, até ${c.carga_max_kw} kW` })),
    motivos: MOTIVOS, modalidades: MODALIDADES, ramal_tipos: RAMAL_TIPOS, ramal_isolacoes: RAMAL_ISOLACOES, protecao_tipos: PROTECAO_TIPOS,
    atualizado_em: folha.atualizado_em ?? null, atualizado_por: folha.atualizado_por ?? null,
  }
}

router.get('/folha', async (req, res) => {
  try {
    if (mongoose.connection.readyState !== 1) return res.status(503).json({ erro: 'DB_OFFLINE' })
    const r = await _folha(req)
    if (!r) return res.status(404).json({ erro: 'Projeto não encontrado' })
    const { _ctx, ...folha } = r
    res.json(folha)
  } catch (err) {
    if (err?.name === 'ErroTenantAusente') return res.status(403).json({ erro: err.message })
    res.status(500).json({ erro: err.message })
  }
})

/**
 * Plano de pastas do cliente no OneDrive (só os nomes; o navegador cria, com confirmação do operador).
 * O ano é o do INÍCIO do projeto (createdAt): projeto de 2026 fica em 2026 mesmo que ligue em 2027.
 */
async function _planoPasta(req) {
  const r = await _folha(req)
  if (!r) return null
  const campo = (bloco, chave) => r.blocos?.find((b) => b.chave === bloco)?.campos?.find((c) => c.chave === chave)?.valor ?? null
  const projeto = r._ctx?.projeto
  const h = projeto?.homologacao ?? {}
  const inicio = projeto?.createdAt ? new Date(projeto.createdAt) : null
  return {
    projeto,
    cliente: r._ctx?.cliente ?? null,
    plano: planoPastaCliente({
      // Sem motivo escolhido a folha não traz o bloco do titular: cai no cadastro do cliente.
      nome: campo('titular', 'titular') ?? r._ctx?.cliente?.nome ?? null,
      documento: campo('identificacao', 'documento'),
      projeto: projeto?.nome ?? null,
      motivo: h.folha?.motivo ?? null,
      protocolo: h.numero_protocolo ?? null,
      ano: inicio && !Number.isNaN(inicio.getTime()) ? inicio.getUTCFullYear() : new Date().getFullYear(),
    }),
  }
}

router.get('/pasta', async (req, res) => {
  try {
    if (mongoose.connection.readyState !== 1) return res.status(503).json({ erro: 'DB_OFFLINE' })
    const r = await _planoPasta(req)
    if (!r) return res.status(404).json({ erro: 'Projeto não encontrado' })
    // `gravado`: caminho já guardado no projeto (vale sobre o plano, que muda se o nome mudar).
    const g = r.projeto?.documentacao_externa?.pasta_principal ?? null
    const cli = r.cliente
    res.json({ ...r.plano, gravado: g && !/^https?:/i.test(g) ? g : null, link_existente: !!(g && /^https?:/i.test(g)),
      contato: { email: cli?.email ?? null, telefone: cli?.telefone ?? cli?.whatsapp ?? null, nome: cli?.nome ?? null } })
  } catch (err) {
    if (err?.name === 'ErroTenantAusente') return res.status(403).json({ erro: err.message })
    res.status(500).json({ erro: err.message })
  }
})

/**
 * Grava o caminho da pasta do PROJETO (ano/cliente/projeto) em `documentacao_externa.pasta_principal` (o servidor
 * calcula; o navegador não manda caminho). Chamado quando a pasta é criada, no acordo aprovado.
 * Já gravado: não muda (o caminho não "anda" se o nome do titular mudar depois).
 */
router.put('/pasta', async (req, res) => {
  try {
    if (mongoose.connection.readyState !== 1) return res.status(503).json({ erro: 'DB_OFFLINE' })
    const r = await _planoPasta(req)
    if (!r) return res.status(404).json({ erro: 'Projeto não encontrado' })
    if (!r.plano.ok) return res.status(400).json({ erro: `Faltam dados para a pasta: ${r.plano.faltando.join(', ')}`, codigo: 'PASTA_DADOS_FALTANDO', faltando: r.plano.faltando })
    const atual = r.projeto?.documentacao_externa?.pasta_principal ?? null
    // Link antigo em pasta_principal: nunca sobrescreve (o operador decide o que fazer com ele).
    if (atual && /^https?:/i.test(atual)) return res.status(409).json({ erro: 'A pasta principal do projeto já guarda um link. Remova-o em Documentos externos para gravar o caminho.', codigo: 'PASTA_PRINCIPAL_TEM_LINK' })
    if (atual) return res.json({ ...r.plano, gravado: atual, ja_gravado: true })
    // Dois projetos do mesmo cliente/ano com o mesmo nome não podem dividir a pasta.
    let caminho = r.plano.caminho_projeto
    const outro = await ProjetoFV.exists(aplicarEscopo({ _id: { $ne: req.params.projetoId }, 'documentacao_externa.pasta_principal': caminho }, req, { contexto: 'homolog.pasta.dup' }))
    if (outro) caminho = `${caminho} (${String(req.params.projetoId).slice(-4)})`
    await ProjetoFV.updateOne(aplicarEscopo({ _id: req.params.projetoId }, req, { contexto: 'homolog.pasta' }),
      { $set: { 'documentacao_externa.pasta_principal': caminho } })
    _auditar(req, 'PASTA_CLIENTE_REGISTRADA', req.params.projetoId, caminho)
    res.json({ ...r.plano, gravado: caminho, ja_gravado: false })
  } catch (err) {
    if (err?.name === 'ErroTenantAusente') return res.status(403).json({ erro: err.message })
    res.status(500).json({ erro: err.message })
  }
})

/**
 * Envia por e-mail os documentos escolhidos pelo operador na pasta do projeto. O servidor não guarda
 * os arquivos: repassa ao ZeptoMail e esquece. Só e-mail; WhatsApp é um aviso curto feito pelo operador.
 */
router.post('/documentos/enviar', async (req, res) => {
  try {
    if (mongoose.connection.readyState !== 1) return res.status(503).json({ erro: 'DB_OFFLINE' })
    const v = validarEnvio({ para: req.body?.para, arquivos: req.body?.arquivos })
    if (!v.ok) return res.status(400).json({ erro: v.erros.join(' '), codigo: 'ENVIO_INVALIDO', erros: v.erros })
    const r = await _folha(req)
    if (!r) return res.status(404).json({ erro: 'Projeto não encontrado' })
    const empresa = await EmpresaConfig.findOne({ chave: 'default' }, { empresa_config: 1 }).lean()
    const ec = empresa?.empresa_config ?? {}
    const empresaNome = ec.nomeFantasia || ec.razaoSocial || 'Forte Solar'
    const m = montarMensagem({ clienteNome: r._ctx?.cliente?.nome ?? null, projetoNome: r._ctx?.projeto?.nome ?? null, empresaNome,
      mensagem: typeof req.body?.mensagem === 'string' ? req.body.mensagem.slice(0, 2000) : null, nomes: v.anexos.map((a) => a.nome) })
    const out = await enviarEmail({ to: v.para, subject: m.assunto, html: m.html, text: m.text, replyTo: ec.email || null, anexos: v.anexos })
    if (!out.enviado) return res.status(502).json({ erro: out.motivo || 'O e-mail não foi enviado.', codigo: 'EMAIL_NAO_ENVIADO' })
    // Auditoria: só nomes e destino, nunca o conteúdo.
    _auditar(req, 'DOCUMENTOS_ENVIADOS_EMAIL', req.params.projetoId, `${v.para} · ${v.anexos.map((a) => a.nome).join(', ')}`)
    res.json({ sucesso: true, enviado: true, arquivos: v.anexos.length })
  } catch (err) {
    if (err?.name === 'ErroTenantAusente') return res.status(403).json({ erro: err.message })
    res.status(502).json({ erro: `Falha ao enviar: ${err.message}`, codigo: 'EMAIL_FALHOU' })
  }
})

/**
 * Memorial descritivo de GD no modelo da Cosern, preenchido com a folha (07/12).
 * Exportado: o pacote do instalador (link de campo) usa o mesmo, com um `req`
 * sintético que só carrega o tenant do envio.
 */
export async function memorialDescritivoDoProjeto(req) {
  const r = await _folha(req)
  if (!r) return null
  const { _ctx, ...folha } = r
  const { _rtDosDocumentos } = await import('../controllers/homologacaoController.js')
  const { registroDoRT } = await import('@fortesolar/fv-shared/projeto/responsabilidade-tecnica')
  const rt = await _rtDosDocumentos(_ctx.projeto).catch(() => null)
  const { montarMemorialCosern } = await import('../dominio/homologacao/memorialDescritivoCosern.js')
  return montarMemorialCosern({ folha, composicao: _ctx.composicao, composicaoExistente: _ctx.composicaoExistente,
    protocolo: _ctx.projeto?.homologacao?.numero_protocolo ?? null,
    circuitoCA: _ctx.circuitoCA ?? null,
    rt: rt?.nome ? { nome: rt.nome, registro: registroDoRT(rt) || null } : null })
}

router.get('/memorial-descritivo', async (req, res) => {
  try {
    if (mongoose.connection.readyState !== 1) return res.status(503).json({ erro: 'DB_OFFLINE' })
    const memorial = await memorialDescritivoDoProjeto(req)
    if (!memorial) return res.status(404).json({ erro: 'Projeto não encontrado' })
    res.json({ sucesso: true, memorial })
  } catch (err) {
    if (err?.name === 'ErroTenantAusente') return res.status(403).json({ erro: err.message })
    res.status(500).json({ erro: err.message })
  }
})

// PUT { dados: { campo: valor|null } } — mescla com o que já está gravado.
/**
 * Garante `homologacao.folha` como objeto antes de gravar dentro dele por
 * dot-notation. Projeto novo nasce com `folha: null` (default do schema), e o
 * Mongo recusa "Cannot create field ... in element {folha: null}".
 */
async function garantirFolha(filtro) {
  await ProjetoFV.updateOne({ ...filtro, homologacao: null }, { $set: { homologacao: { folha: {} } } })
  await ProjetoFV.updateOne({ ...filtro, 'homologacao.folha': null }, { $set: { 'homologacao.folha': {} } })
}

router.put('/folha', async (req, res) => {
  try {
    if (mongoose.connection.readyState !== 1) return res.status(503).json({ erro: 'DB_OFFLINE' })
    const v = validarDadosFolha(req.body?.dados)
    if (!v.ok) return res.status(400).json({ erro: v.erros.join('; '), codigo: 'FOLHA_INVALIDA', erros: v.erros })
    if (!mongoose.Types.ObjectId.isValid(req.params.projetoId)) return res.status(404).json({ erro: 'Projeto não encontrado' })
    const filtro = aplicarEscopo({ _id: req.params.projetoId }, req, { contexto: 'homolog.folha' })
    const atual = await ProjetoFV.findOne(filtro, { 'homologacao.folha': 1, governanca: 1, empresa_id: 1, fatura_extracao: 1 }).lean()
    if (!atual) return res.status(404).json({ erro: 'Projeto não encontrado' })
    const dados = { ...(atual.homologacao?.folha?.dados ?? {}) }
    for (const [k, x] of Object.entries(v.dados)) { if (x === null) delete dados[k]; else dados[k] = x }
    // UC: fonte única no PROJETO (2026-12-22). Digitada aqui, grava na conta do projeto e sai da
    // folha — senão a folha guardava uma cópia que escondia as correções feitas depois no Projeto.
    // Projeto congelado (contrato assinado) não muda: a UC fica só na folha, como antes.
    let ucNoProjeto = null
    if (typeof v.dados.uc_codigo === 'string' && v.dados.uc_codigo) {
      const { resolverCongelamento } = await import('../dominio/congelamento/resolverCongelamento.js')
      const cong = await resolverCongelamento({ _id: atual._id, empresa_id: atual.empresa_id, governanca: atual.governanca }).catch(() => ({ congelado: true }))
      if (!cong.congelado) { ucNoProjeto = v.dados.uc_codigo; delete dados.uc_codigo }
    }
    // Projeto novo nasce com `homologacao: { folha: null }` (ou sem homologacao):
    // dot-notation dentro de null dá "Cannot create field ... in element {folha: null}".
    // Grava o subdocumento inteiro, sobre o que já existe.
    const folhaAtual = atual.homologacao?.folha && typeof atual.homologacao.folha === 'object' ? atual.homologacao.folha : {}
    const folha = { ...folhaAtual, dados, atualizado_em: new Date(),
      atualizado_por: req.auth?.nome || req.auth?.email || req.auth?.id || null }
    const temHomologacao = atual.homologacao && typeof atual.homologacao === 'object'
    await ProjetoFV.updateOne(filtro, { $set: {
      ...(temHomologacao ? { 'homologacao.folha': folha } : { homologacao: { folha } }),
      // `fatura_extracao: null` em projeto antigo: dot-notation dentro de null falha.
      ...(ucNoProjeto ? (atual.fatura_extracao && typeof atual.fatura_extracao === 'object'
        ? { 'fatura_extracao.numero_cliente': ucNoProjeto } : { fatura_extracao: { numero_cliente: ucNoProjeto } }) : {}),
    } })
    // CPF/CNPJ digitado aqui completa o cadastro do cliente (só se estiver vazio).
    if (v.dados.documento) {
      const proj = await ProjetoFV.findOne(filtro, { clienteId: 1 }).lean()
      if (proj?.clienteId && mongoose.Types.ObjectId.isValid(proj.clienteId)) {
        await Cliente.updateOne(aplicarEscopo({ _id: proj.clienteId, $or: [{ cpf_cnpj: '' }, { cpf_cnpj: null }, { cpf_cnpj: { $exists: false } }] },
          req, { contexto: 'homolog.cliente.doc' }),
        { $set: { cpf_cnpj: formatarDocumento(v.dados.documento), tipo: v.dados.documento.length === 14 ? 'Pessoa Jurídica' : 'Pessoa Física' } })
      }
    }
    _auditar(req, 'FOLHA_ATUALIZADA', req.params.projetoId, Object.keys(v.dados).join(','))
    res.json(await _folha(req))
  } catch (err) {
    if (err?.name === 'ErroTenantAusente') return res.status(403).json({ erro: err.message })
    res.status(500).json({ erro: err.message })
  }
})

// POST /folha/pedido-comercial — a Alice pede ao comercial o que bloqueia a
// homologação (CPF/CNPJ, ligação bifásica). Vira alerta até ser atendido.
router.post('/folha/pedido-comercial', async (req, res) => {
  try {
    if (mongoose.connection.readyState !== 1) return res.status(503).json({ erro: 'DB_OFFLINE' })
    const r = await _folha(req)
    if (!r) return res.status(404).json({ erro: 'Projeto não encontrado' })
    if (!r.bloqueios.length) return res.status(409).json({ erro: 'Nada bloqueia a homologação.', codigo: 'SEM_BLOQUEIO' })
    const observacao = typeof req.body?.observacao === 'string' ? req.body.observacao.trim().slice(0, 500) || null : null
    const pedido = {
      codigos: r.bloqueios.map((b) => b.codigo), textos: r.bloqueios.map((b) => b.texto), observacao,
      em: new Date(), por: req.auth?.nome || req.auth?.email || req.auth?.id || null, atendido_em: null,
    }
    const filtroPedido = aplicarEscopo({ _id: req.params.projetoId }, req, { contexto: 'homolog.pedido' })
    await garantirFolha(filtroPedido)
    await ProjetoFV.updateOne(filtroPedido, { $set: { 'homologacao.folha.pedido_comercial': pedido } })
    _auditar(req, 'PEDIDO_COMERCIAL', req.params.projetoId, pedido.codigos.join(','))
    res.json(await _folha(req))
  } catch (err) {
    if (err?.name === 'ErroTenantAusente') return res.status(403).json({ erro: err.message })
    res.status(500).json({ erro: err.message })
  }
})

// POST para gerar memorial descritivo
router.post('/memorial', gerarMemorial)

// POST para gerar carta à concessionária
router.post('/carta', gerarCarta)

// POST para obter dados para preenchimento de ART (envia projeto no body)
router.post('/art', obterDadosART)

// GET para obter checklist de documentos
router.get('/checklist', obterChecklist)

// PATCH para atualizar checklist
router.patch('/checklist', atualizarChecklist)

// PATCH para atualizar status da homologação
router.patch('/status', atualizarStatusHomologacao)

// GET para obter status atual
router.get('/status', obterStatusHomologacao)

// POST para testar freezimento e ataques
router.post('/test-freeze', testarFreezimento)

// ─── S9.0 — Homologação Assistida ────────────────────────────────────────

// GET /api/projetos-fv/:projetoId/homologacao/assistida/checklist
router.get('/assistida/checklist', async (req, res) => {
  try {
    if (mongoose.connection.readyState !== 1) return res.status(503).json({ erro: 'DB_OFFLINE' })
    const dados = await _carregarProjeto(req.params.projetoId, req)
    if (!dados) return res.status(404).json({ erro: 'Projeto não encontrado' })
    const checklist = gerarChecklist({
      projeto: dados.projeto, equipamentos: dados.equipamentos, beneficiarias: dados.beneficiarias,
      concessionaria: req.query.concessionaria || dados.projeto?.homologacao?.concessionaria,
    })
    _auditar(req, 'CHECKLIST_GERADO', req.params.projetoId, `${checklist.resumo.ok}/${checklist.resumo.total} ok`)
    res.json({ sucesso: true, checklist })
  } catch (err) {
    res.status(500).json({ erro: err.message })
  }
})

// GET /api/projetos-fv/:projetoId/homologacao/assistida/validacao
router.get('/assistida/validacao', async (req, res) => {
  try {
    if (mongoose.connection.readyState !== 1) return res.status(503).json({ erro: 'DB_OFFLINE' })
    const dados = await _carregarProjeto(req.params.projetoId, req)
    if (!dados) return res.status(404).json({ erro: 'Projeto não encontrado' })
    const v = validarDocumentos({
      projeto: dados.projeto, equipamentos: dados.equipamentos,
      concessionaria: req.query.concessionaria || dados.projeto?.homologacao?.concessionaria,
    })
    res.json({ sucesso: true, ...v })
  } catch (err) {
    res.status(500).json({ erro: err.message })
  }
})

// GET /api/projetos-fv/:projetoId/homologacao/assistida/pacote
router.get('/assistida/pacote', async (req, res) => {
  try {
    if (mongoose.connection.readyState !== 1) return res.status(503).json({ erro: 'DB_OFFLINE' })
    const dados = await _carregarProjeto(req.params.projetoId, req)
    if (!dados) return res.status(404).json({ erro: 'Projeto não encontrado' })
    const pacote = montarPacoteDocumental({
      projeto: dados.projeto, equipamentos: dados.equipamentos, beneficiarias: dados.beneficiarias,
      cliente: null, // Cliente seria carregado por populate — omitido aqui
      concessionaria: req.query.concessionaria || dados.projeto?.homologacao?.concessionaria,
    })
    _auditar(req, 'PACOTE_GERADO', req.params.projetoId, `eq=${pacote.equipamentos.length} bnf=${pacote.beneficiarias.length}`)
    res.json({ sucesso: true, pacote })
  } catch (err) {
    res.status(500).json({ erro: err.message })
  }
})

// PATCH /api/projetos-fv/:projetoId/homologacao/assistida/status
router.patch('/assistida/status', async (req, res) => {
  try {
    if (mongoose.connection.readyState !== 1) return res.status(503).json({ erro: 'DB_OFFLINE' })
    // Avançar a homologação assistida é AVANÇO: medido na FV-UX-040 que a opção
    // não escolhida chegava a `homologado` por aqui.
    if (!(await _exigirGateHomologacao(req, res))) return
    const { status, motivo = null } = req.body || {}
    if (!STATUS_HOMOLOGACAO.includes(status)) {
      return res.status(400).json({ erro: 'Status inválido', validos: STATUS_HOMOLOGACAO })
    }
    const projeto = await ProjetoFV.findOne(aplicarEscopo({ _id: req.params.projetoId }, req, { contexto: 'homolog' }))
    if (!projeto) return res.status(404).json({ erro: 'Projeto não encontrado' })

    projeto.homologacao = projeto.homologacao || {}
    const anterior = projeto.homologacao.status_homologacao || 'nao_iniciado'
    const usuario = req.auth?.id || req.auth?.email || req.body?.usuario || 'anonymous'

    projeto.homologacao.status_homologacao = status
    projeto.homologacao.historico_status = projeto.homologacao.historico_status || []
    projeto.homologacao.historico_status.push({ de: anterior, para: status, por: usuario, motivo })

    if (status === 'em_preparacao' && !projeto.homologacao.iniciada_em) {
      projeto.homologacao.iniciada_em = new Date()
      projeto.homologacao.iniciada_por = usuario
      _auditar(req, 'HOMOLOGACAO_INICIADA', projeto._id)
    }
    if (status === 'homologado') {
      projeto.homologacao.concluida_em = new Date()
      projeto.homologacao.concluida_por = usuario
      _auditar(req, 'HOMOLOGACAO_CONCLUIDA', projeto._id, motivo)
    }
    _auditar(req, 'STATUS_HOMOLOGACAO_ALTERADO', projeto._id, `${anterior} → ${status}${motivo ? ' | ' + motivo : ''}`)

    projeto.markModified('homologacao')
    await projeto.save()
    res.json({ sucesso: true, homologacao: projeto.homologacao })
  } catch (err) {
    res.status(500).json({ erro: err.message })
  }
})

// PATCH /api/projetos-fv/:projetoId/homologacao/protocolo
// P1-CENTRAL-HOMOLOGACAO-MVP — persiste o protocolo da concessionária (aditivo)
router.patch('/protocolo', async (req, res) => {
  try {
    if (mongoose.connection.readyState !== 1) return res.status(503).json({ erro: 'DB_OFFLINE' })
    // Gravar protocolo é AVANÇO operacional: a opção não escolhida não protocola
    // nada na concessionária (FV-DOM-032, regra 5).
    if (!(await _exigirGateHomologacao(req, res))) return
    const { numero_protocolo } = req.body || {}
    const projeto = await ProjetoFV.findOne(aplicarEscopo({ _id: req.params.projetoId }, req, { contexto: 'homolog' }))
    if (!projeto) return res.status(404).json({ erro: 'Projeto não encontrado' })

    projeto.homologacao = projeto.homologacao || {}
    const usuario = req.auth?.id || req.auth?.email || req.body?.usuario || 'anonymous'
    const valor = (numero_protocolo ?? '').toString().trim() || null

    projeto.homologacao.numero_protocolo = valor
    projeto.homologacao.protocolo_atualizado_em = new Date()
    projeto.homologacao.protocolo_historico = projeto.homologacao.protocolo_historico || []
    projeto.homologacao.protocolo_historico.push({ valor, por: usuario })

    _auditar(req, 'PROTOCOLO_ATUALIZADO', projeto._id, valor || '(removido)')
    projeto.markModified('homologacao')
    await projeto.save()
    res.json({
      sucesso: true,
      numero_protocolo: projeto.homologacao.numero_protocolo,
      protocolo_atualizado_em: projeto.homologacao.protocolo_atualizado_em,
      protocolo_historico: projeto.homologacao.protocolo_historico,
    })
  } catch (err) {
    res.status(500).json({ erro: err.message })
  }
})

// GET /api/projetos-fv/:projetoId/homologacao/assistida/regras?concessionaria=X
router.get('/assistida/regras', (req, res) => {
  const regras = obterRegras(req.query.concessionaria)
  res.json({
    sucesso: true,
    concessionaria: req.query.concessionaria || 'PADRAO',
    regras,
    grupos_suportados: CONCESSIONARIAS_COM_REGRAS,
    status_validos: STATUS_HOMOLOGACAO,
  })
})

export default router
