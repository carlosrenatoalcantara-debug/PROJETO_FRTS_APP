/**
 * propostaController — PDF da proposta comercial.
 *
 * ── FV-DOM-015 (execução de D4) ─────────────────────────────────────────────
 * O motor financeiro V1 é a autoridade. Este controller lê o projeto e o
 * orçamento canônico DO BANCO, executa o contrato e entrega o resultado ao
 * gerador do PDF.
 *
 * Antes, `projeto` e `financeiro` vinham do `req.body`: quem chamasse a rota
 * fornecia os próprios números — payback, TIR e VPL inclusive. O corpo agora é
 * ignorado para efeito de cálculo.
 *
 * Histórico: `gerar` e `visualizar` produzem documento NOVO a cada chamada;
 * `download` devolve arquivo previamente salvo, sem recalcular nada. Não há
 * heurística envolvida — são caminhos distintos.
 */
import {
  gerarPropostaComercial as gerarPDF,
  obterPropostaComoBuffer,
} from '../services/propostaComercialService.js'
import { readFileSync } from 'fs'
import { join } from 'path'
import mongoose from 'mongoose'
import { ProjetoFV } from '../models/ProjetoFV.js'
import { aplicarEscopo, tenantDoReq } from '../dominio/tenancy/index.js'
import { OrcamentoService } from '../services/OrcamentoService.js'
import { calcularFinanceiroDoProjeto } from '../dominio/financeiro/index.js'
import { completarConsumo } from '../dominio/proposta/consumoDaProposta.js'
import { pontoDaFoto, pontoValido, pendenciaDoLocal } from '../dominio/projeto/pontoConfirmado.js'
import { fotoDoLocal } from '../services/fotoDoLocalService.js'
import { chavesGoogleMaps } from '../services/chaveGoogleMapsService.js'

/**
 * Carrega projeto (com escopo de organização) e executa o contrato financeiro.
 * Devolve `{ erro }` quando o projeto não existe ou não pertence ao tenant.
 */
async function montarContrato(req) {
  const id = req.params.projetoId
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return { erro: { status: 400, corpo: { erro: 'ID de projeto inválido' } } }
  }

  const projeto = await ProjetoFV
    .findOne(aplicarEscopo({ _id: id }, req, { contexto: 'proposta' }))
    .populate('clienteId', 'nome email telefone')
    .lean()
  if (!projeto) {
    return { erro: { status: 404, corpo: { erro: 'Projeto não encontrado' } } }
  }

  const orcamento = await OrcamentoService.vigenteDoProjeto({
    projeto_ref: projeto._id,
    empresa_id: tenantDoReq(req),
  })

  const contrato = calcularFinanceiroDoProjeto(projeto, { orcamento })
  return { projeto, cliente: projeto.clienteId ?? null, contrato }
}

export async function gerarPropostaComercial(req, res) {
  try {
    const { erro, projeto, cliente, contrato } = await montarContrato(req)
    if (erro) return res.status(erro.status).json(erro.corpo)

    const doc = await gerarPDF(projeto, cliente, contrato)
    const buffer = await obterPropostaComoBuffer(doc)

    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader('Content-Disposition', `attachment; filename="proposta_${req.params.projetoId}.pdf"`)
    // Rastreabilidade: o documento declara com que motor e premissas foi feito.
    res.setHeader('X-Contrato-Versao', contrato.contrato_versao)
    res.setHeader('X-Premissas-Versao', contrato.premissas_versao)
    res.send(buffer)
  } catch (err) {
    console.error('Erro ao gerar proposta:', err)
    res.status(err.status || 500).json({ erro: err.message, codigo: err.codigo })
  }
}

export async function baixarProposta(req, res) {
  try {
    const { projetoId } = req.params

    // Documento HISTÓRICO: entregue exatamente como foi salvo. Nada é
    // recalculado aqui — é o que D4-C garante.
    const caminho = join(process.cwd(), 'uploads', 'propostas', `proposta_${projetoId}.pdf`)

    try {
      const arquivo = readFileSync(caminho)
      res.setHeader('Content-Type', 'application/pdf')
      res.setHeader('Content-Disposition', `attachment; filename="proposta_${projetoId}.pdf"`)
      res.send(arquivo)
    } catch {
      return res.status(404).json({ erro: 'Proposta não encontrada. Gere uma nova.' })
    }
  } catch (err) {
    console.error('Erro ao baixar proposta:', err)
    res.status(500).json({ erro: err.message })
  }
}

export async function visualizarProposta(req, res) {
  try {
    const { erro, projeto, cliente, contrato } = await montarContrato(req)
    if (erro) return res.status(erro.status).json(erro.corpo)

    const doc = await gerarPDF(projeto, cliente, contrato)
    const buffer = await obterPropostaComoBuffer(doc)

    res.json({
      pdf_base64: buffer.toString('base64'),
      contrato_versao: contrato.contrato_versao,
      premissas_versao: contrato.premissas_versao,
      // Lacunas expostas: quem visualiza sabe o que o documento não pôde afirmar.
      lacunas: contrato.lacunas,
    })
  } catch (err) {
    console.error('Erro ao visualizar proposta:', err)
    res.status(err.status || 500).json({ erro: err.message, codigo: err.codigo })
  }
}

/**
 * Conta de energia do cliente e consumo declarado, para completar a fatura do
 * projeto na hora do PDF. Só leitura; falha aqui não impede a proposta.
 */
async function consumoParaProposta({ base, tenant }) {
  const clienteId = base?.clienteId?._id ?? base?.clienteId ?? null
  if (!tenant) return { contas: [], consumoDeclarado: null }
  try {
    const [{ ContaEnergiaCliente }, { Cotacao }] = await Promise.all([
      import('../models/ContaEnergiaCliente.js'), import('../models/Cotacao.js')])
    const [contas, cotacao] = await Promise.all([
      clienteId
        ? ContaEnergiaCliente.find({ empresa_id: tenant, clienteId }).select('dados numero_cliente createdAt').sort({ createdAt: -1 }).lean()
        : [],
      Cotacao.findOne({ empresa_id: tenant, projeto_ref: base._id, 'premissas.consumo_kwh_mes': { $gt: 0 } })
        .select('premissas.consumo_kwh_mes').sort({ createdAt: -1 }).lean(),
    ])
    return { contas, consumoDeclarado: cotacao?.premissas?.consumo_kwh_mes ?? null }
  } catch (err) {
    console.warn('[proposta] consumo do cliente não carregado:', err.message)
    return { contas: [], consumoDeclarado: null }
  }
}

/**
 * Gera o PDF de grupo para uma lista de opções (ProjetoFV planos). Núcleo
 * comum da rota interna e da pública (link do cliente). Termina no termo de
 * aceite, com as alternativas do documento.
 */
export async function pdfDoGrupo({ projetos, base, tenant }) {
  // A fatura e o cliente são do grupo: vêm do projeto-base.
  const comFatura = projetos.map((p) => (p.fatura_extracao ? p : { ...p, fatura_extracao: base.fatura_extracao }))
  const consumo = await consumoParaProposta({ base, tenant })
  const opcoes = await Promise.all(comFatura.map(async (p) => {
    const fatura_extracao = completarConsumo({ projeto: p, ...consumo })
    return {
      projeto: fatura_extracao ? { ...p, fatura_extracao } : p,
      orcamento: await OrcamentoService.vigenteDoProjeto({ projeto_ref: p._id, empresa_id: tenant }).catch(() => null),
    }
  }))
  const { EmpresaConfig } = await import('../models/EmpresaConfig.js')
  const empresa = await EmpresaConfig.findOne({ chave: 'default' }).lean()

  const { montarDocumentoProposta } = await import('../dominio/proposta/documentoProposta.js')
  const { gerarPropostaGrupoPdf } = await import('../services/propostaGrupoPdf.js')
  const documento = montarDocumentoProposta({ opcoes, cliente: base.clienteId ?? null, empresa, hoje: new Date() })
  // O lugar é do grupo: vale o primeiro ponto confirmado (opção congelada pode não ter).
  const ponto = [base, ...projetos].map((x) => pontoDaFoto(x.localizacao)).find(Boolean) ?? null
  const foto = await fotoDoLocal(ponto, { chaves: ponto ? await chavesGoogleMaps({ empresa_id: tenant }) : [] })
  const buffer = await gerarPropostaGrupoPdf(documento, { fotoLocal: foto.imagem })
  // Local marcado só como aproximado (cidade): a foto fica de fora de propósito.
  const aproximado = !ponto && [base, ...projetos].some((x) => pontoValido(x.localizacao)?.precisao === 'aproximado')
  return { buffer, documento, foto: aproximado ? 'aproximado' : foto.situacao }
}

/** "a,b" | ["a","b"] → ids válidos, ou null quando não pedido. */
export function idsDasOpcoes(param) {
  if (param === undefined || param === null || param === '') return null
  const lista = (Array.isArray(param) ? param : String(param).split(','))
    .map((x) => String(x).trim()).filter((x) => mongoose.Types.ObjectId.isValid(x))
  return lista.length ? lista : null
}

/**
 * GET /api/projetos-fv/:projetoId/proposta/grupo — FV-ORC-001 (b).
 *
 * PDF da proposta de GRUPO: todas as opções irmãs (`proposta_grupo_id`), na
 * ordem de `opcao_numero`. Projeto sem grupo gera a proposta de uma opção só.
 * `?opcoes=id1,id2` restringe às opções pedidas (2026-12-01: "PDF desta
 * opção" e "Enviar apenas esta opção" usam o MESMO documento, com uma só).
 * Leitura apenas — nada é gravado.
 */
export async function gerarPropostaDeGrupo(req, res) {
  try {
    const id = req.params.projetoId
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ erro: 'ID de projeto inválido' })
    const base = await ProjetoFV
      .findOne(aplicarEscopo({ _id: id }, req, { contexto: 'proposta.grupo' }))
      .populate('clienteId', 'nome').lean()
    if (!base) return res.status(404).json({ erro: 'Projeto não encontrado' })

    let projetos = base.proposta_grupo_id
      ? await ProjetoFV.find(aplicarEscopo(
        { proposta_grupo_id: base.proposta_grupo_id, excluido: { $ne: true } }, req, { contexto: 'proposta.grupo' }))
        .sort({ opcao_numero: 1 }).lean()
      : [base]
    const pedidas = idsDasOpcoes(req.query?.opcoes)
    if (pedidas) {
      projetos = projetos.filter((p) => pedidas.includes(String(p._id)))
      if (!projetos.length) return res.status(404).json({ erro: 'Opção não pertence a esta proposta.' })
    }

    // 2026-12-22: sem o local marcado no mapa não há proposta (projetos novos).
    const pendencia = pendenciaDoLocal({ base, projetos })
    if (pendencia) return res.status(409).json(pendencia)

    const { buffer, documento, foto } = await pdfDoGrupo({ projetos, base, tenant: tenantDoReq(req) })
    const sufixo = pedidas && projetos.length === 1 ? `opcao_${projetos[0].opcao_numero ?? 1}` : 'grupo'
    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader('Content-Disposition', `inline; filename="proposta_${sufixo}_${id}.pdf"`)
    // Lacunas viajam no cabeçalho (sem dado de cliente): a tela pode avisar.
    res.setHeader('X-Proposta-Lacunas', String(documento.lacunas.length))
    res.setHeader('X-Proposta-Foto', foto)   // por que saiu, ou não, a foto aérea
    res.send(buffer)
  } catch (err) {
    console.error('Erro ao gerar proposta de grupo:', err)
    res.status(err.status || 500).json({ erro: err.message })
  }
}

/**
 * GET /api/projetos-fv/:projetoId/proposta/foto-local — 2026-12-22.
 *
 * Imagem fixa do local confirmado, para a página Projeto não carregar o mapa
 * interativo a cada abertura. Mesma Static Maps da foto do PDF, buscada na
 * hora e não guardada; o navegador guarda por um dia (o link muda quando o
 * ponto muda). Vale também o ponto aproximado: aqui é tela interna.
 */
export async function fotoDoLocalDoProjeto(req, res) {
  try {
    const id = req.params.projetoId
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ erro: 'ID de projeto inválido' })
    const projeto = await ProjetoFV.findOne(aplicarEscopo({ _id: id }, req, { contexto: 'proposta.foto' }))
      .select('localizacao').lean()
    if (!projeto) return res.status(404).json({ erro: 'Projeto não encontrado' })
    const p = pontoValido(projeto.localizacao)
    if (!p) return res.status(404).json({ erro: 'Local ainda não confirmado no mapa.', codigo: 'SEM_PONTO' })
    const zoom = Math.min(21, Math.max(10, Math.round(Number(p.zoom) || 19)))
    const foto = await fotoDoLocal({ latitude: p.latitude, longitude: p.longitude, zoom },
      { chaves: await chavesGoogleMaps({ empresa_id: tenantDoReq(req) }) })
    if (!foto.imagem) return res.status(502).json({ erro: 'Imagem do mapa indisponível.', codigo: foto.situacao })
    res.setHeader('Content-Type', 'image/jpeg')
    res.setHeader('Cache-Control', 'private, max-age=86400')
    res.send(foto.imagem)
  } catch (err) {
    console.error('Erro ao buscar a foto do local:', err)
    res.status(500).json({ erro: err.message })
  }
}
