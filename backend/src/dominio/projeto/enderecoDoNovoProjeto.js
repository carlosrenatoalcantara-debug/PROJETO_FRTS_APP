/**
 * enderecoDoNovoProjeto — de onde vem o endereço e a UC de um projeto novo
 * (2026-12-08, decisão do usuário).
 *
 * Cada projeto FV é UMA unidade consumidora num endereço.
 *   • 1º projeto do cliente  → 'cliente': o endereço/UC do cadastro;
 *   • projeto NOVO depois     → 'conta': endereço e UC NOVOS (conta de energia
 *                               lida ou digitada) — nunca um já usado;
 *   • mesmo endereço/UC       → não é projeto novo: é AMPLIAÇÃO do original
 *                               (POST /:id/ampliar), que herda tudo dele.
 * 'projeto' (copiar endereço de outro projeto num projeto novo) é recusado
 * com USE_AMPLIACAO.
 *
 * PURO: recebe o que já foi carregado e devolve `{ fatura, localizacao }` no
 * formato do ProjetoFV. Campo ausente é OMITIDO (nunca default).
 */
import { faturaDoCliente } from './faturaDoCliente.js'
import { localizacaoDoCliente } from './localizacaoDoCliente.js'

export const ORIGENS_ENDERECO = Object.freeze(['conta', 'cliente'])

export class ErroEnderecoProjeto extends Error {
  constructor(codigo, mensagem) { super(mensagem); this.status = 400; this.codigo = codigo }
}

/** Dados da conta (formato de /api/fatura/extrair, ou digitados) no formato do cadastro. */
const snake = (k) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)
/** Bloco do Grupo A de /api/fatura/extrair (camelCase) → chaves do schema (snake_case). null → omitido. */
function grupoAParaCadastro(g) {
  if (!g || typeof g !== 'object') return undefined
  const permitidas = ['referencia', 'medidor', 'demandaRealKw', 'demandaMedidaPontaKw', 'demandaMedidaForaPontaKw', 'demandaCorrigidaPontaKw',
    'demandaCorrigidaForaPontaKw', 'demandaFaturadaKw', 'ultrapassagemKw', 'consumoAtivoPontaKwh', 'consumoAtivoForaPontaKwh',
    'perdaTransformacaoPct', 'reativoPontaKvarh', 'reativoForaPontaKvarh', 'reativoExcedentePontaKvarh',
    'reativoExcedenteForaPontaKvarh', 'fatorPotenciaMedido', 'tarifaPontaKwh', 'tarifaForaPontaKwh', 'tarifaDemandaKw', 'diasCiclo']
  return Object.fromEntries(permitidas.map((k) => [snake(k), g[k] ?? null]))
}

export function contaParaCadastro(d = {}) {
  return {
    // Grupo A (demanda, modalidade, postos, reativo): vem só de conta lida da fatura.
    grupo_tarifario: d.grupoTarifario ?? d.grupo_tarifario,
    demanda_contratada_kw: d.demandaContratadaKw ?? d.demanda_contratada_kw,
    modalidade_tarifaria: d.modalidadeTarifaria ?? d.modalidade_tarifaria,
    consumo_origem: d.consumoOrigem ?? d.consumo_origem,
    grupo_a: grupoAParaCadastro(d.grupoA ?? d.grupo_a),
    numero_cliente: d.numeroCliente ?? d.numero_cliente,
    codigo_instalacao: d.codigoInstalacao ?? d.codigo_instalacao,
    distribuidora: d.distribuidora,
    tipo_ligacao: d.tipoLigacao ?? d.tipo_ligacao,
    classificacao: d.classificacao,
    subgrupo: d.subgrupo,
    consumo_kwh: d.mediaAnual ?? d.consumoKwh ?? d.consumo_kwh,
    valor_kwh: d.valorKwh ?? d.valor_kwh,
    endereco_completo: d.endereco ?? d.endereco_completo,
    bairro: d.bairro,
    cidade: d.cidade,
    estado: d.estado,
    cep: d.cep,
  }
}

/** Consumo mês a mês da conta lida, no formato de `fatura_extracao` (até 12). */
export function historicoDaConta(conta) {
  const lista = Array.isArray(conta?.historico12Meses) ? conta.historico12Meses : []
  return lista
    .map((m) => ({ mes: String(m?.mes ?? '').trim().slice(0, 12), consumo: Number(m?.consumo) }))
    .filter((m) => m.mes && Number.isFinite(m.consumo) && m.consumo > 0)
    .slice(0, 12)
}

const digitos = (v) => String(v ?? '').replace(/\D/g, '')
const endNorm = (v) => String(v ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()

/**
 * Endereço/UC já usado pelo cliente? Devolve o item de `enderecosDoCliente`
 * que coincide — ou null. Com UC dos dois lados, só a UC decide (duas UCs no
 * mesmo prédio são projetos diferentes); sem UC, compara o endereço.
 */
export function enderecoJaUsado({ fatura = {}, localizacao = {} } = {}, existentes = []) {
  const uc = digitos(fatura.numero_cliente)
  const end = endNorm(localizacao.endereco_completo)
  return existentes.find((e) => {
    const ucE = digitos(e.uc)
    if (uc && ucE) return uc === ucE
    return Boolean(end) && endNorm(e.endereco) === end
  }) ?? null
}

const CAMPOS_FATURA = ['numero_cliente', 'codigo_instalacao', 'concessionaria', 'tipo_ligacao', 'tensao_v', 'classificacao', 'subgrupo', 'consumo_mensal_kwh', 'valor_kwh']
const CAMPOS_LOCAL = ['estado', 'cidade', 'cep', 'endereco_completo', 'bairro', 'latitude', 'longitude', 'geocoding_origem']
const presentes = (obj, campos) => Object.fromEntries(campos.map((k) => [k, obj?.[k]]).filter(([, v]) => v !== null && v !== undefined && v !== ''))

/** Endereço/UC de um projeto, para a lista "mesmo endereço" (e para copiar). */
export function enderecoDoProjeto(p) {
  const fatura = presentes(p?.fatura_extracao, CAMPOS_FATURA)
  const localizacao = presentes(p?.localizacao, CAMPOS_LOCAL)
  if (!fatura.numero_cliente && !localizacao.endereco_completo) return null
  return { fatura, localizacao }
}

/**
 * Endereços distintos já usados pelo cliente (um por UC; sem UC, um por
 * endereço). O mais recente vence quando dois projetos têm a mesma UC.
 */
export function enderecosDoCliente(projetos = []) {
  const vistos = new Map()
  for (const p of projetos) {
    const e = enderecoDoProjeto(p)
    if (!e) continue
    const chave = e.fatura.numero_cliente
      ? `uc:${String(e.fatura.numero_cliente).replace(/\D/g, '')}`
      : `end:${String(e.localizacao.endereco_completo).toLowerCase().replace(/\s+/g, ' ').trim()}`
    if (vistos.has(chave)) continue
    vistos.set(chave, {
      projeto_id: String(p._id), projeto_nome: p.nome ?? null,
      uc: e.fatura.numero_cliente ?? null,
      endereco: e.localizacao.endereco_completo ?? null,
      cidade: e.localizacao.cidade ?? null, estado: e.localizacao.estado ?? null,
    })
  }
  return [...vistos.values()]
}

/**
 * @param {{ origem?: string, cliente?: object, conta?: object }} p
 * @returns {{ fatura: object, localizacao: object }}
 */
export function enderecoDoNovoProjeto({ origem = 'cliente', cliente = null, conta = null } = {}) {
  if (origem === 'projeto') throw new ErroEnderecoProjeto('USE_AMPLIACAO', 'Mesmo endereço e UC de um projeto existente é ampliação desse projeto, não projeto novo.')
  if (!ORIGENS_ENDERECO.includes(origem)) throw new ErroEnderecoProjeto('ORIGEM_INVALIDA', 'Escolha onde é a instalação.')
  if (origem === 'conta') {
    const c = contaParaCadastro(conta ?? {})
    const fatura = faturaDoCliente(c)
    const localizacao = localizacaoDoCliente(c)
    if (!fatura.numero_cliente && !localizacao.endereco_completo) {
      throw new ErroEnderecoProjeto('CONTA_VAZIA', 'Informe a conta de energia (ou ao menos a UC ou o endereço da instalação).')
    }
    const historico = historicoDaConta(conta)
    if (historico.length) fatura.historico_12meses = historico
    return { fatura, localizacao }
  }
  return { fatura: faturaDoCliente(cliente), localizacao: localizacaoDoCliente(cliente) }
}
