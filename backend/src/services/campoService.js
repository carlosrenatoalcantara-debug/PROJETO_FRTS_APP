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
      grupo: i.grupo, descricao: i.material?.descricao ?? i.descricao, unidade: i.unidade,
      quantidade: i.quantidade ?? null, nota: i.nota ?? null, origens: i.origens ?? [],
      ...(mostrarPreco ? { preco: i.material?.preco ?? null } : {}),
    })),
  }
}

/** Pacote do link (rota pública). Conta o acesso. */
export async function pacotePorToken(token) {
  const envio = await EnvioCampo.findOne({ token_hash: hashToken(token) }).lean()
  if (!envio) throw new ErroCampo(404, 'LINK_INVALIDO', 'Link inválido.')
  if (envio.revogado_em) throw new ErroCampo(410, 'LINK_REVOGADO', 'Este link foi cancelado. Peça um novo à Forte Solar.')
  if (new Date(envio.expira_em) < new Date()) throw new ErroCampo(410, 'LINK_VENCIDO', 'Este link venceu. Peça um novo à Forte Solar.')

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
    montarListaMaterial(projeto, envio.empresa_id).catch(() => null),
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
  }
}
