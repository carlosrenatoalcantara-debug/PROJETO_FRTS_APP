/**
 * contaNoProjeto — a conta de energia de UM projeto FV (2026-12-22).
 *
 * O cliente pode ter vários projetos, cada um com sua UC e seu endereço. A conta
 * lida aqui é a DESTE projeto: grava em `fatura_extracao` e `localizacao` do
 * projeto, nunca no cadastro do cliente nem em outro projeto.
 *
 * A leitura do arquivo é a MESMA de Clientes (POST /api/fatura/extrair); este
 * módulo só decide o que dela entra no projeto. Mapeamento reaproveitado da
 * criação de projeto (`contaParaCadastro` → `faturaDoCliente`/`localizacaoDoCliente`).
 *
 * Regra de proteção: campo que o projeto JÁ TEM com valor diferente do lido é
 * CONFLITO. Com `conflitos: 'perguntar'` (padrão) nada é gravado e os conflitos
 * voltam para o operador decidir; 'manter' grava só o que estava vazio;
 * 'substituir' grava tudo o que a conta trouxe. Campo igual não é conflito.
 *
 * PURO: recebe o projeto já carregado, devolve o `$set` (dot-notation).
 */
import { contaParaCadastro, historicoDaConta } from './enderecoDoNovoProjeto.js'
import { faturaDoCliente } from './faturaDoCliente.js'
import { localizacaoDoCliente } from './localizacaoDoCliente.js'

export const MODOS_CONFLITO = Object.freeze(['perguntar', 'manter', 'substituir'])

export class ErroContaProjeto extends Error {
  constructor(codigo, mensagem, status = 400) { super(mensagem); this.status = status; this.codigo = codigo }
}

const ROTULOS = {
  'fatura_extracao.numero_cliente': 'UC',
  'fatura_extracao.codigo_instalacao': 'Código da instalação',
  'fatura_extracao.concessionaria': 'Concessionária',
  'fatura_extracao.tipo_ligacao': 'Tipo de ligação',
  'fatura_extracao.classificacao': 'Classificação',
  'fatura_extracao.subgrupo': 'Subgrupo',
  'fatura_extracao.grupo_tarifario': 'Grupo tarifário',
  'fatura_extracao.consumo_mensal_kwh': 'Consumo (kWh/mês)',
  'fatura_extracao.consumo_origem': 'Origem do consumo',
  'fatura_extracao.demanda_contratada_kw': 'Demanda contratada (kW)',
  'fatura_extracao.modalidade_tarifaria': 'Modalidade tarifária',
  'fatura_extracao.grupo_a': 'Medições do Grupo A',
  'fatura_extracao.valor_kwh': 'Tarifa (R$/kWh)',
  'fatura_extracao.historico_12meses': 'Histórico de consumo',
  'fatura_extracao.nome': 'Titular da conta',
  'fatura_extracao.cpf_cnpj': 'CPF/CNPJ da conta',
  'fatura_extracao.endereco': 'Endereço da conta',
  'fatura_extracao.bairro': 'Bairro da conta',
  'fatura_extracao.cep': 'CEP da conta',
  'fatura_extracao.cidade': 'Cidade da conta',
  'fatura_extracao.estado': 'UF da conta',
  'localizacao.endereco_completo': 'Endereço da instalação',
  'localizacao.bairro': 'Bairro',
  'localizacao.cep': 'CEP',
  'localizacao.cidade': 'Cidade',
  'localizacao.estado': 'UF',
}

const texto = (v) => {
  const s = typeof v === 'string' ? v.trim() : (typeof v === 'number' ? String(v) : '')
  return s === '' ? null : s
}
// Bloco de medições (grupo_a): vale como UM campo, para nunca misturar medições de duas contas.
// O schema devolve o bloco com todos os campos null em projeto sem conta de Grupo A: isso é vazio.
const eBloco = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)
const vazio = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '') ||
  (Array.isArray(v) && v.length === 0) || (eBloco(v) && Object.values(v).every(vazio))
/** O bloco como texto, para o operador comparar as duas contas. */
function resumoDoBloco(v) {
  if (!eBloco(v)) return v
  const kw = v.demanda_real_kw ?? null
  return [`conta ${v.referencia ?? 'sem mês'}`, kw === null ? null : `demanda real ${Number(kw).toLocaleString('pt-BR')} kW`]
    .filter(Boolean).join(', ')
}
const norm = (v) => String(v ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim()
const digitos = (v) => String(v ?? '').replace(/\D/g, '')
const SO_DIGITOS = new Set(['fatura_extracao.numero_cliente', 'fatura_extracao.codigo_instalacao',
  'fatura_extracao.cpf_cnpj', 'fatura_extracao.cep', 'localizacao.cep'])

function iguais(caminho, a, b) {
  if (Array.isArray(a) || Array.isArray(b)) {
    const f = (l) => JSON.stringify((l ?? []).map((m) => [norm(m?.mes), Number(m?.consumo)]))
    return f(a) === f(b)
  }
  if (eBloco(a) && eBloco(b)) return Object.keys(b).every((k) => iguais(k, a[k], b[k]))
  if (typeof b === 'number') return a !== null && a !== undefined && Number(a) === b
  if (SO_DIGITOS.has(caminho)) return digitos(a) === digitos(b)
  return norm(a) === norm(b)
}

const ler = (obj, caminho) => caminho.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj)

/** O que a conta diz, já nos caminhos do ProjetoFV. Ausente é OMITIDO. */
export function camposDaConta(conta = {}) {
  const c = contaParaCadastro(conta)
  const fatura = faturaDoCliente(c)
  const historico = historicoDaConta(conta)
  if (historico.length) fatura.historico_12meses = historico
  const grupo = texto(conta.grupoTarifario ?? conta.grupo_tarifario)
  if (grupo) fatura.grupo_tarifario = grupo
  // Identificação e endereço como a CONTA traz (a folha de homologação lê daqui).
  // CPF mascarado ("123.4**...") nunca é gravado: a leitura já o separa em cpfCnpjMascarado.
  const extras = {
    nome: texto(conta.nome),
    cpf_cnpj: /\*/.test(String(conta.cpfCnpj ?? '')) ? null : texto(conta.cpfCnpj ?? conta.cpf_cnpj),
    endereco: texto(c.endereco_completo),
    bairro: texto(c.bairro), cep: texto(c.cep), cidade: texto(c.cidade),
  }
  for (const [k, v] of Object.entries(extras)) if (v !== null) fatura[k] = v
  const localizacao = localizacaoDoCliente(c)
  if (localizacao.estado) fatura.estado = localizacao.estado

  const out = {}
  for (const [k, v] of Object.entries(fatura)) out[`fatura_extracao.${k}`] = v
  for (const [k, v] of Object.entries(localizacao)) out[`localizacao.${k}`] = v
  return out
}

/**
 * @param {{ projeto: object, conta: object, conflitos?: string, arquivoNome?: string, agora?: Date }} p
 * @returns {{ $set: object, aplicados: string[], conflitos: {campo, rotulo, atual, lido}[], gravar: boolean }}
 */
export function contaNoProjeto({ projeto, conta, conflitos: modo = 'perguntar', arquivoNome = null, agora = new Date() } = {}) {
  if (!MODOS_CONFLITO.includes(modo)) throw new ErroContaProjeto('MODO_INVALIDO', 'Escolha: perguntar, manter ou substituir.')
  if (!conta || typeof conta !== 'object' || Array.isArray(conta)) throw new ErroContaProjeto('CONTA_VAZIA', 'Envie os dados lidos da conta.')
  const lidos = camposDaConta(conta)
  if (!lidos['fatura_extracao.numero_cliente'] && !lidos['localizacao.endereco_completo']) {
    throw new ErroContaProjeto('CONTA_SEM_UC', 'A leitura não trouxe a UC nem o endereço da instalação. Digite os dados.', 422)
  }

  const $set = {}
  const aplicados = []
  const conflitos = []
  for (const [caminho, lido] of Object.entries(lidos)) {
    const atual = ler(projeto, caminho)
    if (!vazio(atual) && iguais(caminho, atual, lido)) continue
    if (!vazio(atual) && modo !== 'substituir') {
      conflitos.push({ campo: caminho, rotulo: ROTULOS[caminho] ?? caminho,
        atual: resumoDoBloco(atual), lido: resumoDoBloco(lido) })
      continue
    }
    $set[caminho] = lido
    aplicados.push(caminho)
  }

  if (modo === 'perguntar' && conflitos.length > 0) return { $set: {}, aplicados: [], conflitos, gravar: false }

  // Metadados da leitura: o snapshot do que o leitor devolveu, para auditoria.
  $set['fatura_extracao.extraido_em'] = agora
  $set['fatura_extracao.arquivo_original_nome'] = texto(arquivoNome)?.slice(0, 200) ?? null
  const { cpfCnpjMascarado: _mascarado, ...bruto } = conta
  $set['fatura_extracao.dados_brutos'] = { ...bruto, _origem: 'conta_do_projeto' }
  return { $set, aplicados, conflitos, gravar: true }
}
