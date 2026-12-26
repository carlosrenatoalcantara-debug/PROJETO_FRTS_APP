/**
 * Certificados INMETRO/IEC do equipamento (2026-12-26).
 *
 * O certificado É um documento técnico (`documentos_tecnicos`, tipo inmetro/iec).
 * O cadastro guarda os dados e o link; o PDF vai para a fila e o programa do
 * escritório o leva ao OneDrive (o servidor não alcança a pasta). Um certificado
 * de família entra em vários modelos de uma vez, com um PDF só.
 */
import { createHash } from 'node:crypto'
import mongoose from 'mongoose'
import { Equipamento } from '../models/Equipamento.js'
import { CertificadoPdfPendente } from '../models/CertificadoPdfPendente.js'
import { FichaPdfPendente } from '../models/FichaPdfPendente.js'
import { LIMITE_FILA_BYTES, LIMITE_PDF_BYTES } from './fichasPdfPendentes.js'
import { certificadosDe, lerCertificacoes, normasNoTexto } from '../dominio/catalogo/certificacao.js'

export class ErroCertificado extends Error {
  constructor(status, codigo, mensagem) { super(mensagem); this.status = status; this.codigo = codigo }
}
const recusar = (codigo, msg, status = 400) => { throw new ErroCertificado(status, codigo, msg) }
const curto = (v, n = 120) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n) || null

/** Só endereço público da web: o programa do escritório vai baixar este link. */
function lerUrl(v) {
  const t = String(v ?? '').trim()
  if (!t) return null
  let u
  try { u = new URL(t) } catch { recusar('URL_INVALIDA', 'O link do certificado não é um endereço válido.') }
  const publico = /\.[a-z]{2,}$/i.test(u.hostname) && !/\.(local|internal|localhost|lan|home)$/i.test(u.hostname)
  if (!['http:', 'https:'].includes(u.protocol) || !publico || u.username || t.length > 2000) {
    recusar('URL_INVALIDA', 'O link do certificado precisa ser um endereço público (https://…).')
  }
  return u.href
}

/** Confere e normaliza o que veio da tela. */
export function validarCertificado(dados = {}, temPdf = false) {
  const tipo = String(dados.tipo ?? '').toLowerCase()
  if (!['inmetro', 'iec'].includes(tipo)) recusar('TIPO_INVALIDO', 'Escolha INMETRO ou IEC.')
  const url = lerUrl(dados.url)
  const numero = curto(dados.numero)
  let norma = null
  if (tipo === 'inmetro') {
    if (!numero) recusar('SEM_NUMERO', 'Informe o número do registro INMETRO.')
  } else {
    norma = normasNoTexto(/IEC|EN|NBR/i.test(String(dados.norma ?? '')) ? dados.norma : `IEC ${dados.norma ?? ''}`).join(', ')
    if (!norma) recusar('SEM_NORMA', 'Informe a norma do certificado, por exemplo IEC 62116.')
    if (!url && !temPdf) recusar('SEM_DOCUMENTO', 'Anexe o PDF ou informe o link do certificado IEC.')
  }
  let validade = null
  if (dados.validade) {
    validade = new Date(dados.validade)
    if (Number.isNaN(validade.getTime())) recusar('VALIDADE_INVALIDA', 'A validade informada não é uma data.')
  }
  return { tipo, norma, numero, laboratorio: curto(dados.laboratorio), validade, url }
}

async function enfileirar(arquivo) {
  const { buffer, originalname } = arquivo
  if (buffer?.subarray(0, 5).toString('latin1') !== '%PDF-') recusar('NAO_PDF', 'Envie o certificado em PDF.')
  if (buffer.length > LIMITE_PDF_BYTES) recusar('PDF_GRANDE', 'O PDF passa de 15 MB. Reduza o arquivo e tente de novo.', 413)
  const sha256 = createHash('sha256').update(buffer).digest('hex')
  if (await CertificadoPdfPendente.exists({ sha256 })) return sha256
  const soma = (M) => M.aggregate([{ $group: { _id: null, t: { $sum: '$tamanho_bytes' } } }]).then(([r]) => r?.t ?? 0)
  const total = (await soma(CertificadoPdfPendente)) + (await soma(FichaPdfPendente))
  if (total + buffer.length > LIMITE_FILA_BYTES) recusar('FILA_CHEIA', 'Há muitos PDFs esperando ir para o OneDrive. Tente de novo amanhã.', 503)
  await CertificadoPdfPendente.updateOne({ sha256 },
    { $setOnInsert: { sha256, nome: curto(originalname, 200), tamanho_bytes: buffer.length, conteudo: buffer, criado_em: new Date() } },
    { upsert: true })
  return sha256
}

const SEM_ARQUIVO = '-documentos_tecnicos.conteudo_base64'

async function carregar(id) {
  if (!mongoose.Types.ObjectId.isValid(id)) recusar('ID_INVALIDO', 'Equipamento inválido.')
  const eq = await Equipamento.findById(id).select(SEM_ARQUIVO).lean()
  if (!eq) recusar('NAO_ENCONTRADO', 'Equipamento não encontrado.', 404)
  return eq
}

export async function listarCertificados(id) {
  const eq = await carregar(id)
  const declaradas = lerCertificacoes({ especificacoes: eq.especificacoes, certificacao: eq.certificacao })
  return { certificados: certificadosDe(eq), declarado_na_ficha: { inmetro: declaradas.inmetro, iec: declaradas.iec } }
}

const mesmo = (a, b) => a.tipo === b.tipo && (a.numero ?? null) === (b.numero ?? null) && (a.norma ?? null) === (b.norma ?? null)

/** @returns {Promise<{gravados: number, ja_tinham: number}>} */
export async function adicionarCertificado(id, dados, { arquivo = null, outrosIds = [], por = null } = {}) {
  const principal = await carregar(id)
  const cert = validarCertificado(dados, !!arquivo)
  const extras = [...new Set(outrosIds.map(String))].filter((x) => x !== String(id))
  if (extras.length > 60 || extras.some((x) => !mongoose.Types.ObjectId.isValid(x))) recusar('ID_INVALIDO', 'Lista de modelos inválida.')
  const outros = extras.length ? await Equipamento.find({ _id: { $in: extras } }).select(SEM_ARQUIVO).lean() : []
  // Certificado é do fabricante: não deixa ir parar em equipamento de outro tipo ou marca.
  const igual = (v) => String(v ?? '').trim().toLowerCase()
  if (outros.length !== extras.length || outros.some((o) => o.tipo !== principal.tipo || igual(o.fabricante) !== igual(principal.fabricante))) {
    recusar('MODELO_DE_OUTRA_MARCA', 'Os outros modelos precisam ser do mesmo tipo e fabricante.')
  }
  const alvos = [principal, ...outros].filter((e) => !certificadosDe(e).some((c) => mesmo(c, cert)))
  if (!alvos.length) recusar('JA_EXISTE', 'Este certificado já está cadastrado.', 409)

  const sha256 = arquivo ? await enfileirar(arquivo) : null
  const novo = {
    ...cert, nome: cert.tipo === 'inmetro' ? `INMETRO ${cert.numero}` : cert.norma,
    hash: sha256, origem: 'cadastro', data_upload: new Date(), criado_por: por,
    pdf: null, pdf_pendente: sha256 ? { sha256, nome: curto(arquivo.originalname, 200) } : null,
  }
  // Uma operação por cadastro: cada um recebe o seu próprio _id de certificado.
  for (const e of alvos) await Equipamento.updateOne({ _id: e._id }, { $push: { documentos_tecnicos: { ...novo, _id: new mongoose.Types.ObjectId() } } })
  return { gravados: alvos.length, ja_tinham: outros.length + 1 - alvos.length }
}

/** Tira do cadastro. O arquivo que já está no OneDrive não é apagado. */
export async function removerCertificado(id, certId) {
  const eq = await carregar(id)
  const cert = certificadosDe(eq).find((c) => String(c._id) === String(certId))
  if (!cert) recusar('NAO_ENCONTRADO', 'Certificado não encontrado.', 404)
  await Equipamento.updateOne({ _id: eq._id }, { $pull: { documentos_tecnicos: { _id: cert._id } } })
  const sha = cert.pdf_pendente?.sha256
  if (sha && !(await Equipamento.exists({ 'documentos_tecnicos.pdf_pendente.sha256': sha }))) await CertificadoPdfPendente.deleteOne({ sha256: sha })
  return { removido: true }
}
