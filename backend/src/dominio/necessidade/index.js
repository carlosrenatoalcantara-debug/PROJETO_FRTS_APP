/**
 * necessidade/ — a necessidade do cliente é do GRUPO de opções (2026-12-01).
 *
 * Todas as opções de uma proposta são o mesmo cliente, a mesma conta, o mesmo
 * telhado e o mesmo clima. Consumo a atender, HSP, perdas, folga e a potência
 * necessária que sai deles valem para todas. O que muda de uma opção para outra
 * é o KIT: placa, quantidade, inversor, estrutura e preço.
 *
 * Antes, cada opção guardava a sua cópia e as cópias divergiam (medido: o mesmo
 * cliente com 8,1 kWp na Opção 01 e 8,83 kWp na Opção 03). Agora gravar a
 * necessidade numa opção replica nas irmãs; o que é do kit não é tocado.
 *
 * PURO — sem Mongoose, sem I/O.
 */

/**
 * Campos de `dimensionamento` que dependem do kit da opção, não da necessidade:
 * a quantidade mínima de módulos e a área saem da potência da placa ESCOLHIDA.
 */
export const CAMPOS_DIM_DA_OPCAO = Object.freeze(['num_paineis', 'area_total_m2', 'num_strings', 'num_inversores'])

/** Campos de `localizacao` que são do lugar (o mesmo para todas as opções). */
export const CAMPOS_LOCAL_DO_GRUPO = Object.freeze([
  'latitude', 'longitude', 'irradiancia_kwh_kwp_dia', 'fonte_irradiancia',
  'geocoding_origem', 'geocoding_confianca', 'geocodificado_em', 'ponto_confirmado',
])

/** Parte de `dimensionamento` que vale para o grupo. */
export function dimensionamentoDoGrupo(dados) {
  if (!dados || typeof dados !== 'object') return {}
  return Object.fromEntries(Object.entries(dados)
    .filter(([k, v]) => v !== undefined && !CAMPOS_DIM_DA_OPCAO.includes(k)))
}

/** Parte de `localizacao` que vale para o grupo. */
export function localizacaoDoGrupo(dados) {
  if (!dados || typeof dados !== 'object') return {}
  return Object.fromEntries(CAMPOS_LOCAL_DO_GRUPO
    .filter((k) => dados[k] !== undefined)
    .map((k) => [k, dados[k]]))
}

const positivo = (v) => {
  const n = Number(v)
  return v !== null && v !== undefined && v !== '' && Number.isFinite(n) && n > 0 ? n : null
}

/**
 * Resumo energético do KIT da opção, frente à necessidade do grupo.
 *
 *   potencia_kwp            Σ (quantidade × W) dos módulos ÷ 1000
 *   geracao_mensal_kwh      kWp do kit × (geração ÷ potência da necessidade)
 *   atendimento_pct         kWp do kit ÷ kWp necessário
 *
 * A geração usa a produtividade (kWh por kWp) que o motor calculou para a
 * necessidade — mesmo HSP e mesma eficiência, porque é o mesmo lugar. Sem módulo
 * com quantidade e potência, ou sem necessidade calculada, o campo fica `null`:
 * nada é estimado sem fonte.
 */
export function resumoEnergeticoDoKit({ modulos = [], dimensionamento = null } = {}) {
  const lista = Array.isArray(modulos) ? modulos : []
  const validos = lista.filter((m) => positivo(m?.quantidade) !== null && positivo(m?.potencia_w) !== null)
  const potenciaKwp = lista.length > 0 && validos.length === lista.length
    ? Math.round(validos.reduce((s, m) => s + positivo(m.quantidade) * positivo(m.potencia_w), 0)) / 1000
    : null

  const necKwp = positivo(dimensionamento?.potencia_kwp)
  const necMensal = positivo(dimensionamento?.geracao_mensal_kwh)
  const produtividade = necKwp !== null && necMensal !== null ? necMensal / necKwp : null

  return {
    potencia_kwp: potenciaKwp,
    geracao_mensal_kwh: potenciaKwp !== null && produtividade !== null
      ? Math.round(potenciaKwp * produtividade) : null,
    necessidade_kwp: necKwp,
    atendimento_pct: potenciaKwp !== null && necKwp !== null
      ? Math.round((potenciaKwp / necKwp) * 100) : null,
  }
}
