/**
 * precificacao — memória do preço de um Orçamento FV — FV-COM-001.
 *
 * O TOTAL continua sendo a soma dos itens (INV-58). Este bloco guarda COMO o
 * operador chegou nele, para reabrir a tela igual e para o Financeiro pós-aceite:
 * insumos (kit, desconto, comissão ligada, ajuste de %) e o resultado do motor
 * `fv-shared/financeiro/precificacaoOpcao` no momento do salvamento (margem,
 * faixa do alerta, comissão, impostos). Cliente nunca vê este bloco.
 *
 *   valor_kit_r          número ≥ 0
 *   fornecedor           texto ≤ 120 ou null
 *   desconto             { tipo: 'pct'|'r', valor ≥ 0 } ou null
 *   comissao_ativa       booleano
 *   ajuste_pacote_pct    número ≥ 0 ou null   (% Forte Solar só desta opção)
 *   custos_extras        [{ descricao, base: 'fixo'|'por_modulo'|'pct', valor ≥ 0 }] ou null
 *                        (custos só desta opção; entram no preço do cliente)
 *   kit_margem           { tipo: 'pct'|'r', valor ≥ 0 } ou null  (somada ao preço do kit; o
 *                        distribuidor fatura e repassa)
 *   kit_retencao_pct     0 a 100 ou null  (o que ele desconta dessa margem, de imposto)
 *   kit_pagamento        'avista' | 'prazo' | null  (qual preço do distribuidor foi usado)
 *   resultado            { faixa, lucro_r, lucro_pct, lucro_minimo_pct, custo_base_r,
 *                          piso_r, impostos_r, comissao_r, desconto_r } — números ou null
 *   calculado_em         data ISO
 */
export const FAIXAS_MARGEM = Object.freeze(['ok', 'laranja', 'vermelho'])
const CHAVES = ['valor_kit_r', 'fornecedor', 'desconto', 'comissao_ativa', 'ajuste_pacote_pct', 'custos_extras', 'kit_margem', 'kit_retencao_pct', 'kit_pagamento', 'resultado', 'calculado_em']
const BASES_CUSTO_EXTRA = ['fixo', 'por_modulo', 'pct']
const LIMITE_CUSTOS_EXTRAS = 30
const NUMEROS_RESULTADO = ['lucro_r', 'lucro_pct', 'lucro_minimo_pct', 'custo_base_r', 'piso_r', 'impostos_r', 'comissao_r', 'desconto_r', 'margem_kit_r', 'retencao_kit_r']

const num = (v) => typeof v === 'number' && Number.isFinite(v)
const objeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

/** @returns {string[]} erros (vazio = válido). `null`/ausente é válido. */
export function validarPrecificacao(p) {
  if (p === null || p === undefined) return []
  const e = (m) => `precificacao: ${m}`
  if (!objeto(p)) return [e('deve ser um objeto.')]
  const erros = []
  const estranhas = Object.keys(p).filter((k) => !CHAVES.includes(k))
  if (estranhas.length) erros.push(e(`campos desconhecidos: ${estranhas.join(', ')}.`))
  if (!(num(p.valor_kit_r) && p.valor_kit_r >= 0)) erros.push(e('valor_kit_r deve ser número ≥ 0.'))
  if (p.fornecedor != null && (typeof p.fornecedor !== 'string' || p.fornecedor.length > 120)) {
    erros.push(e('fornecedor deve ser texto de até 120 caracteres.'))
  }
  if (p.desconto != null) {
    const d = p.desconto
    if (!objeto(d) || !['pct', 'r'].includes(d.tipo) || !(num(d.valor) && d.valor >= 0)) {
      erros.push(e("desconto deve ser { tipo: 'pct' | 'r', valor ≥ 0 }."))
    } else if (d.tipo === 'pct' && d.valor > 100) erros.push(e('desconto em % não passa de 100.'))
  }
  if (p.kit_margem != null) {
    const m = p.kit_margem
    if (!objeto(m) || !['pct', 'r'].includes(m.tipo) || !(num(m.valor) && m.valor >= 0)) erros.push(e("kit_margem deve ser { tipo: 'pct' | 'r', valor ≥ 0 }."))
  }
  if (p.kit_retencao_pct != null && !(num(p.kit_retencao_pct) && p.kit_retencao_pct >= 0 && p.kit_retencao_pct <= 100)) erros.push(e('kit_retencao_pct deve ser um número de 0 a 100.'))
  if (p.kit_pagamento != null && !['avista', 'prazo'].includes(p.kit_pagamento)) erros.push(e("kit_pagamento deve ser 'avista' ou 'prazo'."))
  if ('comissao_ativa' in p && typeof p.comissao_ativa !== 'boolean') erros.push(e('comissao_ativa deve ser booleano.'))
  if (p.ajuste_pacote_pct != null && !(num(p.ajuste_pacote_pct) && p.ajuste_pacote_pct >= 0)) {
    erros.push(e('ajuste_pacote_pct deve ser número ≥ 0.'))
  }
  if (p.custos_extras != null) {
    const l = p.custos_extras
    if (!Array.isArray(l)) erros.push(e('custos_extras deve ser uma lista.'))
    else if (l.length > LIMITE_CUSTOS_EXTRAS) erros.push(e(`no máximo ${LIMITE_CUSTOS_EXTRAS} custos extras.`))
    else {
      for (const [i, it] of l.entries()) {
        if (!objeto(it)) { erros.push(e(`custo extra ${i + 1} inválido.`)); continue }
        if (typeof it.descricao !== 'string' || it.descricao.trim() === '' || it.descricao.length > 120) {
          erros.push(e(`custo extra ${i + 1}: descrição obrigatória (até 120 caracteres).`))
        }
        if (!BASES_CUSTO_EXTRA.includes(it.base)) erros.push(e(`custo extra ${i + 1}: base deve ser ${BASES_CUSTO_EXTRA.join(', ')}.`))
        if (!(num(it.valor) && it.valor >= 0)) erros.push(e(`custo extra ${i + 1}: valor deve ser número ≥ 0.`))
        else if (it.base === 'pct' && it.valor >= 100) erros.push(e(`custo extra ${i + 1}: % deve ser menor que 100.`))
      }
    }
  }
  if (p.resultado != null) {
    const r = p.resultado
    if (!objeto(r)) erros.push(e('resultado deve ser um objeto.'))
    else {
      if (r.faixa != null && !FAIXAS_MARGEM.includes(r.faixa)) erros.push(e(`faixa deve ser ${FAIXAS_MARGEM.join(', ')}.`))
      for (const k of NUMEROS_RESULTADO) {
        if (r[k] != null && !num(r[k])) erros.push(e(`resultado.${k} deve ser número.`))
      }
    }
  }
  if (p.calculado_em != null && Number.isNaN(Date.parse(p.calculado_em))) erros.push(e('calculado_em deve ser data.'))
  return erros
}
