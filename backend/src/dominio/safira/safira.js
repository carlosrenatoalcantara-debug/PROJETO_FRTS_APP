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

const num = (v) => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) && n !== 0 ? n : null }
const SEVERAS = new Set(['critico', 'alto'])

/**
 * Valores PREENCHIDOS que não fecham com a física (auditoria do AE + regras
 * próprias). Viram motivo para ir à ficha conferir — nunca são trocados sem ela.
 *   • inversor: potência máxima fora de 0,9–3× a nominal (ex.: 2000 "kW" em
 *     micro de 2 kW = W gravado como kW); Iac fora de 0,85–1,5× P/V;
 *   • módulo: Vmp ≥ Voc, Imp ≥ Isc, Vmp×Imp longe da potência, coef. Voc fora de −0,6…0;
 *   • alertas críticos/altos do motor de qualidade do catálogo (campo apontado).
 * @returns {Array<{campo: string, motivo: string}>}
 */
export function valoresSuspeitos(eq) {
  const e = eq?.especificacoes || {}
  const out = []
  const add = (campo, motivo) => { if (!out.some((x) => x.campo === campo)) out.push({ campo, motivo }) }
  if (eq?.tipo === 'inversor') {
    const p = num(e.potencia_kw); const pmax = num(e.potencia_maxima_kw); const iac = num(e.corrente_ac_saida)
    if (p && pmax && (pmax > p * 3 || pmax < p * 0.9)) add('potencia_maxima_kw', `potência máxima ${pmax} kW não combina com a nominal ${p} kW`)
    if (p && iac) {
      const fases = num(e.fases) === 3 ? 3 : 1
      const v = num(e.tensao_ac) ?? (fases === 3 ? 380 : 220)
      const esperada = (p * 1000) / (fases === 3 ? Math.sqrt(3) * v : v)
      const r = iac / esperada
      if (r < 0.85 || r > 1.5) add('corrente_ac_saida', `corrente CA ${iac} A; ${p} kW em ${v} V dá ~${esperada.toFixed(1)} A`)
    }
  }
  if (eq?.tipo === 'modulo') {
    const voc = num(e.voc); const vmp = num(e.vmp); const isc = num(e.isc); const imp = num(e.imp); const wp = num(e.potencia_wp)
    const coef = num(e.coef_temp_voc)
    if (voc && vmp && vmp >= voc) add('vmp', `Vmp ${vmp} V não pode ser ≥ Voc ${voc} V`)
    if (isc && imp && imp >= isc) add('imp', `Imp ${imp} A não pode ser ≥ Isc ${isc} A`)
    if (wp && vmp && imp && Math.abs(vmp * imp / wp - 1) > 0.1) add('potencia_wp', `Vmp × Imp = ${(vmp * imp).toFixed(0)} W, cadastro diz ${wp} Wp`)
    if (coef !== null && (coef > 0 || coef < -0.6)) add('coef_temp_voc', `coef. Voc ${coef} %/°C fora da faixa (−0,6…0)`)
  }
  for (const a of eq?.qualidade?.alertas ?? []) {
    // Só dado técnico; marca/modelo têm regra própria (camposDeIdentidade, padronização de marca).
    if (SEVERAS.has(a?.severidade) && a?.campo && !CAMPOS_IDENTIDADE[a.campo]) add(a.campo, a.mensagem || a.descricao || a.codigo || 'alerta do motor de qualidade')
  }
  return out
}

/** O que a Safira tem a fazer neste cadastro (dados faltando, valor suspeito, fabricante ausente). */
export function pendenciasDoCadastro(eq) {
  const lacunas = { ...lacunasDoEquipamento(eq.tipo, eq.especificacoes || {}), suspeitos: valoresSuspeitos(eq) }
  return { lacunas, semFabricante: fabricanteAusente(eq.fabricante) }
}
const temPendencia = ({ lacunas, semFabricante }) => semFabricante || lacunas.obrigatorios.length > 0
  || lacunas.complementares.length > 0 || (lacunas.suspeitos?.length ?? 0) > 0

/**
 * Pedido explícito (botão no unifilar / homologação): diz por que cada um
 * NÃO vai ser pesquisado agora, para a tela explicar.
 */
export function motivoDeFora(eq, ultima) {
  if (!eq) return 'não está no catálogo'
  if (!TIPOS_SAFIRA.includes(eq.tipo)) return 'tipo de equipamento fora da Safira'
  if (!temPendencia(pendenciasDoCadastro(eq))) return 'cadastro completo e coerente'
  if (ultima && AGUARDANDO.has(ultima.status)) return 'já tem proposta aguardando aprovação'
  return null
}

/**
 * Ficha de SÉRIE já achada para um irmão (caso SAJ R5-*-S2, 06/12: a web achou
 * "R5 3K-8K-S2" para o 4K/7K/8K, com o 3K/3.6K/6K na lista de modelos, e esses
 * três ficaram "ficha não encontrada"). Variante "R5-3K-S2-15" cobre "R5-3K-S2".
 * @param {object} eq
 * @param {Array<{tipo, url, variantes: string[]}>} fichas  fichas lidas em propostas anteriores
 * @returns {string|null} url
 */
export function urlDaSerie(eq, fichas = []) {
  const k = chaveModelo(eq?.modelo)
  if (!k || k.length < 4) return null
  for (const f of fichas) {
    if (!f?.url || (f.tipo && f.tipo !== eq.tipo)) continue
    if ((f.variantes ?? []).some((v) => { const kv = chaveModelo(v); return kv === k || (kv.startsWith(k) && kv.length - k.length <= 3) })) return f.url
  }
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
  agora = new Date(), limite = LIMITE_POR_RODADA, ids = null, fichasDeSerie = [],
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
    // "Sem ficha" com a ficha da série já achada para um irmão também não espera.
    const serieNova = ultima?.status === STATUS_PROPOSTA.SEM_FICHA && urlDaSerie(eq, fichasDeSerie)
    if (ultima && !pedidos && !serieNova && ultima.status !== STATUS_PROPOSTA.ERRO && new Date(ultima.criada_em).getTime() > corte) continue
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
  const suspeitos = new Map((lacunas?.suspeitos ?? []).map((x) => [x.campo, x.motivo]))
  const campos = linhas.filter((l) => l.situacao !== SITUACAO.CONFERE).map((l) => ({
    key: l.campo.key, label: l.campo.label, atual: l.atual, proposto: l.proposto, situacao: l.situacao,
    outra_versao_diz: outraVersao(outras, l.campo),
    // Valor do cadastro que a auditoria apontou: a ficha diverge → vem marcado para corrigir.
    suspeito: suspeitos.get(l.campo.key) ?? null,
  }))
  campos.unshift(...camposDeIdentidade(equipamento, resultado))
  const confere = linhas.length - campos.filter((c) => !CAMPOS_IDENTIDADE[c.key]).length
  return {
    ...base,
    status: campos.length ? STATUS_PROPOSTA.PENDENTE : STATUS_PROPOSTA.SEM_NOVIDADE,
    campos, confere,
    especificacoes_ficha: resultado.especificacoes,
    ficha: resultado.ficha ?? null,
    mensagem: [
      suspeitos.size ? `Auditoria: ${[...suspeitos.values()].join('; ')}.` : null,
      campos.length ? null
        : `A ficha confere ${confere} campo(s) e não traz ${[...lacunas.obrigatorios, ...lacunas.complementares].join(', ') || 'nada novo'}.`,
    ].filter(Boolean).join(' ') || null,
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

/**
 * Ficha enviada pelo operador — pontos que a leitura automática não resolve.
 * Caso real (AUXSOL ASN-7.5SL, 07/12): "32A/18A" e "40A/23A" = MPPTs com
 * correntes diferentes; o leitor gravou 32 A para todos e trocou MPPT × entradas.
 * @param {string} tipo
 * @param {object} esp   especificações lidas
 * @param {string} texto texto da ficha (camada do PDF ou OCR)
 * @returns {string[]}
 */
export function alertasDaFicha(tipo, esp = {}, texto = '') {
  const out = []
  if (tipo === 'inversor') {
    const pares = [...String(texto).matchAll(/(\d+(?:[.,]\d+)?)\s*A\s*\/\s*(\d+(?:[.,]\d+)?)\s*A\b/g)]
      .filter((m) => num(m[1]) !== num(m[2])).map((m) => `${m[1]} A / ${m[2]} A`)
    if (pares.length) {
      out.push(`A ficha traz correntes diferentes por MPPT (${[...new Set(pares)].join('; ')}). O catálogo guarda um valor só: `
        + 'grave o MENOR em corrente por MPPT e Isc (lado seguro) e confira na tabela quantos MPPTs e quantas entradas por MPPT.')
    }
    const n = num(esp.n_mppts)
    const ent = Array.isArray(esp.entradas_por_mppt) ? esp.entradas_por_mppt : null
    if (n && ent && ent.length !== n) out.push(`Leitura incoerente: ${n} MPPT(s), mas entradas por MPPT = ${ent.join('/')}.`)
  }
  for (const s of valoresSuspeitos({ tipo, especificacoes: esp })) out.push(`Confira ${s.campo}: ${s.motivo}.`)
  return out
}

/**
 * Proposta de CADASTRO NOVO a partir de uma ficha enviada (modelo fora do
 * catálogo). Todos os campos lidos entram como "novo"; nada grava sem aprovação.
 * @param {{tipo, fabricante, modelo, especificacoes}} item  variante lida no PDF
 * @param {{arquivo?: string, alertas?: string[]}} ctx
 */
export function propostaNova(item, { arquivo = null, alertas = [] } = {}) {
  const linhas = compararComFicha(item.tipo, {}, item.especificacoes || {})
  const campos = linhas.filter((l) => l.situacao !== SITUACAO.CONFERE).map((l) => ({
    key: l.campo.key, label: l.campo.label, atual: null, proposto: l.proposto, situacao: l.situacao, outra_versao_diz: null, suspeito: null,
  }))
  return {
    equipamento_id: null, novo: true, tipo: item.tipo,
    fabricante: fabricanteAusente(item.fabricante) ? null : String(item.fabricante).trim(),
    modelo: String(item.modelo ?? '').trim() || null,
    lacunas: lacunasDoEquipamento(item.tipo, item.especificacoes || {}),
    status: campos.length ? STATUS_PROPOSTA.PENDENTE : STATUS_PROPOSTA.ESCOLHER_MODELO,
    campos, confere: 0, especificacoes_ficha: item.especificacoes || {},
    fonte: { origem: 'ficha_enviada', url: null, arquivo, modelo_ficha: item.modelo ?? null, fabricante_ficha: item.fabricante ?? null },
    alertas,
    mensagem: campos.length ? 'Modelo fora do catálogo: aprovar cria o cadastro.' : 'A ficha não trouxe dados técnicos legíveis deste modelo.',
  }
}

/**
 * Valor digitado pelo operador na revisão (texto do formulário) → tipo do campo.
 * "2/1" em entradas por MPPT vira [2, 1]; número com vírgula vira número.
 */
export function valorRevisado(key, v) {
  if (v === null || v === undefined) return null
  const s = String(v).trim()
  if (!s) return null
  if (key === 'entradas_por_mppt') {
    const partes = s.split(/[/,;\s]+/).map(Number)
    return partes.length && partes.every((x) => Number.isInteger(x) && x > 0) ? partes : null
  }
  const n = Number(s.replace(',', '.'))
  return /^-?\d+(?:[.,]\d+)?$/.test(s) && Number.isFinite(n) ? n : s
}

/** Contagem por status para o resumo da rodada. */
export function resumir(propostas = []) {
  const r = {}
  for (const p of propostas) r[p.status] = (r[p.status] ?? 0) + 1
  return r
}
