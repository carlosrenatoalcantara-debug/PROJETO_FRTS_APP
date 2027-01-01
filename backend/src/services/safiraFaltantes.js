/**
 * safiraFaltantes.js — equipamentos que os projetos usam e o catálogo não tem (2027-01-01).
 *
 * A lista "sem cadastro nos projetos" não dizia se a Safira já tinha procurado, não
 * deixava pedir a busca de um item (o rejeitado nunca mais voltava) e a ficha
 * anexada não ficava ligada ao projeto. Aqui: o motivo de cada um, a busca na hora
 * e a ficha anexada (PDF ou link) direto no item. Nada entra no catálogo sem aprovação.
 */
import { Equipamento } from '../models/Equipamento.js'
import { SafiraProposta, STATUS_PROPOSTA } from '../models/Safira.js'
import { listarOrfaos } from './safiraUnificar.js'
import { ErroSafira, ultimasDosProjetos, modulosDosProjetos, inversoresDosProjetos, pesquisarNovo, pesquisarNovoInversor, extrairPadrao } from './safiraService.js'
import { buscarFicha, ErroFicha } from './fichaFabricanteService.js'
import { chaveDoOrfao, situacaoDoOrfao, sugestaoParaOrfao, sugestaoParaInversorOrfao } from '../dominio/safira/orfaos.js'
import { itemParaPesquisa, potenciaDoItem } from '../dominio/safira/modulosDosProjetos.js'
import { acharExistente } from '../dominio/equipamento/loteCatalogo.js'

/** Busca pedida pelo operador: teto por pedido (cada um leva de 1 a 3 minutos). */
export const LIMITE_FALTANTES = 30
const tipoValido = (t) => (t === 'inversor' ? 'inversor' : 'modulo')

/** Órfãos com o motivo de ainda estarem sem cadastro; aprovado com outro nome vira sugestão. */
export async function orfaosComSituacao({ tipo = 'modulo', deps = {} } = {}) {
  const t = tipoValido(tipo)
  const [orfaos, ultimas, catalogo] = await Promise.all([
    (deps.listarOrfaos ?? listarOrfaos)({ tipo: t }), ultimasDosProjetos(),
    Equipamento.find({ tipo: t }).select('fabricante modelo ativo utilizavel_em_projeto especificacoes.potencia_wp especificacoes.potencia_kw').lean(),
  ])
  const porId = new Map(catalogo.map((e) => [String(e._id), e]))
  return orfaos.map((o) => {
    const chave = chaveDoOrfao(t, o)
    const ultima = (chave ? ultimas.get(chave) : null) ?? ultimas.get(`orfao:${o.id}`) ?? null
    const feito = !o.sugestao && !o.candidatos && ultima?.status === STATUS_PROPOSTA.APROVADA ? porId.get(String(ultima.equipamento_id)) : null
    const item = feito && feito.ativo !== false ? { ...o, nivel: 'provavel', sugestao: {
      _id: String(feito._id), fabricante: feito.fabricante, modelo: feito.modelo,
      potencia_wp: feito.especificacoes?.potencia_wp ?? null, potencia_kw: feito.especificacoes?.potencia_kw ?? null, utilizavel: !!feito.utilizavel_em_projeto } } : o
    return { ...item, situacao: situacaoDoOrfao(t, item, ultima, catalogo) }
  })
}

/**
 * Alvos de uma busca pedida na lista. Com `ids`, só estes (vale até para o rejeitado);
 * sem, todos os pesquisáveis que não esperam decisão, os dos projetos atuais antes.
 */
export async function alvosFaltantes({ tipo, ids = null, equipamentos, deps = {} }) {
  const t = tipoValido(tipo)
  const pedidos = ids?.length ? new Set(ids.map(String)) : null
  const lista = (await orfaosComSituacao({ tipo: t, deps })).filter((o) => !pedidos || pedidos.has(String(o.id)))
  const querem = lista.filter((o) => o.situacao.pesquisavel && (pedidos || !['escolher', 'rejeitada'].includes(o.situacao.codigo)))
  const chaves = new Set(querem.map((o) => chaveDoOrfao(t, o)))
  const todos = t === 'inversor' ? await inversoresDosProjetos({ deps, todos: true }) : await modulosDosProjetos(equipamentos, { todos: true })
  const alvos = todos.filter((x) => chaves.has(x.chave)).sort((a, b) => Number(!!a.historico) - Number(!!b.historico)).slice(0, LIMITE_FALTANTES)
  const vao = new Set(alvos.map((a) => a.chave))
  return {
    alvos: alvos.map((a) => (t === 'inversor' ? { novoInversor: a } : { novo: a })),
    ignorados: lista.filter((o) => !vao.has(chaveDoOrfao(t, o))).map((o) => ({
      id: String(o.id), rotulo: [o.marca, o.modelo].filter(Boolean).join(' '),
      motivo: chaves.has(chaveDoOrfao(t, o)) ? 'fica para a próxima busca' : o.situacao.texto })),
  }
}

/** Vínculo com os projetos que usam EXATAMENTE este modelo da ficha; {} = nenhum. */
export function vinculoDoModelo(tipo, item, orfaos = []) {
  const alvo = [{ _id: 'ficha', fabricante: item.fabricante, modelo: item.modelo, especificacoes: item.especificacoes ?? {} }]
  const iguais = orfaos.filter((o) => !o.sugestao && !o.candidatos
    && (tipo === 'inversor' ? sugestaoParaInversorOrfao(o, alvo) : sugestaoParaOrfao(o, alvo)).nivel === 'mesmo_modelo')
  const chave = iguais.map((o) => chaveDoOrfao(tipo, o)).find(Boolean)
  if (!chave) return {}
  const meus = iguais.filter((o) => chaveDoOrfao(tipo, o) === chave)
  return { chave_projeto: chave, orfaos: meus.map((o) => String(o.id)), usos: meus.reduce((n, o) => n + (o.projetos ?? 0), 0) }
}

/**
 * Ficha (PDF ou link) anexada a um item da lista: o operador diz que é dele. Sempre vira
 * proposta ligada aos projetos — aprovar cadastra e religa.
 * @returns {Promise<{proposta: object, ja_no_catalogo: object|null}>}
 *   ja_no_catalogo: o modelo da ficha já está cadastrado — é só religar
 */
export async function fichaParaFaltante({ tipo, id, buffer = null, url = null, arquivo = null, deps = {} }) {
  const t = tipoValido(tipo)
  const link = String(url ?? '').trim() || null
  if (!buffer?.length && !link) throw new ErroSafira('SEM_ARQUIVO', 'Anexe o PDF ou cole o link da ficha.')
  const orfaos = await listarOrfaos({ tipo: t })
  const o = orfaos.find((x) => String(x.id) === String(id))
  if (!o) throw new ErroSafira('NAO_ENCONTRADA', 'Este equipamento não está mais na lista (já foi religado?). Atualize a página.')
  const chave = chaveDoOrfao(t, o)
  const meus = chave ? orfaos.filter((x) => chaveDoOrfao(t, x) === chave) : [o]
  const base = {
    // Sem código no projeto: a chave é o próprio item, para aprovar saber o que religar.
    chave: chave ?? `orfao:${o.id}`, orfaos: meus.map((x) => String(x.id)), usos: meus.reduce((n, x) => n + (x.projetos ?? 0), 0), comFicha: true,
  }
  const extrair = deps.extrair ?? extrairPadrao
  const buscar = async (p) => {
    try { return await (deps.buscarFicha ?? buscarFicha)({ equipamento: p.equipamento, extrair: p.extrair, pdf: buffer?.length ? buffer : null, url: buffer?.length ? null : link }) } catch (e) {
      if (e instanceof ErroFicha) throw new ErroSafira(e.codigo, e.message)
      throw e
    }
  }
  const kw = Number(o.potencia_w) > 0 ? Number(o.potencia_w) / 1000 : null
  const pesquisa = itemParaPesquisa(o)
  // Erro de leitura sobe para a tela: nada é gravado.
  const proposta = t === 'inversor'
    ? await pesquisarNovoInversor({ ...base, fabricante: o.marca, modelo: o.modelo, potencia_kw: kw }, { buscar, extrair, deps })
    : (await pesquisarNovo({ ...base, fabricante: pesquisa?.fabricante ?? o.marca, modelo: pesquisa?.modelo ?? o.modelo, potencia_wp: pesquisa?.potencia_wp ?? potenciaDoItem(o, o.modelo), semCodigo: !pesquisa }, { buscar, extrair })).proposta
  delete proposta._semBusca
  if ([STATUS_PROPOSTA.ERRO, STATUS_PROPOSTA.SEM_FICHA].includes(proposta.status)) {
    throw new ErroSafira(proposta.codigo ?? 'EXTRACAO_VAZIA', proposta.mensagem || 'Não consegui ler esta ficha.')
  }
  if (proposta.status === STATUS_PROPOSTA.ESCOLHER_MODELO && !proposta.fonte?.opcoes?.length) {
    throw new ErroSafira('EXTRACAO_VAZIA', proposta.mensagem || 'Não identifiquei o modelo nesta ficha.')
  }
  proposta.fonte = { ...proposta.fonte, arquivo: buffer?.length ? arquivo : null, ...(buffer?.length ? { origem: 'ficha_enviada' } : {}) }
  const nomes = [proposta.modelo, proposta.fonte.modelo_ficha].filter(Boolean)
  const cadastros = await Equipamento.find({ tipo: t, ativo: { $ne: false } }).select('tipo fabricante modelo').lean()
  const ja = proposta.status === STATUS_PROPOSTA.PENDENTE
    ? nomes.map((m) => acharExistente({ tipo: t, fabricante: proposta.fonte.fabricante_ficha ?? proposta.fabricante, modelo: m }, cadastros)).find(Boolean) : null
  const doc = await SafiraProposta.create(proposta)
  const { especificacoes_ficha: _e, ficha: _f, ...leve } = doc.toObject()
  return { proposta: leve, ja_no_catalogo: ja ? { _id: String(ja._id), fabricante: ja.fabricante, modelo: ja.modelo } : null }
}
