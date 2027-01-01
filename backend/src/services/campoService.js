/**
 * Envio para campo — 2026-12-07.
 *
 * O Projeto Executivo emitido (revisão congelada) vai ao instalador por um
 * link sem login. O pacote tem o que a obra precisa — unifilar e memorial de
 * cálculo da revisão, memorial descritivo, parecer de acesso e lista de
 * material. Do cliente, só o local da obra (e o nome, que já está no carimbo do
 * unifilar): sem CPF, sem contato, sem preço (a menos que o envio peça).
 */
import mongoose from 'mongoose'
import { EnvioCampo } from '../models/EnvioCampo.js'
import { CongelamentoTecnico } from '../models/CongelamentoTecnico.js'
import { ProjetoFV } from '../models/ProjetoFV.js'
import User from '../models/User.js'
import { gerarToken, hashToken, enviarEmail } from './mailService.js'
import { urlPublica } from '../config/origens.js'
import { Notificacao } from '../models/Notificacao.js'
import { PERFIS_ADMIN } from '../dominio/notificacoes/visualizacaoProposta.js'
import { CONFERENCIA, SOLUCAO, avisoDivergencia, limparModelo, mesmoModelo } from '../dominio/campo/conferenciaModelo.js'
import { listaObraInicial, aplicarEdicao, fecharLista, resumoLista } from '../dominio/obra/listaObra.js'

export const VALIDADE_DIAS = 30
export const CARGO_INSTALADOR = 'Instalador'

export class ErroCampo extends Error {
  constructor(status, codigo, mensagem) { super(mensagem); this.status = status; this.codigo = codigo }
}

const oid = (x) => (mongoose.Types.ObjectId.isValid(x) ? new mongoose.Types.ObjectId(String(x)) : null)

/** Instaladores cadastrados (Configurações → Equipe, cargo "Instalador"). */
export async function listarInstaladores(empresaId) {
  return User.find({ empresa_id: empresaId ?? null, cargo: CARGO_INSTALADOR, ativo: { $ne: false } })
    .select('nome email telefone').sort({ nome: 1 }).lean()
}

/** Sem o hash do token. */
const publico = (e) => {
  if (!e) return e
  const { token_hash: _h, ...r } = e
  return { ...r, situacao: e.revogado_em ? 'revogado' : new Date(e.expira_em) < new Date() ? 'vencido' : 'ativo' }
}

export async function listarEnvios(projetoId) {
  return (await EnvioCampo.find({ projeto_id: projetoId }).sort({ criado_em: -1 }).lean()).map(publico)
}

/** Texto do convite (e-mail e WhatsApp). */
export function textoConvite({ instalador, projeto, revisao, link, expiraEm }) {
  const rev = `Rev ${String(revisao).padStart(2, '0')}`
  const ate = new Date(expiraEm).toLocaleDateString('pt-BR')
  return `Olá, ${instalador?.nome?.split(' ')[0] ?? ''}! Segue o Projeto Executivo da obra "${projeto?.nome ?? ''}" (${rev}) `
    + `com unifilar, memoriais, parecer de acesso e lista de material: ${link} — link válido até ${ate}. Forte Solar`
}

/**
 * Cria o envio da ÚLTIMA revisão emitida do Executivo.
 * @returns {{ envio, link, texto }}  `link` só existe aqui (o banco guarda o hash)
 */
export async function criarEnvio({ projetoId, empresaId, instaladorId, mostrarPreco = false, enviarPorEmail = false, por = null }) {
  const projeto = await ProjetoFV.findOne({ _id: projetoId, empresa_id: empresaId ?? null }).select('_id nome empresa_id').lean()
  if (!projeto) throw new ErroCampo(404, 'PROJETO_NAO_ENCONTRADO', 'Projeto não encontrado.')
  const rev = await CongelamentoTecnico.findOne({ projeto_id: projeto._id, marco: 'executivo_emitido' })
    .sort({ revisao: -1 }).select('_id revisao').lean()
  if (!rev) throw new ErroCampo(409, 'SEM_EXECUTIVO', 'Emita o Projeto Executivo antes de enviar para campo.')
  const id = oid(instaladorId)
  const inst = id ? await User.findOne({ _id: id, empresa_id: empresaId ?? null, cargo: CARGO_INSTALADOR }).select('nome email telefone').lean() : null
  if (!inst) throw new ErroCampo(422, 'INSTALADOR_INVALIDO', 'Escolha um instalador cadastrado (Configurações → Equipe, cargo Instalador).')

  const { raw, hash } = gerarToken()
  const expiraEm = new Date(Date.now() + VALIDADE_DIAS * 86400000)
  const doc = await EnvioCampo.create({
    empresa_id: projeto.empresa_id ?? null, projeto_id: projeto._id, congelamento_id: rev._id, revisao: rev.revisao,
    instalador: { usuario_id: inst._id, nome: inst.nome ?? null, email: inst.email ?? null, telefone: inst.telefone ?? null },
    token_hash: hash, mostrar_preco: !!mostrarPreco, expira_em: expiraEm, criado_por: por,
  })
  const link = urlPublica(`/campo/${raw}`)
  const texto = textoConvite({ instalador: inst, projeto, revisao: rev.revisao, link, expiraEm })

  if (enviarPorEmail) {
    let motivo = null
    if (!inst.email) motivo = 'Instalador sem e-mail no cadastro.'
    else {
      const r = await enviarEmail({ to: inst.email, subject: `Projeto Executivo — ${projeto.nome ?? 'obra'}`,
        text: texto, html: `<p>${texto.replace(link, `<a href="${link}">${link}</a>`)}</p>` }).catch((e) => ({ enviado: false, motivo: e.message }))
      if (!r?.enviado) motivo = r?.motivo ?? 'Falha no envio.'
    }
    await EnvioCampo.updateOne({ _id: doc._id }, { $set: motivo ? { 'email.motivo': motivo } : { 'email.enviado_em': new Date() } })
  }
  return { envio: publico(await EnvioCampo.findById(doc._id).lean()), link, texto }
}

export async function revogarEnvio({ projetoId, envioId, por = null }) {
  const id = oid(envioId)
  const r = id ? await EnvioCampo.findOneAndUpdate({ _id: id, projeto_id: projetoId, revogado_em: null },
    { $set: { revogado_em: new Date(), revogado_por: por } }, { returnDocument: 'after' }).lean() : null
  if (!r) throw new ErroCampo(404, 'ENVIO_NAO_ENCONTRADO', 'Envio não encontrado ou já revogado.')
  return publico(r)
}

/** Parecer: só o técnico (número, potência aprovada, tensão, disjuntor…), nada pessoal. */
const PESSOAL = /cpf|cnpj|nome|titular|email|e_mail|telefone|celular|endereco|logradouro|cep|bairro|rg\b|documento/i
export function parecerParaCampo(env) {
  if (!env?.estado) return null
  const dados = {}
  for (const [k, v] of Object.entries(env.dados ?? {})) {
    if (PESSOAL.test(k) || v === null || v === undefined || typeof v === 'object') continue
    dados[k] = v
  }
  return { numero_parecer: env.numero_parecer ?? null, emitido_em: env.emitido_em ?? null,
    confirmado: env.confirmado_pelo_usuario === true, dados }
}

/** Lista sem preço quando o envio não permite. */
export function listaParaCampo(lista, mostrarPreco) {
  if (!lista) return null
  return {
    impedimento: lista.impedimento ?? null,
    itens: (lista.itens ?? []).map((i) => ({
      grupo: i.grupo, descricao: i.material?.descricao ?? i.descricao, unidade: i.unidade, kit: i.kit === true,
      quantidade: i.quantidade ?? null, nota: i.nota ?? null, origens: i.origens ?? [],
      ...(mostrarPreco ? { preco: i.material?.preco ?? null } : {}),
    })),
  }
}

/** Envio vigente do token (ou erro 404/410 que a tela mostra). */
async function envioVigente(token) {
  const envio = await EnvioCampo.findOne({ token_hash: hashToken(token) }).lean()
  if (!envio) throw new ErroCampo(404, 'LINK_INVALIDO', 'Link inválido.')
  if (envio.revogado_em) throw new ErroCampo(410, 'LINK_REVOGADO', 'Este link foi cancelado. Peça um novo à Forte Solar.')
  if (new Date(envio.expira_em) < new Date()) throw new ErroCampo(410, 'LINK_VENCIDO', 'Este link venceu. Peça um novo à Forte Solar.')
  return envio
}

// ─── Unifilar de campo: números de série, datalogger e senha (2026-12-07) ──────
// O instalador toca no inversor/micro e lê o código de barras. Só os NÚMEROS são
// gravados (nenhuma foto sai do aparelho). A senha vai cifrada e nunca volta.
const CONVERSORES = ['inversor', 'microinversor']
const PREFIXO = { inversor: 'INV', microinversor: 'MIC', modulo: 'MOD' }
const CONFERIVEIS = [...CONVERSORES, 'modulo']
const FORA_DA_OBRA = ['substituido', 'desativado']
const normSerie = (v) => String(v ?? '').trim().toUpperCase().replace(/\s+/g, '')
const limpo = (v, max = 80) => { const t = String(v ?? '').trim(); return t ? t.slice(0, max) : null }

/** Vista do ativo para o instalador: sem senha (só se está definida). */
function vistaCampo(a, codigo) {
  return {
    _id: String(a._id), codigo, tipo: a.tipo, fabricante: a.fabricante ?? null, modelo: a.modelo ?? null,
    arranjo_id: a.arranjo_id ?? null, status: a.status, numero_serie: a.numero_serie ?? null,
    logger_id: a.monitoramento?.logger_id ?? null, senha_definida: !!a.monitoramento?.senha,
    registrado_em: a.data_comissionamento ?? null,
    conferencia: a.conferencia_modelo ? { situacao: a.conferencia_modelo.situacao, lido: a.conferencia_modelo.lido ?? null, previsto: a.conferencia_modelo.previsto ?? null, em: a.conferencia_modelo.em ?? null, solucao: a.conferencia_modelo.solucao ?? null } : null,
    ...(a.tipo === 'modulo' ? { quantidade: a.quantidade ?? null } : {}),
  }
}

/** Numeração estável (INV-01, MIC-01…) na ordem de arranjo e criação. */
export function numerar(ativos) {
  const cont = {}
  return [...ativos].sort((x, y) => String(x.arranjo_id ?? '').localeCompare(String(y.arranjo_id ?? ''))
    || String(x.chave_origem ?? '').localeCompare(String(y.chave_origem ?? ''), 'pt-BR', { numeric: true }))
    .map((a) => { cont[a.tipo] = (cont[a.tipo] ?? 0) + 1; return vistaCampo(a, `${PREFIXO[a.tipo]}-${String(cont[a.tipo]).padStart(2, '0')}`) })
}

/**
 * Inversores e micros da obra do link. Gera os ativos do projeto na 1ª vez
 * (idempotente: mesma chave de origem não duplica).
 */
export async function equipamentosCampo(token) {
  const envio = await envioVigente(token)
  const { AtivoEquipamento } = await import('../models/AtivoEquipamento.js')
  const filtro = { projeto_id: envio.projeto_id, empresa_id: envio.empresa_id ?? null, tipo: { $in: CONVERSORES } }
  let ativos = await AtivoEquipamento.find(filtro).lean()
  if (!ativos.length) {
    const projeto = await ProjetoFV.findById(envio.projeto_id).lean()
    if (!projeto) throw new ErroCampo(404, 'LINK_INVALIDO', 'O projeto deste link não existe mais.')
    const { gerarAtivosProjeto } = await import('./ativoService.js')
    await gerarAtivosProjeto(projeto, { usuario: `campo:${envio.instalador?.nome ?? 'instalador'}` })
    ativos = await AtivoEquipamento.find(filtro).lean()
  }
  // Placas: um item por modelo (não têm número de série aqui), só para conferir o modelo.
  const placas = await AtivoEquipamento.find({ ...filtro, tipo: 'modulo' }).lean()
  const naObra = (l) => l.filter((a) => !FORA_DA_OBRA.includes(a.status))
  return { equipamentos: numerar(naObra(ativos)), placas: numerar(naObra(placas)) }
}

/**
 * Grava o que o instalador leu num inversor/micro.
 * Número de série já usado em OUTRO equipamento → recusa e diz onde está
 * (dois aparelhos com o mesmo número estragam garantia e monitoramento).
 * @param {{numero_serie?, logger_id?, senha?}} dados  campo ausente = não mexe; '' = apaga
 */
export async function registrarEquipamentoCampo(token, ativoId, dados = {}) {
  const envio = await envioVigente(token)
  if (!mongoose.Types.ObjectId.isValid(ativoId)) throw new ErroCampo(400, 'ID_INVALIDO', 'Equipamento inválido.')
  const { AtivoEquipamento } = await import('../models/AtivoEquipamento.js')
  const { criptografar } = await import('./ativoSeguranca.js')
  const ativo = await AtivoEquipamento.findOne({ _id: ativoId, projeto_id: envio.projeto_id, empresa_id: envio.empresa_id ?? null, tipo: { $in: CONVERSORES } })
  if (!ativo) throw new ErroCampo(404, 'EQUIPAMENTO_NAO_ENCONTRADO', 'Este equipamento não é desta obra.')

  const alteracoes = []
  let vinculo = null   // a mesma série, já ligada ao cliente pelo monitoramento
  if ('numero_serie' in dados) {
    const serie = dados.numero_serie === '' ? null : limpo(normSerie(dados.numero_serie), 60)
    if (serie) {
      const outro = await AtivoEquipamento.findOne({ _id: { $ne: ativo._id }, empresa_id: envio.empresa_id ?? null, numero_serie: serie })
        .select('projeto_id modelo').lean()
      if (outro && !outro.projeto_id) vinculo = outro
      else if (outro) {
        const mesma = String(outro.projeto_id) === String(envio.projeto_id)
        throw new ErroCampo(409, 'SERIE_DUPLICADA', mesma
          ? `O número ${serie} já foi lido em outro equipamento desta obra (${outro.modelo ?? ''}). Confira qual é qual.`
          : `O número ${serie} já está cadastrado em outra obra. Confira a etiqueta; se estiver certo, avise a engenharia.`)
      }
    }
    if ((ativo.numero_serie ?? null) !== serie) { alteracoes.push({ campo: 'numero_serie', de: ativo.numero_serie ?? null, para: serie }); ativo.numero_serie = serie }
  }
  ativo.monitoramento = ativo.monitoramento ?? {}
  if ('logger_id' in dados) {
    const logger = dados.logger_id === '' ? null : limpo(normSerie(dados.logger_id), 60)
    if ((ativo.monitoramento.logger_id ?? null) !== logger) { alteracoes.push({ campo: 'logger_id', de: ativo.monitoramento.logger_id ?? null, para: logger }); ativo.monitoramento.logger_id = logger }
  }
  if ('senha' in dados) {
    const senha = dados.senha === '' ? null : limpo(dados.senha, 120)
    alteracoes.push({ campo: 'senha_datalogger', de: ativo.monitoramento.senha ? '••••••' : null, para: senha ? '••••••' : null })
    ativo.monitoramento.senha = senha ? criptografar(senha, ativo._id) : null
  }
  if (!alteracoes.length) return { equipamento: vistaCampo(ativo.toObject(), dados.codigo ?? null), sem_mudanca: true }

  const por = `campo:${envio.instalador?.nome ?? 'instalador'}`
  ativo.monitoramento.atualizado_em = new Date()
  ativo.monitoramento.atualizado_por = por
  ativo.markModified('monitoramento')
  ativo.data_comissionamento = new Date()
  ativo.comissionado_por = por
  const de = ativo.status
  if (de === 'planejado') ativo.status = 'instalado'
  ativo.historico.push({ tipo: 'comissionamento', usuario: por, descricao: `Lido em campo (envio Rev ${String(envio.revisao).padStart(2, '0')})`,
    status_de: de, status_para: ativo.status, alteracoes })
  await ativo.save()
  if (vinculo) {
    const { absorverVinculo } = await import('./ei360VinculoService.js')
    await absorverVinculo(vinculo._id, ativo)
  }
  return { equipamento: vistaCampo(ativo.toObject(), dados.codigo ?? null) }
}

// ─── Modelo da etiqueta × projeto (2027-01-01) ─────────────────────────────────
const PERFIS_AVISO = [...PERFIS_ADMIN, 'engenheiro']

/** Sino da empresa do projeto: um aviso por projeto, sempre com o estado de agora. */
async function avisarDivergencias(projetoId, empresaId, { AtivoEquipamento, novo }) {
  const [projeto, divergentes, pessoas] = await Promise.all([
    ProjetoFV.findById(projetoId).select('nome').lean(),
    AtivoEquipamento.find({ projeto_id: projetoId, empresa_id: empresaId ?? null, status: { $nin: FORA_DA_OBRA }, 'conferencia_modelo.situacao': CONFERENCIA.DIVERGENTE }).select('conferencia_modelo').sort({ 'conferencia_modelo.em': -1 }).lean(),
    User.find({ empresa_id: empresaId ?? null, perfil: { $in: PERFIS_AVISO }, ativo: { $ne: false } }).select('_id').limit(50).lean(),
  ])
  await Notificacao.deleteMany({ projeto_id: projetoId, tipo: 'etiqueta_divergente', lida: false })
  const aviso = novo ? avisoDivergencia(projeto, divergentes) : null
  if (aviso && pessoas.length) await Notificacao.insertMany(pessoas.map((u) => ({ ...aviso, tipo: 'etiqueta_divergente', usuario_id: u._id, empresa_id: empresaId ?? null })))
}

/**
 * O instalador confere o modelo da etiqueta com o do projeto.
 * Não impede a instalação nem o registro: só avisa a engenharia.
 * @param {{confere?: boolean, modelo_etiqueta?: string}} dados
 */
export async function conferirModeloCampo(token, ativoId, dados = {}) {
  const envio = await envioVigente(token)
  if (!mongoose.Types.ObjectId.isValid(ativoId)) throw new ErroCampo(400, 'ID_INVALIDO', 'Equipamento inválido.')
  const { AtivoEquipamento } = await import('../models/AtivoEquipamento.js')
  const ativo = await AtivoEquipamento.findOne({ _id: ativoId, projeto_id: envio.projeto_id, empresa_id: envio.empresa_id ?? null, tipo: { $in: CONFERIVEIS } })
  if (!ativo) throw new ErroCampo(404, 'EQUIPAMENTO_NAO_ENCONTRADO', 'Este equipamento não é desta obra.')

  const digitado = limparModelo(dados.modelo_etiqueta)
  const igual = digitado ? mesmoModelo(ativo.modelo, digitado, ativo.fabricante) : dados.confere === true && !!ativo.modelo
  if (!digitado && !igual) throw new ErroCampo(400, 'SEM_MODELO', 'Escreva o modelo que está na etiqueta.')

  const previsto = [ativo.fabricante, ativo.modelo].filter(Boolean).join(' ') || null
  const antes = ativo.conferencia_modelo?.situacao ?? null
  const por = `campo:${envio.instalador?.nome ?? 'instalador'}`
  const lido = digitado ?? ativo.modelo
  ativo.conferencia_modelo = { situacao: igual ? CONFERENCIA.CONFERE : CONFERENCIA.DIVERGENTE, previsto, lido, em: new Date(), por }
  ativo.markModified('conferencia_modelo')
  ativo.historico.push({ tipo: 'inspecao', usuario: por,
    descricao: igual ? `Etiqueta conferida: ${lido}` : `Etiqueta diferente do projeto: ${lido} (projeto: ${previsto ?? 'sem modelo'})` })
  await ativo.save()
  if (!igual || antes === CONFERENCIA.DIVERGENTE) {
    await avisarDivergencias(envio.projeto_id, envio.empresa_id, { AtivoEquipamento, novo: !igual })
      .catch((e) => console.warn('[campo] aviso de etiqueta falhou:', e?.message))
  }
  return { equipamento: vistaCampo(ativo.toObject(), typeof dados.codigo === 'string' ? dados.codigo.slice(0, 20) : null) }
}

/**
 * A engenharia fecha a divergência. "Projeto corrigido" só vale se o projeto já
 * tem o modelo da etiqueta: aí o registro da obra passa a ser o do projeto.
 */
export async function resolverDivergencia({ projetoId, empresaId, ativoId, solucao, por }) {
  if (!mongoose.Types.ObjectId.isValid(ativoId)) throw new ErroCampo(400, 'ID_INVALIDO', 'Equipamento inválido.')
  if (!Object.values(SOLUCAO).includes(solucao)) throw new ErroCampo(400, 'SOLUCAO_INVALIDA', 'Diga se o projeto foi corrigido ou se a etiqueta foi lida errada.')
  const { AtivoEquipamento } = await import('../models/AtivoEquipamento.js')
  const ativo = await AtivoEquipamento.findOne({ _id: ativoId, projeto_id: projetoId, empresa_id: empresaId ?? null })
  if (!ativo) throw new ErroCampo(404, 'EQUIPAMENTO_NAO_ENCONTRADO', 'Equipamento não encontrado neste projeto.')
  const c = ativo.conferencia_modelo
  if (c?.situacao !== CONFERENCIA.DIVERGENTE) throw new ErroCampo(409, 'SEM_DIVERGENCIA', 'Este equipamento não tem divergência aberta.')

  const alteracoes = []
  if (solucao === SOLUCAO.PROJETO_CORRIGIDO) {
    const projeto = await ProjetoFV.findById(projetoId).lean()
    const { montarSpecsAtivos } = await import('./ativoService.js')
    const specs = montarSpecsAtivos(projeto ?? {}).filter((s) => s.tipo === ativo.tipo && mesmoModelo(s.modelo, c.lido, s.fabricante))
      .sort((x, y) => (y.arranjo_id === ativo.arranjo_id) - (x.arranjo_id === ativo.arranjo_id))
    if (!specs.length) throw new ErroCampo(409, 'PROJETO_NAO_CORRIGIDO', `O projeto ainda não tem o modelo ${c.lido}. Troque o equipamento na etapa Equipamentos e volte aqui.`)
    // Assume a vaga do item novo do projeto: gerar os ativos de novo não duplica este.
    const ocupadas = new Set((await AtivoEquipamento.find({ chave_origem: { $in: specs.map((s) => s.chave_origem) }, _id: { $ne: ativo._id } }).select('chave_origem').lean()).map((a) => a.chave_origem))
    const livre = specs.find((s) => !ocupadas.has(s.chave_origem))
    const spec = livre ?? specs[0]
    if (livre) ativo.chave_origem = livre.chave_origem
    alteracoes.push({ campo: 'modelo', de: ativo.modelo, para: spec.modelo })
    Object.assign(ativo, { fabricante: spec.fabricante, modelo: spec.modelo, equipamento_id: spec.equipamento_id })
  }
  ativo.conferencia_modelo = { ...c, situacao: CONFERENCIA.RESOLVIDA, solucao, resolvida_em: new Date(), resolvida_por: por ?? null }
  ativo.markModified('conferencia_modelo')
  ativo.historico.push({ tipo: 'inspecao', usuario: por ?? 'desconhecido',
    descricao: solucao === SOLUCAO.PROJETO_CORRIGIDO ? `Projeto corrigido para ${c.lido}` : 'Etiqueta lida errada: vale o modelo do projeto',
    ...(alteracoes.length ? { alteracoes } : {}) })
  await ativo.save()
  await avisarDivergencias(projetoId, empresaId, { AtivoEquipamento, novo: false }).catch((e) => console.warn('[campo] aviso de etiqueta falhou:', e?.message))
  return { ativo: vistaCampo(ativo.toObject(), null) }
}

// ─── Lado da engenharia (app, com login) — 2026-12-07 ──────────────────────────

/** O que foi registrado em campo neste projeto (sem senha: só se está definida). */
export async function ativosRegistrados(projetoId, empresaId) {
  const { AtivoEquipamento } = await import('../models/AtivoEquipamento.js')
  const ativos = await AtivoEquipamento.find({ projeto_id: projetoId, empresa_id: empresaId ?? null, tipo: { $in: CONVERSORES } })
    .select('-historico -medicoes -documentos').lean()
  const porId = new Map(ativos.map((a) => [String(a._id), a]))
  const placas = await AtivoEquipamento.find({ projeto_id: projetoId, empresa_id: empresaId ?? null, tipo: 'modulo' })
    .select('-historico -medicoes -documentos').lean()
  const fora = new Set([...ativos, ...placas].filter((a) => FORA_DA_OBRA.includes(a.status)).map((a) => String(a._id)))
  return {
    // Inversores, micros e placas cuja etiqueta não é a do projeto.
    divergencias: [...numerar(ativos), ...numerar(placas)].filter((a) => a.conferencia?.situacao === CONFERENCIA.DIVERGENTE && !fora.has(a._id)),
    ativos: numerar(ativos).map((v) => {
      const a = porId.get(v._id)
      return { ...v, comissionado_por: a.comissionado_por ?? null, monitoramento_atualizado_em: a.monitoramento?.atualizado_em ?? null }
    }),
  }
}

/**
 * Mostra a senha do datalogger (rota exige Engenharia; admin passa). Cada
 * exibição fica no histórico do equipamento: quem viu e quando.
 */
export async function revelarSenha({ projetoId, empresaId, ativoId, por }) {
  if (!mongoose.Types.ObjectId.isValid(ativoId)) throw new ErroCampo(400, 'ID_INVALIDO', 'Equipamento inválido.')
  const { AtivoEquipamento } = await import('../models/AtivoEquipamento.js')
  const { descriptografar } = await import('./ativoSeguranca.js')
  const ativo = await AtivoEquipamento.findOne({ _id: ativoId, projeto_id: projetoId, empresa_id: empresaId ?? null })
  if (!ativo) throw new ErroCampo(404, 'EQUIPAMENTO_NAO_ENCONTRADO', 'Equipamento não encontrado neste projeto.')
  if (!ativo.monitoramento?.senha) throw new ErroCampo(404, 'SEM_SENHA', 'Nenhuma senha registrada para este equipamento.')
  const senha = descriptografar(ativo.monitoramento.senha, ativo._id)
  if (senha == null) throw new ErroCampo(500, 'SENHA_ILEGIVEL', 'Não foi possível decifrar a senha (chave de criptografia mudou?).')
  ativo.historico.push({ tipo: 'monitoramento', usuario: por ?? 'desconhecido', descricao: 'Senha do datalogger exibida' })
  await ativo.save()
  return { senha }
}

/** Pacote do link (rota pública). Conta o acesso. */
export async function pacotePorToken(token) {
  const envio = await envioVigente(token)

  const [rev, projeto] = await Promise.all([
    CongelamentoTecnico.findById(envio.congelamento_id).lean(),
    // Projeto inteiro: a lista de material refaz o modelo elétrico (arranjos, ficha, ligação…).
    ProjetoFV.findById(envio.projeto_id).lean(),
  ])
  if (!rev || !projeto) throw new ErroCampo(404, 'LINK_INVALIDO', 'O projeto deste link não existe mais.')

  // O mesmo memorial descritivo e lista da Engenharia, com o tenant do envio.
  const reqSintetico = { params: { projetoId: String(projeto._id) }, auth: { empresa_id: envio.empresa_id } }
  const [{ memorialDescritivoDoProjeto }, { montarListaMaterial }] = await Promise.all([
    import('../routes/homologacao.js'), import('./documentosTecnicosService.js')])
  const [memorialDescritivo, lista] = await Promise.all([
    memorialDescritivoDoProjeto(reqSintetico).catch(() => null),
    // Revisão emitida desde 08/12 guarda a lista: o instalador vê a da revisão, não a de hoje.
    rev.lista_material ?? montarListaMaterial(projeto, envio.empresa_id).catch(() => null),
  ])

  await EnvioCampo.updateOne({ _id: envio._id }, { $inc: { acessos: 1 }, $set: { ultimo_acesso_em: new Date() } })
  const loc = projeto.localizacao ?? {}
  return {
    obra: {
      nome: projeto.nome ?? null,
      endereco: loc.endereco_completo ?? projeto.fatura_extracao?.endereco ?? null,
      cidade: loc.cidade ?? projeto.fatura_extracao?.cidade ?? null,
      latitude: loc.latitude ?? null, longitude: loc.longitude ?? null,
    },
    instalador: { nome: envio.instalador?.nome ?? null },
    revisao: rev.revisao, emitido_em: rev.criado_em, hash: rev.hash, expira_em: envio.expira_em,
    unifilar_svg: rev.unifilar_svg ?? null,
    memorial_calculo: rev.memorial ?? null,
    memorial_descritivo: memorialDescritivo,
    parecer: parecerParaCampo(projeto.parecer_extracao),
    lista_material: listaParaCampo(lista, envio.mostrar_preco),
    mostrar_preco: envio.mostrar_preco,
    lista_obra: projeto.lista_obra ?? listaObraInicial(listaParaCampo(lista, false), rev.revisao),
  }
}

// ─── Lista de material da obra: o instalador ajusta e fecha (2026-12-08) ───────

/** Lista da obra do envio: a gravada, ou a inicial tirada do Executivo do envio. */
async function listaObraDoEnvio(envio, projeto) {
  if (projeto.lista_obra) return projeto.lista_obra
  const rev = await CongelamentoTecnico.findById(envio.congelamento_id).select('revisao lista_material').lean()
  let lista = rev?.lista_material ?? null
  if (!lista) {
    const { montarListaMaterial } = await import('./documentosTecnicosService.js')
    lista = await montarListaMaterial(projeto, envio.empresa_id).catch(() => null)
  }
  return listaObraInicial(listaParaCampo(lista, false), rev?.revisao ?? envio.revisao)
}

const quemCampo = (envio) => `campo:${envio.instalador?.nome ?? 'instalador'}`
const comHistorico = (lista, por, resumo, agora) =>
  ({ ...lista, historico: [...(lista.historico ?? []), { em: agora, por, resumo }].slice(-200) })

/** Instalador grava a lista (inteira, texto). Fechada = recusa. */
export async function salvarListaObraCampo(token, itens) {
  const envio = await envioVigente(token)
  const projeto = await ProjetoFV.findById(envio.projeto_id).lean()
  if (!projeto) throw new ErroCampo(404, 'LINK_INVALIDO', 'O projeto deste link não existe mais.')
  const atual = await listaObraDoEnvio(envio, projeto)
  const { itens: novos, mudancas } = aplicarEdicao(atual, itens)
  const agora = new Date()
  const por = quemCampo(envio)
  const lista = mudancas.length
    ? comHistorico({ ...atual, itens: novos, atualizado_em: agora, atualizado_por: por }, por, mudancas.join('; ').slice(0, 1000), agora)
    : { ...atual, itens: novos }
  await ProjetoFV.updateOne({ _id: projeto._id }, { $set: { lista_obra: lista } })
  return { lista_obra: lista, mudancas: mudancas.length }
}

/** Instalador fecha a lista: congela (hash). */
export async function fecharListaObraCampo(token) {
  const envio = await envioVigente(token)
  const projeto = await ProjetoFV.findById(envio.projeto_id).lean()
  if (!projeto) throw new ErroCampo(404, 'LINK_INVALIDO', 'O projeto deste link não existe mais.')
  const agora = new Date()
  const por = quemCampo(envio)
  const fechada = fecharLista(await listaObraDoEnvio(envio, projeto), { por, agora })
  const r = resumoLista(fechada)
  const lista = comHistorico(fechada, por, `fechou a lista (${r.alterados} alterado(s), ${r.adicionados} acrescentado(s))`, agora)
  await ProjetoFV.updateOne({ _id: projeto._id }, { $set: { lista_obra: lista } })
  return { lista_obra: lista }
}
