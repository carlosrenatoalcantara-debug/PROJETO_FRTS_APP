/**
 * textosProposta.js — FV-ORC-001 (b)
 *
 * Textos-padrão da proposta de grupo, por seção, editáveis em Configurações
 * (`EmpresaConfig.textos_proposta_fv`). O padrão é o texto do modelo aprovado;
 * o que a empresa gravar substitui a seção inteira.
 *
 * Valores variáveis entram por marcador, preenchidos por proposta:
 *   {distribuidora}  {entrega}  {instalacao}  {pagamento}  {garantia_servico}
 * Marcador sem valor vira "—" e é listado em `faltando` — nunca some calado.
 *
 * Puro: sem I/O.
 */

/** Ordem e títulos das seções. `grupo` = página onde aparecem. */
export const SECOES = Object.freeze([
  { id: 'kit', grupo: 'condicoes', titulo: 'Kit de equipamentos' },
  { id: 'entrega', grupo: 'condicoes', titulo: 'Entrega e instalação' },
  { id: 'integracao', grupo: 'condicoes', titulo: 'Integração Forte Solar' },
  { id: 'gerais', grupo: 'condicoes', titulo: 'Condições gerais e ressalvas' },
  { id: 'escopo', grupo: 'condicoes', titulo: 'Escopo dos serviços Forte Solar' },
  { id: 'garantias', grupo: 'condicoes', titulo: 'Garantias e responsabilidades' },
  { id: 'monitoramento', grupo: 'monitoramento', titulo: 'Monitoramento gratuito do fabricante' },
  { id: 'internet', grupo: 'monitoramento', titulo: 'Internet e suporte de conectividade' },
  { id: 'manutencao', grupo: 'monitoramento', titulo: 'Manutenção preventiva e limpeza dos módulos' },
  { id: 'plano_opcional', grupo: 'monitoramento', titulo: 'Plano opcional Forte Solar · monitoramento e manutenção' },
])

/** Marcadores aceitos nos textos; o editor e a validação usam esta lista. */
export const MARCADORES = Object.freeze({
  distribuidora: 'Distribuidora do projeto',
  entrega: 'Local de entrega do kit',
  instalacao: 'Local de instalação',
  pagamento: 'Condição de pagamento (montada a partir dos valores abaixo)',
  garantia_servico: 'Garantia do serviço de instalação',
})

export const TEXTOS_PADRAO = Object.freeze({
  kit: 'Os valores dos kits apresentados consideram pagamento à vista, diretamente à distribuidora. Também poderá haver parcelamento no cartão ou financiamento, com os acréscimos financeiros próprios da modalidade escolhida.',
  entrega: 'Local de entrega dos kits: {entrega}. Local de instalação: {instalacao}. Prazos e condições logísticas devem ser confirmados no fechamento de cada alternativa.',
  integracao: 'O valor da Integração Forte Solar está indicado no quadro de investimento de cada alternativa. Condição de pagamento: {pagamento}',
  gerais: 'Os valores e prazos estão sujeitos à confirmação de estoque e condições comerciais no fechamento. A instalação depende de vistoria técnica, avaliação do local de implantação, fundações/estrutura, aterramento, padrão de entrada, condições de conexão e aprovação da {distribuidora}. A potência em kWp não representa geração garantida.',
  escopo: 'Elaboração dos projetos e documentação técnica; solicitação e acompanhamento da homologação junto à {distribuidora}; execução e montagem eletromecânica; comissionamento, testes e entrega técnica; fornecimento dos materiais elétricos e infraestrutura previstos no escopo. Inclui taxas de CRT e custos técnicos necessários à emissão/registro da responsabilidade técnica, conforme aplicável.',
  garantias: 'As garantias dos módulos e inversores seguem os termos de seus respectivos fabricantes. A garantia dos serviços de instalação Forte Solar é de {garantia_servico}. A configuração final, incluindo distribuição dos módulos, strings, proteções, cabos, aterramento e compatibilidade de tensão e corrente, será validada no projeto executivo com base nas fichas técnicas exatas.',
  monitoramento: 'O fabricante do inversor disponibiliza gratuitamente a plataforma de monitoramento da usina. O proprietário deverá disponibilizar internet no local e acompanhar regularmente os indicadores de geração, disponibilidade e funcionamento pela plataforma do fabricante.',
  internet: 'O cliente deverá disponibilizar Wi-Fi 2,4 GHz, com sinal mínimo de 50% no ponto do inversor/equipamento de comunicação. No dia da instalação, a equipe fará o apontamento na rede fornecida. Mudanças de senha, plano/operadora, roteador, repetidor, nome da rede ou configuração equivalente podem exigir novo apontamento. A orientação remota da Forte Solar poderá ser feita sem custo. Se for necessária visita presencial para restabelecer a conexão, serão cobrados deslocamento e visita técnica, inclusive durante a garantia dos equipamentos, pois se trata da infraestrutura de internet do imóvel, não de defeito do equipamento.',
  manutencao: 'Recomenda-se revisão elétrica preventiva pelo menos uma vez por ano, incluindo conexões, cabos, proteções, aterramento, estruturas e inversores. A frequência de lavagem depende das condições ambientais, como poeira, resíduos de pássaros e outras sujidades. Durante a revisão elétrica, a equipe avaliará visualmente os módulos e indicará a lavagem quando necessária.',
  plano_opcional: 'Mediante contratação à parte, inclui acompanhamento remoto da usina, limpeza dos módulos e mão de obra de manutenção elétrica preventiva e corretiva. Não inclui peças, componentes ou materiais (ex.: disjuntores e barramentos), nem reparos de inversores fora da garantia do fabricante; esses itens serão avaliados e cobrados separadamente. Serviço facultativo, não incluso nesta proposta.',
})

/** Valores comerciais padrão do modelo — editáveis junto com os textos. */
export const VALORES_PADRAO = Object.freeze({
  pagamento: Object.freeze({
    entrada_r: 1000,
    marcos: Object.freeze([
      Object.freeze({ descricao: 'na entrega das placas', pct: 50 }),
      Object.freeze({ descricao: 'na conclusão da instalação', pct: 50 }),
    ]),
  }),
  garantia_servico: '1 ano',
})

const brl = (v) => `R$ ${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const extenso = { 1: 'uma', 2: 'duas', 3: 'três', 4: 'quatro', 5: 'cinco' }

/**
 * "R$ 1.000,00 de entrada na assinatura do contrato; o saldo restante será pago
 * em duas etapas iguais, sendo 50% na entrega das placas e 50% na conclusão…"
 * @returns {string|null} null se a configuração for inválida
 */
export function textoDoPagamento(pagamento) {
  const p = pagamento ?? {}
  const entrada = Number(p.entrada_r ?? 0)
  const marcos = Array.isArray(p.marcos) ? p.marcos : []
  if (!Number.isFinite(entrada) || entrada < 0) return null
  const pcts = marcos.map((m) => Number(m?.pct))
  if (marcos.length > 0 && (pcts.some((x) => !Number.isFinite(x) || x <= 0)
    || Math.abs(pcts.reduce((a, b) => a + b, 0) - 100) > 0.001)) return null
  const partes = []
  if (entrada > 0) partes.push(`${brl(entrada)} de entrada na assinatura do contrato`)
  if (marcos.length > 0) {
    const iguais = pcts.every((x) => x === pcts[0])
    const n = extenso[marcos.length] ?? String(marcos.length)
    const lista = marcos.map((m, i) => `${String(pcts[i]).replace('.', ',')}% ${m.descricao ?? ''}`.trim())
    const ultima = lista.length > 1 ? `${lista.slice(0, -1).join(', ')} e ${lista.at(-1)}` : lista[0]
    const etapas = marcos.length === 1 ? 'em uma etapa' : `em ${n} etapas${iguais ? ' iguais' : ''}`
    partes.push(`${entrada > 0 ? 'o saldo restante' : 'o valor'} será pago ${etapas}, sendo ${ultima}`)
  }
  if (partes.length === 0) return null
  const t = partes.join('; ')
  return `${t.charAt(0).toUpperCase()}${t.slice(1)}.`
}

/**
 * Mescla o que a empresa gravou com o padrão e preenche os marcadores.
 *
 * @param {object|null} gravado  `EmpresaConfig.textos_proposta_fv`
 *   { secoes?: {[id]: string}, pagamento?: {...}, garantia_servico?: string }
 * @param {object} valores  { distribuidora, entrega, instalacao }
 * @returns {{ secoes: Array<{id,grupo,titulo,texto}>, faltando: string[] }}
 */
export function resolverTextos(gravado, valores = {}) {
  const g = gravado && typeof gravado === 'object' ? gravado : {}
  const pagamento = textoDoPagamento(g.pagamento ?? VALORES_PADRAO.pagamento)
  const mapa = {
    distribuidora: valores.distribuidora ?? null,
    entrega: valores.entrega ?? null,
    instalacao: valores.instalacao ?? null,
    pagamento,
    garantia_servico: (typeof g.garantia_servico === 'string' && g.garantia_servico.trim())
      ? g.garantia_servico.trim() : VALORES_PADRAO.garantia_servico,
  }
  const faltando = new Set()
  const secoes = SECOES.map((s) => {
    const proprio = g.secoes?.[s.id]
    const base = typeof proprio === 'string' && proprio.trim() ? proprio : TEXTOS_PADRAO[s.id]
    const texto = base.replace(/\{(\w+)\}/g, (_, k) => {
      const v = mapa[k]
      if (v === null || v === undefined || v === '') { faltando.add(k); return '—' }
      return String(v)
    })
    return { ...s, texto }
  })
  return { secoes, faltando: [...faltando] }
}

/**
 * Validação do que chega em PUT /api/empresa → `textos_proposta_fv`.
 * @returns {{ok:true}|{ok:false, erro:string}}
 */
export function validarTextosProposta(t) {
  if (t === undefined) return { ok: true }
  const erro = (m) => ({ ok: false, erro: `textos_proposta_fv: ${m}` })
  if (t === null || typeof t !== 'object' || Array.isArray(t)) return erro('deve ser um objeto.')
  if ('secoes' in t) {
    if (t.secoes === null || typeof t.secoes !== 'object' || Array.isArray(t.secoes)) return erro('secoes deve ser um objeto.')
    const ids = new Set(SECOES.map((s) => s.id))
    for (const [k, v] of Object.entries(t.secoes)) {
      if (!ids.has(k)) return erro(`seção desconhecida "${k}".`)
      if (v !== null && typeof v !== 'string') return erro(`seção "${k}" deve ser texto.`)
      if (typeof v === 'string' && v.length > 4000) return erro(`seção "${k}" passa de 4000 caracteres.`)
      // Marcador que não existe sairia como "—" na proposta: recusa na hora de gravar.
      for (const m of String(v ?? '').matchAll(/\{(\w+)\}/g)) {
        if (!(m[1] in MARCADORES)) return erro(`seção "${k}" usa o marcador desconhecido {${m[1]}}.`)
      }
    }
  }
  if ('pagamento' in t && t.pagamento !== null && textoDoPagamento(t.pagamento) === null) {
    return erro('pagamento inválido: entrada ≥ 0 e marcos com % > 0 somando 100.')
  }
  if ('garantia_servico' in t && t.garantia_servico !== null && typeof t.garantia_servico !== 'string') {
    return erro('garantia_servico deve ser texto.')
  }
  return { ok: true }
}

export default { SECOES, MARCADORES, TEXTOS_PADRAO, VALORES_PADRAO, textoDoPagamento, resolverTextos, validarTextosProposta }
