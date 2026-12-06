/**
 * safira.js — regras puras da Safira (sem banco, sem rede).
 *
 * A Safira procura a ficha técnica de módulos e inversores com campo essencial
 * faltando, compara com o cadastro e monta propostas. Quem grava é o operador,
 * ao aprovar. Os valores vêm SEMPRE de um documento (PDF) lido pelo pipeline do
 * catálogo — nunca da resposta de uma IA.
 */
import {
  compararComFicha, lacunasDoEquipamento, SITUACAO,
} from '@fortesolar/fv-shared/equipamentos/comparacao-ficha'
import { STATUS_PROPOSTA } from '../../models/Safira.js'
import { fabricanteAusente, chaveModelo } from '../equipamento/identidade.js'

export const TIPOS_SAFIRA = Object.freeze(['modulo', 'inversor'])
export const LIMITE_POR_RODADA = 15
export const REPESQUISA_DIAS = 30

/** Propostas que ainda esperam alguém: não se pesquisa de novo por cima. */
const AGUARDANDO = new Set([STATUS_PROPOSTA.PENDENTE, STATUS_PROPOSTA.ESCOLHER_MODELO])

/** Campos de identidade (fora de `especificacoes`): vão para o formulário da concessionária. */
export const CAMPOS_IDENTIDADE = Object.freeze({ fabricante: 'Fabricante', modelo: 'Modelo' })

/** O que a Safira tem a fazer neste cadastro (dados faltando e/ou fabricante ausente). */
export function pendenciasDoCadastro(eq) {
  const lacunas = lacunasDoEquipamento(eq.tipo, eq.especificacoes || {})
  return { lacunas, semFabricante: fabricanteAusente(eq.fabricante) }
}
const temPendencia = ({ lacunas, semFabricante }) => semFabricante || lacunas.obrigatorios.length > 0 || lacunas.complementares.length > 0

/**
 * Pedido explícito (botão no unifilar / homologação): diz por que cada um
 * NÃO vai ser pesquisado agora, para a tela explicar.
 */
export function motivoDeFora(eq, ultima) {
  if (!eq) return 'não está no catálogo'
  if (!TIPOS_SAFIRA.includes(eq.tipo)) return 'tipo de equipamento fora da Safira'
  if (!temPendencia(pendenciasDoCadastro(eq))) return 'cadastro já completo'
  if (ultima && AGUARDANDO.has(ultima.status)) return 'já tem proposta aguardando aprovação'
  return null
}

/**
 * Escolhe quem pesquisar nesta rodada.
 * @param {Array} equipamentos             catálogo (lean)
 * @param {Map<string, {status, criada_em}>} ultimaProposta  última proposta por equipamento
 * @param {{ agora?: Date, limite?: number, ids?: string[] }} opcoes
 *   `ids` = pedido explícito do operador: ignora a espera de 30 dias (não a fila pendente).
 * @returns {Array<{ equipamento, lacunas }>} obrigatórios faltando primeiro
 */
export function escolherAlvos(equipamentos = [], ultimaProposta = new Map(), {
  agora = new Date(), limite = LIMITE_POR_RODADA, ids = null,
} = {}) {
  const pedidos = ids?.length ? new Set(ids.map(String)) : null
  const corte = agora.getTime() - REPESQUISA_DIAS * 86400000
  const alvos = []
  for (const eq of equipamentos) {
    if (!eq || !TIPOS_SAFIRA.includes(eq.tipo) || eq.ativo === false) continue
    const id = String(eq._id)
    if (pedidos && !pedidos.has(id)) continue
    const pend = pendenciasDoCadastro(eq)
    if (!temPendencia(pend)) continue
    const { lacunas } = pend
    const ultima = ultimaProposta.get(id)
    if (ultima && AGUARDANDO.has(ultima.status)) continue
    // Erro (busca fora do ar, falha técnica) não espera 30 dias: volta na próxima rodada.
    if (ultima && !pedidos && ultima.status !== STATUS_PROPOSTA.ERRO && new Date(ultima.criada_em).getTime() > corte) continue
    alvos.push({ equipamento: eq, lacunas, semFabricante: pend.semFabricante })
  }
  alvos.sort((a, b) => (b.lacunas.obrigatorios.length > 0) - (a.lacunas.obrigatorios.length > 0))
  // Pedido explícito vem de quem está com um projeto parado: não corta.
  if (pedidos) return alvos
  return alvos.slice(0, Math.max(0, limite))
}

/** As lacunas que a leitura da ficha cobre (valor novo) — para decidir ir à web. */
export function lacunasCobertas(lacunas, campos) {
  const novos = new Set(campos.filter((c) => c.situacao === SITUACAO.NOVO).map((c) => c.key))
  return [...lacunas.obrigatorios, ...lacunas.complementares].filter((k) => novos.has(k))
}

/**
 * Monta a proposta a partir do resultado de `buscarFicha`.
 * @returns {object} campos prontos para SafiraProposta (sem ids de banco)
 */
export function montarProposta(equipamento, lacunas, resultado) {
  const base = {
    equipamento_id: equipamento._id, tipo: equipamento.tipo,
    fabricante: equipamento.fabricante ?? null, modelo: equipamento.modelo ?? null,
    lacunas, fonte: resultadoFonte(resultado), variantes: resultado?.variantes ?? [],
  }
  if (!resultado?.especificacoes) {
    return {
      ...base, status: STATUS_PROPOSTA.ESCOLHER_MODELO, campos: [], confere: 0,
      mensagem: resultado?.motivo ?? 'A ficha encontrada não identifica o modelo sem dúvida.',
    }
  }
  const linhas = compararComFicha(equipamento.tipo, equipamento.especificacoes || {}, resultado.especificacoes)
  const outras = resultado.ficha?.versoes_consideradas ?? []
  const campos = linhas.filter((l) => l.situacao !== SITUACAO.CONFERE).map((l) => ({
    key: l.campo.key, label: l.campo.label, atual: l.atual, proposto: l.proposto, situacao: l.situacao,
    outra_versao_diz: outraVersao(outras, l.campo),
  }))
  campos.unshift(...camposDeIdentidade(equipamento, resultado))
  const confere = linhas.length - campos.filter((c) => !CAMPOS_IDENTIDADE[c.key]).length
  return {
    ...base,
    status: campos.length ? STATUS_PROPOSTA.PENDENTE : STATUS_PROPOSTA.SEM_NOVIDADE,
    campos, confere,
    especificacoes_ficha: resultado.especificacoes,
    ficha: resultado.ficha ?? null,
    mensagem: campos.length ? null
      : `A ficha confere ${confere} campo(s) e não traz ${[...lacunas.obrigatorios, ...lacunas.complementares].join(', ') || 'nada novo'}.`,
  }
}

/**
 * Marca e modelo como a ficha escreve — é o que o formulário da concessionária
 * pede. Fabricante só quando o cadastro não tem (placeholder). Modelo só quando
 * é a MESMA sequência de letras e números com outra grafia (espaço, hífen,
 * caixa): nome diferente pode ser outra potência/versão e não se troca sozinho.
 */
export function camposDeIdentidade(eq, r) {
  const out = []
  const fab = String(r?.fabricante_ficha ?? '').trim()
  if (fabricanteAusente(eq.fabricante) && fab && !fabricanteAusente(fab)) {
    out.push({ key: 'fabricante', label: CAMPOS_IDENTIDADE.fabricante, atual: eq.fabricante ?? null, proposto: fab, situacao: SITUACAO.NOVO, outra_versao_diz: null })
  }
  const mod = String(r?.modelo_ficha ?? '').trim()
  if (mod && mod !== String(eq.modelo ?? '').trim() && chaveModelo(mod) === chaveModelo(eq.modelo)) {
    out.push({ key: 'modelo', label: CAMPOS_IDENTIDADE.modelo, atual: eq.modelo ?? null, proposto: mod, situacao: SITUACAO.DIVERGE, outra_versao_diz: null })
  }
  return out
}

function outraVersao(versoes, campo) {
  const nomes = new Set([campo.key, ...(campo.aliases || [])])
  for (const v of versoes) {
    const d = (v.divergencias || []).find((x) => nomes.has(x.campo))
    if (d) return { valor: d.anterior, url: v.fonte?.url ?? null }
  }
  return null
}

function resultadoFonte(r) {
  if (!r) return null
  return {
    origem: r.origem ?? null, url: r.url ?? null, buscadores: r.buscadores ?? null,
    modelo_ficha: r.modelo_ficha ?? null, fabricante_ficha: r.fabricante_ficha ?? null,
  }
}

/** Proposta de falha (sem ficha / erro), com a mensagem que o operador lê. */
export function propostaDeFalha(equipamento, lacunas, status, mensagem) {
  return {
    equipamento_id: equipamento._id, tipo: equipamento.tipo,
    fabricante: equipamento.fabricante ?? null, modelo: equipamento.modelo ?? null,
    lacunas, status, campos: [], confere: 0, mensagem: String(mensagem ?? '').slice(0, 500),
  }
}

/** Contagem por status para o resumo da rodada. */
export function resumir(propostas = []) {
  const r = {}
  for (const p of propostas) r[p.status] = (r[p.status] ?? 0) + 1
  return r
}
