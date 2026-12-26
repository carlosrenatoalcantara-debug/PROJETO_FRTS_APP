/**
 * chargePasta.js — Forte Charge: a pasta de cada condomínio.
 *   <condomínio>/Contas de energia/<ano>/<mm-aaaa>.pdf
 *   <condomínio>/Relatórios/<ano>/<mm-aaaa> - revisão N.pdf   (gerado do fechamento, não é guardado)
 *   <condomínio>/Documentos/<nome enviado>
 * O nome do arquivo é decidido ao guardar e não muda: a cópia no OneDrive nunca é sobrescrita.
 */
import { ChargeDocumento, ChargeFechamento, ChargeLocal } from '../models/Charge.js'
import { MES_VALIDO } from '../dominio/charge/util.js'
import { ErroCharge, localDaEmpresa, sha } from './chargeService.js'

const MIMES = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }
const LIMITE_TOTAL = 100 * 1024 * 1024   // o banco gratuito tem 512 MB para o sistema todo

/** Nome que o Windows aceita em arquivo ou pasta. */
export function nomeSeguro(texto, reserva = 'arquivo') {
  // eslint-disable-next-line no-control-regex
  const n = String(texto ?? '').normalize('NFC').replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100).replace(/[. ]+$/, '')
  if (!n || /^\.+$/.test(n)) return reserva
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n) ? `_${n}` : n
}
const mesAno = (mes) => `${mes.slice(5)}-${mes.slice(0, 4)}`

export async function guardarDocumento({ empresa, local_id, tipo, referencia = null, nome, buffer, usuario = null }) {
  const local = await localDaEmpresa(empresa, local_id)
  const conta = tipo === 'conta'
  if (!conta && tipo !== 'documento') throw new ErroCharge(400, 'TIPO_INVALIDO', 'Tipo de documento inválido.')
  if (conta && !MES_VALIDO.test(referencia ?? '')) throw new ErroCharge(400, 'REFERENCIA_INVALIDA', 'Informe o mês da conta.')
  const ext = String(nome ?? '').toLowerCase().match(/\.([a-z]+)$/)?.[1]
  if (!MIMES[ext] || (conta && ext !== 'pdf')) throw new ErroCharge(400, 'FORMATO', conta ? 'A conta precisa ser um PDF.' : 'Envie PDF, imagem, Word ou Excel.')
  if (ext === 'pdf' && buffer.subarray(0, 5).toString('latin1') !== '%PDF-') throw new ErroCharge(400, 'NAO_E_PDF', 'O arquivo enviado não é um PDF.')
  const base = { empresa_id: empresa, local_id: local._id }
  const hash = sha(buffer)
  const igual = await ChargeDocumento.findOne({ ...base, hash }).lean()
  if (igual) return { _id: igual._id, ja_estava: true }
  const [uso] = await ChargeDocumento.aggregate([{ $group: { _id: null, total: { $sum: '$tamanho' } } }])
  if ((uso?.total ?? 0) + buffer.length > LIMITE_TOTAL) throw new ErroCharge(507, 'SEM_ESPACO', 'Não há mais espaço para guardar documentos no sistema.')
  const raiz = conta ? mesAno(referencia) : nomeSeguro(String(nome).replace(/\.[a-zA-Z]+$/, ''), 'documento')
  for (let n = 1; n <= 50; n++) {
    try {
      const d = await ChargeDocumento.create({ ...base, tipo, referencia: conta ? referencia : null, arquivo: `${raiz}${n > 1 ? ` (${n})` : ''}.${ext}`, mime: MIMES[ext], tamanho: buffer.length, hash, conteudo: buffer, por: usuario })
      return { _id: d._id, ja_estava: false }
    } catch (e) {
      if (e?.code !== 11000) throw e
      const repetido = await ChargeDocumento.findOne({ ...base, hash }).lean()
      if (repetido) return { _id: repetido._id, ja_estava: true }
    }
  }
  throw new ErroCharge(409, 'NOME_REPETIDO', 'Há arquivos demais com este nome. Troque o nome e envie de novo.')
}

/** Todos os condomínios da empresa, cada um com os próprios arquivos e o caminho de cada um. */
export async function listarPastas(empresa) {
  const [locais, docs, fechados] = await Promise.all([
    ChargeLocal.find({ empresa_id: empresa }).select('nome uc').sort({ nome: 1 }).lean(),
    ChargeDocumento.find({ empresa_id: empresa }).select('-conteudo').sort({ referencia: -1, criado_em: -1 }).lean(),
    ChargeFechamento.find({ empresa_id: empresa }).select('local_id mes revisao fechado_em').sort({ mes: -1, revisao: -1 }).lean(),
  ])
  const nomes = locais.map((l) => nomeSeguro(l.nome, 'condomínio'))
  const repetido = (n) => nomes.filter((x) => x.toLowerCase() === n.toLowerCase()).length > 1
  return locais.map((l, i) => ({
    local_id: l._id,
    pasta: repetido(nomes[i]) ? nomeSeguro(`${nomes[i]} - ${l.uc}`) : nomes[i],
    arquivos: [
      ...docs.filter((d) => String(d.local_id) === String(l._id)).map((d) => ({ _id: d._id, tipo: d.tipo, tamanho: d.tamanho, em: d.criado_em,
        caminho: [...(d.tipo === 'conta' ? ['Contas de energia', d.referencia.slice(0, 4)] : ['Documentos']), d.arquivo] })),
      ...fechados.filter((f) => String(f.local_id) === String(l._id)).map((f) => ({ _id: f._id, tipo: 'relatorio', em: f.fechado_em,
        caminho: ['Relatórios', f.mes.slice(0, 4), `${mesAno(f.mes)} - revisão ${f.revisao}.pdf`] })),
    ],
  }))
}

export async function abrirDocumento(empresa, id) {
  const d = await ChargeDocumento.findOne({ _id: id, empresa_id: empresa })
  if (!d) throw new ErroCharge(404, 'DOCUMENTO_NAO_ENCONTRADO', 'Documento não encontrado.')
  return { arquivo: d.arquivo, mime: d.mime, conteudo: d.conteudo }
}
export async function excluirDocumento(empresa, id) {
  const r = await ChargeDocumento.deleteOne({ _id: id, empresa_id: empresa })
  if (!r.deletedCount) throw new ErroCharge(404, 'DOCUMENTO_NAO_ENCONTRADO', 'Documento não encontrado.')
}
