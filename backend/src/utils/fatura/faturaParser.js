/**
 * faturaParser.js — Sprint 8.5
 * Parser PURO de texto de fatura para o modelo universal. Não chama IA, não
 * acessa banco. Faz extração heurística + validação básica e devolve estrutura
 * normalizada com `{valor, fonte, confianca}` por campo.
 */
import { ALIASES, _normalizar, indiceDoPrimeiroAlias, temAlias } from './faturaAliases.js'
import { extrairGrupoA as extrairGrupoAEstruturado } from '../../dominio/fatura/textoFatura.js'

const MESES_PT = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ']

/** Cria um campo no formato universal {valor, fonte, confianca}. */
export function campo(valor, fonte = 'PDF', confianca = 0.7) {
  return { valor: valor ?? null, fonte, confianca: valor == null ? 0 : confianca }
}

// Extrai o primeiro número (suporta vírgula como decimal BR) próximo à posição `idx`.
// Tenta primeiro a forma BR COM separador de milhar (1.234,56); se não, número simples (8500 ou 850,5).
function _numProximo(texto, idx, janela = 80) {
  if (idx < 0) return null
  const trecho = texto.slice(idx, idx + janela)
  // BR com milhar exige PELO MENOS um separador para evitar capturar "850" em "8500".
  const m = trecho.match(/(\d{1,3}(?:[.\s]\d{3})+(?:,\d+)?|\d+(?:,\d+)?)/)
  if (!m) return null
  const num = parseFloat(m[1].replace(/\s|\./g, '').replace(',', '.'))
  return Number.isFinite(num) ? num : null
}

/** Tipo de ligação por palavra-chave (monofásico/bifásico/trifásico). */
export function detectarLigacao(texto) {
  const t = _normalizar(texto)
  if (t.includes('trifasico')) return { tipo: 'trifasico', confianca: 0.95 }
  if (t.includes('bifasico')) return { tipo: 'bifasico', confianca: 0.95 }
  if (t.includes('monofasico')) return { tipo: 'monofasico', confianca: 0.95 }
  return { tipo: null, confianca: 0 }
}

/**
 * Extrai histórico de consumo (mínimo: tentar 12 meses).
 * Procura padrões: "JAN/26 450" | "FEV 26 480" | "Jan/2026 450".
 * Devolve array de { mes, ano, kwh } e flags { meses_repetidos, mes_zerado, historico_incompleto }.
 */
export function extrairHistorico(texto) {
  const t = String(texto || '')
  const regex = /\b(JAN|FEV|MAR|ABR|MAI|JUN|JUL|AGO|SET|OUT|NOV|DEZ)[\/\s.-]?(\d{2,4})[^\d]{0,12}(\d{1,3}(?:[.\s]\d{3})*(?:,\d+)?)/gi
  const itens = []
  let m
  while ((m = regex.exec(t)) !== null) {
    const mes = m[1].toUpperCase()
    let ano = m[2]
    if (ano.length === 2) ano = '20' + ano
    const kwh = parseFloat(m[3].replace(/\s|\./g, '').replace(',', '.'))
    if (Number.isFinite(kwh)) itens.push({ mes, ano: Number(ano), kwh })
    if (itens.length >= 24) break // limite segurança
  }

  // Deduplica (mes+ano) mantendo a primeira ocorrência (concessionária pode imprimir 2x).
  const chave = (x) => `${x.mes}/${x.ano}`
  const vistos = new Set()
  const dedup = []
  for (const it of itens) {
    const k = chave(it)
    if (!vistos.has(k)) { vistos.add(k); dedup.push(it) }
  }

  const meses_repetidos = itens.length !== dedup.length
  const mes_zerado = dedup.some((x) => x.kwh === 0)
  const historico_incompleto = dedup.length < 12

  return { itens: dedup, meses_repetidos, mes_zerado, historico_incompleto }
}

/** Estatísticas do histórico (média/maior/menor). */
export function analisarHistorico(itens) {
  const arr = (itens || []).map((x) => x.kwh).filter((n) => Number.isFinite(n))
  if (!arr.length) return { consumo_medio_12m: null, maior_consumo: null, menor_consumo: null }
  const soma = arr.reduce((s, n) => s + n, 0)
  return {
    consumo_medio_12m: Number((soma / arr.length).toFixed(2)),
    maior_consumo: Math.max(...arr),
    menor_consumo: Math.min(...arr),
  }
}

/** Detecta presença de GD/SCEE e estima energia injetada (se mencionada). */
export function detectarGD(texto) {
  const possui = temAlias(texto, 'gd')
  if (!possui) return { possui_gd: false, energia_injetada: null, alerta: null, confianca: 0.95 }
  // Tenta primeiro "injetada" (mais específico p/ GD); fallback "compensada".
  const t = String(texto || '')
  const numRe = '(\\d{1,3}(?:[.\\s]\\d{3})+(?:,\\d+)?|\\d+(?:,\\d+)?)'
  let m = t.match(new RegExp(`injetada[^\\d]{0,40}${numRe}`, 'i'))
  if (!m) m = t.match(new RegExp(`compensada[^\\d]{0,40}${numRe}`, 'i'))
  const injetada = m ? parseFloat(m[1].replace(/\s|\./g, '').replace(',', '.')) : null
  return {
    possui_gd: true,
    energia_injetada: Number.isFinite(injetada) ? injetada : null,
    alerta: 'GD detectada — NÃO usar energia injetada como consumo no dimensionamento.',
    confianca: injetada != null ? 0.85 : 0.7,
  }
}

/** Grupo A (clientes grandes): demanda contratada/medida/ponta + ultrapassagem + reativo. */
export function extrairGrupoA(texto) {
  const t = _normalizar(texto)
  const get = (alias) => _numProximo(t, indiceDoPrimeiroAlias(t, alias))
  const dadosA = {
    demanda_contratada: get('demanda_contratada'),
    demanda_medida:     get('demanda_medida'),
    demanda_ponta:      get('demanda_ponta'),
    demanda_fora_ponta: get('demanda_fora_ponta'),
    consumo_ponta:      get('consumo_ponta'),
    consumo_fora_ponta: get('consumo_fora_ponta'),
    energia_reativa:    get('energia_reativa'),
    fator_potencia:     get('fator_potencia'),
    ultrapassagem:      get('ultrapassagem'),
  }
  // Detecta modalidade (verde / azul).
  let modalidade = null
  if (t.includes('thb azul') || /\bmodalidade(?:\s+tarifaria)?\s+azul/.test(t)) modalidade = 'azul'
  else if (t.includes('thb verde') || /\bmodalidade(?:\s+tarifaria)?\s+verde/.test(t)) modalidade = 'verde'

  if (!modalidade) {
    const h = t.match(/horo[- ]?sazonal\s+(verde|azul)/)
    if (h) modalidade = h[1]
  }

  // Layout estruturado (Cosern): linhas do quadro de itens e do medidor. Quando existe, vale mais
  // que a heurística por alias, que pegava o eixo do gráfico (75) como demanda medida, o número
  // da nota fiscal como UC e "102" (leitura do medidor) como energia reativa.
  const g = extrairGrupoAEstruturado(String(texto || '').split('\n').map((l) => l.trim()))
  // Só com as LINHAS estruturadas (tabela do medidor / item de demanda faturada): "Demanda contratada 75 kW"
  // em texto livre continua pela heurística por alias.
  const estruturado = g.consumoAtivoTotalKwh != null || g.demandaFaturadaKw != null
  if (estruturado) {
    const reativoExc = g.reativoExcedentePontaKvarh == null && g.reativoExcedenteForaPontaKvarh == null ? null
      : (g.reativoExcedentePontaKvarh ?? 0) + (g.reativoExcedenteForaPontaKvarh ?? 0)
    const maxMed = Math.max(g.demandaMedidaPontaKw ?? 0, g.demandaMedidaForaPontaKw ?? 0)
    const novo = {
      demanda_contratada: g.demandaContratadaKw,
      demanda_medida: maxMed > 0 ? maxMed : null,
      demanda_ponta: g.demandaMedidaPontaKw,
      demanda_fora_ponta: g.demandaMedidaForaPontaKw,
      consumo_ponta: g.consumoAtivoPontaKwh,
      consumo_fora_ponta: g.consumoAtivoForaPontaKwh,
      energia_reativa: reativoExc,
      fator_potencia: g.fatorPotenciaMedido,
      ultrapassagem: g.ultrapassagemKw,
    }
    // Valor estruturado vence; onde ele não achou, fica o da heurística.
    for (const [k, v] of Object.entries(novo)) if (v != null) dadosA[k] = v
  }
  const ehGrupoA = estruturado || Object.values(dadosA).some((v) => v != null) || /\bgrupo\s+a\b/.test(t)
  return { eh_grupo_a: ehGrupoA, modalidade, ...dadosA }
}

/**
 * Parser principal: recebe `texto` cru e devolve a estrutura FaturaEnergia normalizada.
 * Cada campo carrega {valor, fonte, confianca}. Não chama IA. Não acessa banco.
 *
 * @param {string} texto
 * @param {object} [opts] { fonte: 'PDF'|'OCR'|'Manual', concessionaria?: string }
 */
export function parsearFatura(texto, opts = {}) {
  const fonte = opts.fonte || 'PDF'
  const t = String(texto || '')
  const tnorm = _normalizar(t)

  const lig = detectarLigacao(t)
  const hist = extrairHistorico(t)
  const ana = analisarHistorico(hist.itens)
  const gd = detectarGD(t)
  const grpA = extrairGrupoA(t)

  const ucIdx = indiceDoPrimeiroAlias(tnorm, 'numero_uc')
  // Rótulo + UC formatada (N.NNN.NNN.NNN-NN ou NNN.NNN.NNN-NN) tem prioridade: o primeiro número
  // de 6–15 dígitos depois do rótulo pode ser a nota fiscal, o medidor ou o código de débito.
  const ucFormatada = t.match(/N[ÚU]MERO\s+DA\s+UNIDADE\s+CONSUMIDORA\s*:?\s*(\d{1,3}(?:\.\d{3}){2,3}-\d{2})\b/i)
  const numUcMatch = ucFormatada ? [null, ucFormatada[1]]
    : (ucIdx >= 0 ? t.slice(ucIdx).match(/\b(\d{6,15})\b/) : null)
  const numUc = numUcMatch ? numUcMatch[1] : null

  // Consumo atual (kWh) — próximo do alias.
  const consumoIdx = indiceDoPrimeiroAlias(tnorm, 'consumo_kwh')
  // Grupo A: o consumo do ciclo é ponta + fora da ponta MEDIDOS (o primeiro número perto do alias
  // era o faturado da ponta, 243,95 — 0,7 % do consumo).
  const somaPostos = (grpA.consumo_ponta ?? 0) + (grpA.consumo_fora_ponta ?? 0)
  const consumoKwh = grpA.eh_grupo_a && (grpA.consumo_ponta != null || grpA.consumo_fora_ponta != null)
    ? somaPostos : _numProximo(tnorm, consumoIdx)

  // CPF/CNPJ por regex (com ou sem máscara).
  // CNPJ rotulado do cliente primeiro (mascarado pela distribuidora → não é documento válido: null).
  // O primeiro CNPJ do texto é o da DISTRIBUIDORA (e a UC "7.654.321.098-76" contém um falso CPF).
  const cnpjCliente = t.split('\n').filter((l) => !/COMPANHIA|BENEFICI[ÁA]RIO|PAGADOR/i.test(l))
    .map((l) => l.match(/CNPJ\s*:\s*(\d{2}\.\d{3}\.[\d*]{3}\/[\d*]{4}-[\d*]{2})/i)).find(Boolean)
  const semUc = t.replace(/\d{1,3}(?:\.\d{3}){2,3}-\d{2}(?=\s*(?:\n|$))/g, ' ')
  const cpfCnpjMatch = cnpjCliente ?? semUc.match(/(?<![\d.])(\d{3}\.\d{3}\.\d{3}-\d{2}|\d{11}|\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}|\d{14})(?![\d-])/)
  const cpfCnpjBruto = cpfCnpjMatch ? cpfCnpjMatch[1] : null
  const cpfCnpj = cpfCnpjBruto && !cpfCnpjBruto.includes('*') ? cpfCnpjBruto : null

  // CEP.
  const cepMatch = t.match(/\b(\d{5})-?(\d{3})\b/)
  const cep = cepMatch ? `${cepMatch[1]}-${cepMatch[2]}` : null

  return {
    cliente: {
      nome:        campo(null, fonte, 0),    // melhor preenchido por Gemini ou linha rotulada
      cpf_cnpj:    campo(cpfCnpj, fonte, cpfCnpj ? 0.85 : 0),
      endereco:    campo(null, fonte, 0),
      cidade:      campo(null, fonte, 0),
      uf:          campo(null, fonte, 0),
      cep:         campo(cep, fonte, cep ? 0.9 : 0),
    },
    unidade_consumidora: {
      concessionaria: campo(opts.concessionaria || null, fonte, opts.concessionaria ? 0.9 : 0),
      numero_uc:      campo(numUc, fonte, numUc ? 0.85 : 0),
      conta_contrato: campo(null, fonte, 0),
      instalacao:     campo(numUc, fonte, numUc ? 0.6 : 0),
      medidor:        campo(null, fonte, 0),
    },
    classificacao: {
      grupo:                campo(grpA.eh_grupo_a ? 'A' : 'B', fonte, 0.7),
      subgrupo:             campo(null, fonte, 0),
      classe:               campo(null, fonte, 0),
      modalidade_tarifaria: campo(grpA.modalidade, fonte, grpA.modalidade ? 0.85 : 0),
    },
    ligacao: {
      tipo:            campo(lig.tipo, fonte, lig.confianca),
      tensao_nominal:  campo(null, fonte, 0),
    },
    historico_consumo: hist.itens,
    analise: ana,

    grupo_a: grpA.eh_grupo_a ? {
      demanda_contratada: campo(grpA.demanda_contratada, fonte, grpA.demanda_contratada != null ? 0.8 : 0),
      demanda_medida:     campo(grpA.demanda_medida, fonte, grpA.demanda_medida != null ? 0.8 : 0),
      consumo_ponta:      campo(grpA.consumo_ponta, fonte, grpA.consumo_ponta != null ? 0.8 : 0),
      consumo_fora_ponta: campo(grpA.consumo_fora_ponta, fonte, grpA.consumo_fora_ponta != null ? 0.8 : 0),
      demanda_ponta:      campo(grpA.demanda_ponta, fonte, grpA.demanda_ponta != null ? 0.8 : 0),
      demanda_fora_ponta: campo(grpA.demanda_fora_ponta, fonte, grpA.demanda_fora_ponta != null ? 0.8 : 0),
      energia_reativa:    campo(grpA.energia_reativa, fonte, grpA.energia_reativa != null ? 0.7 : 0),
      fator_potencia:     campo(grpA.fator_potencia, fonte, grpA.fator_potencia != null ? 0.7 : 0),
      ultrapassagem:      campo(grpA.ultrapassagem, fonte, grpA.ultrapassagem != null ? 0.7 : 0),
      modalidade:         campo(grpA.modalidade, fonte, grpA.modalidade ? 0.85 : 0),
    } : null,

    geracao_existente: {
      possui_gd:        campo(gd.possui_gd, fonte, gd.confianca),
      energia_injetada: campo(gd.energia_injetada, fonte, gd.energia_injetada != null ? gd.confianca : 0),
      creditos:         campo(null, fonte, 0),
      compensacao:      campo(null, fonte, 0),
      alerta:           gd.alerta,
    },

    consumo_atual_kwh: campo(consumoKwh, fonte, consumoKwh != null ? 0.75 : 0),

    flags: {
      meses_repetidos: hist.meses_repetidos,
      mes_zerado: hist.mes_zerado,
      historico_incompleto: hist.historico_incompleto,
      possui_gd: gd.possui_gd,
      grupo_a: grpA.eh_grupo_a,
    },
  }
}
