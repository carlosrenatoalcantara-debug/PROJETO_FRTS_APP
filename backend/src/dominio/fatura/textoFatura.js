/**
 * textoFatura — extração DETERMINÍSTICA dos dados de uma fatura a partir do
 * TEXTO (pdf-parse). Puro: sem I/O, sem IA, sem Express.
 *
 * Saiu de controllers/faturaController.js sem mudança de comportamento, para ser
 * testável com fixture sintética (nenhuma fatura real entra no repositório).
 */
import { obterIrradianciaCity, obterIrradianciaFallback } from '../../data/irradianciaRN.js'

/**
 * Texto de OCR (foto da conta) → o mesmo formato de linhas do pdf-parse:
 * sem linhas em branco e sem o "lixo" curto que o OCR cola depois de um número
 * ("001.234.567-89 À '"). Puro.
 */
export function normalizarTextoOCR(texto) {
  return String(texto || '')
    .split('\n')
    .map((l) => l.replace(/\s+$/, '').replace(/(\d)(?:\s+[^\s\d]{1,2})+$/u, '$1').trim()
      // Histórico: o OCR enxerta um caractere entre o mês e o ano ("MARZ26", "AGO?26").
      .replace(/^(JAN|FEV|MAR|ABR|MAI|JUN|JUL|AGO|SET|OUT|NOV|DEZ)[^\d\s](\d{2}\s)/i, '$1$2'))
    .filter(Boolean)
    .join('\n')
}

/** Texto da fatura → objeto devolvido por POST /api/fatura/extrair (caminho PDF). */
export function extrairDadosDoTexto(textoOriginal) {
  const linhas = textoOriginal.split('\n').map(l => l.trim())
  const texto = textoOriginal.toLowerCase()
  const distribuidora = extrairDistribuidora(textoOriginal)
  const historico = extrairHistorico12Meses(linhas)
  const classificacao = extrairClassificacao(linhas, textoOriginal)
  const ehGrupoA = /^A/i.test(classificacao ?? '')
  const tipoLigacao = extrairTipoLigacao(linhas, textoOriginal, distribuidora, ehGrupoA)
  const cidade = extrairCidade(linhas)
  const estado = extrairEstado(linhas)

  // Calcula dados para auto-preenchimento
  const { fase, tensao } = extrairFaseETensao(tipoLigacao, { grupoA: ehGrupoA })
  const grupoTarifario = mapeiaGrupoTarifario(classificacao)
  const irradiancia = obterIrradianciaCity(cidade, estado) || obterIrradianciaFallback(estado)
  const grupoA = ehGrupoA ? extrairGrupoA(linhas) : null
  const avisos = []
  if (grupoA) {
    if (!historico) avisos.push('Grupo A: o histórico de 12 meses da fatura é um gráfico, sem valores no texto. Consumo e média saem do ciclo lido; confira com as faturas anteriores.')
    if (!tensao) avisos.push('Grupo A: a fatura não informa a tensão de atendimento (média tensão). Preencha na homologação.')
  }

  const numeroCliente = extrairNumeroCliente(linhas)
  // A UC atual (NNN.NNN.NNN-NN) tem o formato de um CPF: se o CPF impresso veio
  // mascarado ou ilegível (OCR), o achado "CPF completo no texto" seria a UC.
  const docBruto = extrairCpfCnpj(linhas, textoOriginal)
  const dados = {
    nome:            extrairNomeCliente(linhas),
    ...separarDocumentoMascarado(numeroCliente && docBruto === numeroCliente ? null : docBruto),
    numeroCliente,
    codigoInstalacao:extrairCodigoInstalacao(linhas),
    endereco:        extrairEnderecoCliente(linhas),
    bairro:          extrairBairro(linhas),
    cep:             extrairCep(linhas),
    cidade,
    estado,
    distribuidora,
    classificacao,
    subgrupo:        extrairSubgrupo(linhas, textoOriginal),
    tipoLigacao,
    consumoKwh:      historico?.mediaAnual || grupoA?.consumoAtivoTotalKwh || extrairConsumo(texto),
    mediaAnual:      historico?.mediaAnual || null,
    historico12Meses:historico?.historico || null,
    periodoMeses:    historico?.periodoMeses || null,
    valorR:          extrairValor(linhas, texto),
    valorKwh:        extrairValorKwh(linhas) ?? grupoA?.tarifaForaPontaKwh ?? null,
    // Dados auto-preenchimento etapa 2
    grupoTarifario,
    fase,
    tensao,
    irradiancia,
    // Grupo A (A1–A4/AS): demanda, postos horários, reativo, tarifas. null em Grupo B.
    modalidadeTarifaria: grupoA ? extrairModalidadeTarifaria(linhas) : null,
    demandaContratadaKw: grupoA?.demandaContratadaKw ?? null,
    consumoOrigem:   historico ? 'historico' : (grupoA?.consumoAtivoTotalKwh ? 'ciclo_fatura' : null),
    grupoA,
    avisos,
  }
  return dados
}

// ─── HELPERS ──────────────────────────────────────────────────────────────────

// Retorna o índice da linha que contém o padrão, ou -1
function findLine(linhas, padrao) {
  return linhas.findIndex(l => padrao.test(l))
}

// Retorna o conteúdo da próxima linha não vazia após o índice
function nextLine(linhas, idx) {
  for (let i = idx + 1; i < linhas.length; i++) {
    if (linhas[i].trim()) return linhas[i].trim()
  }
  return null
}

// ─── DADOS DO CLIENTE ────────────────────────────────────────────────────────

function extrairNomeCliente(linhas) {
  // Padrão COSERN e similares: rótulo "NOME DO CLIENTE:" na linha N, nome na linha N+1
  const idx = findLine(linhas, /^NOME\s*DO\s*CLIENTE\s*:?\s*$/i)
  if (idx >= 0) {
    const nome = nextLine(linhas, idx)
    if (nome && nome.length > 3 && !/^CPF|^CNPJ|^END/i.test(nome)) return nome
  }

  // Rótulo e nome na mesma linha: "NOME DO CLIENTE: João Silva"
  for (const linha of linhas) {
    const m = linha.match(/NOME\s*DO\s*CLIENTE\s*:\s*(.{4,})/i)
    if (m) return m[1].trim()
  }

  return null
}

/**
 * CPF/CNPJ com "*" é o documento MASCARADO pela distribuidora (ex.:
 * 123.4**.***-**). Não é documento válido e não pode ir para `cpf_cnpj`:
 * volta em `cpfCnpjMascarado`, só para a tela avisar e o operador completar.
 * Nenhum campo novo no banco — é só resposta da API.
 */
export function separarDocumentoMascarado(doc) {
  if (typeof doc !== 'string' || doc.trim() === '') return { cpfCnpj: null, cpfCnpjMascarado: null }
  if (doc.includes('*')) return { cpfCnpj: null, cpfCnpjMascarado: doc.trim() }
  return { cpfCnpj: doc.trim(), cpfCnpjMascarado: null }
}

function extrairCpfCnpj(linhas, textoOriginal) {
  // CPF parcialmente mascarado: 000.0**.***-** ou completo
  for (const linha of linhas) {
    const m = linha.match(/CPF\s*:?\s*([\d.*]{3}\.[\d.*]{3}\.[\d.*]{3}-[\d.*]{2})/i)
    if (m) return m[1]
  }
  // CNPJ do cliente, rotulado ("CNPJ: 12.345.***/****-**"), completo ou mascarado.
  // Só a linha do cliente: a da distribuidora vem sem rótulo de cliente e é descartada abaixo.
  for (const linha of linhas) {
    if (/COMPANHIA|BENEFICI[ÁA]RIO|PAGADOR/i.test(linha)) continue
    const m = linha.match(/CNPJ\s*:\s*(\d{2}\.\d{3}\.[\d*]{3}\/[\d*]{4}-[\d*]{2})/i)
    if (m) return m[1]
  }
  // O texto sem a UC: "7.654.321.098-76" contém "654.321.098-76", que NÃO é CPF.
  const semUc = textoOriginal.replace(/\d{1,3}(?:\.\d{3}){2,3}-\d{2}(?=\s*(?:\n|$))/g, ' ')
  const cpfs = [...semUc.matchAll(/(?<![\d.])(\d{3}\.\d{3}\.\d{3}-\d{2})(?![\d-])/g)]
  if (cpfs.length > 0) return cpfs[cpfs.length - 1][1]
  // CNPJ - segundo da lista (primeiro é da distribuidora)
  const cnpjs = [...textoOriginal.matchAll(/\b(\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})\b/g)]
  if (cnpjs.length > 1) return cnpjs[1][1]
  if (cnpjs.length === 1) return cnpjs[0][1]
  return null
}

/** UC: NNN.NNN.NNN-NN (3 blocos) ou N.NNN.NNN.NNN-NN (4 blocos, Grupo A). */
const FORMATO_UC = /^\d{1,3}(?:\.\d{3}){2,3}-\d{2}$/

function extrairNumeroCliente(linhas) {
  // Formato ATUAL: rótulo "NÚMERO DA UNIDADE CONSUMIDORA" e o valor
  // NNN.NNN.NNN-NN na mesma linha ou na seguinte. Só aceita esse formato:
  // código de débito (9 dígitos), medidor (10) e chave de acesso (44) ficam
  // na mesma página e não podem ser confundidos com a UC.
  const idxUc = findLine(linhas, /N[ÚU]MERO\s*DA\s*UNIDADE\s*CONSUMIDORA/i)
  if (idxUc >= 0) {
    const mesma = linhas[idxUc].match(/CONSUMIDORA\s*:?\s*(\d{1,3}(?:\.\d{3}){2,3}-\d{2})\b/i)
    if (mesma) return mesma[1]
    const val = nextLine(linhas, idxUc)
    if (val && FORMATO_UC.test(val)) return val
  }

  // Formato LEGADO COSERN: rótulo "CÓDIGO DO CLIENTE" na linha N, número na N+1
  const idx = findLine(linhas, /^C[ÓO]DIGO\s*DO\s*CLIENTE\s*$/i)
  if (idx >= 0) {
    const val = nextLine(linhas, idx)
    if (val && /^\d+$/.test(val.trim())) return val.trim()
  }
  // Na mesma linha ou variações
  for (const linha of linhas) {
    const m = linha.match(/(?:C[ÓO]DIGO|N[ºO°]?\.?)\s*DO\s*CLIENTE[\s:]+(\d{5,15})/i)
    if (m) return m[1]
  }
  return null
}

function extrairCodigoInstalacao(linhas) {
  // "CÓDIGO DA INSTALAÇÃO" → próxima linha
  const idx = findLine(linhas, /^C[ÓO]DIGO\s*DA\s*INSTALA[ÇC][ÃA]O\s*$/i)
  if (idx >= 0) {
    const val = nextLine(linhas, idx)
    if (val && /^\d+$/.test(val.trim())) return val.trim()
  }
  for (const linha of linhas) {
    const m = linha.match(/INSTALA[ÇC][ÃA]O[\s:]+(\d{5,15})/i)
    if (m) return m[1]
  }
  return null
}

// ─── ENDEREÇO ────────────────────────────────────────────────────────────────

function extrairEnderecoCliente(linhas) {
  // Padrão COSERN: rótulo "ENDEREÇO:" na linha N, endereço na N+1
  const idx = findLine(linhas, /^ENDERE[ÇC]O\s*:?\s*$/i)
  if (idx >= 0) {
    const end = nextLine(linhas, idx)
    if (end && end.length > 5) return end
  }
  // "ENDEREÇO: Rua..."
  for (const linha of linhas) {
    const m = linha.match(/^ENDERE[ÇC]O\s*:\s*(.{5,})/i)
    if (m) return m[1].trim()
  }
  return null
}

/**
 * Bairro (2026-12-05): na Cosern o endereço vem em linhas — logradouro, BAIRRO,
 * "CEP CIDADE UF". O bairro é a linha entre o logradouro e a do CEP. Quando o
 * bairro vem na mesma linha do logradouro, não há linha própria: null (a folha
 * de homologação separa ou a Alice digita).
 */
function extrairBairro(linhas) {
  const idx = findLine(linhas, /^ENDERE[ÇC]O\s*:?\s*$/i)
  if (idx < 0) return null
  const naoVazias = []
  for (let i = idx + 1; i < linhas.length && naoVazias.length < 4; i++) if (linhas[i].trim()) naoVazias.push(linhas[i].trim())
  // [logradouro, (bairro), "CEP CIDADE UF", …]
  const iCep = naoVazias.findIndex((l) => /^\d{5}-\d{3}\b/.test(l))
  if (iCep !== 2) return null
  const b = naoVazias[1]
  if (b.length < 2 || b.length > 60 || /\d{3,}|:/.test(b)) return null
  return b.replace(/^BAIRRO\s*:?\s*/i, '').trim() || null
}

function extrairCep(linhas) {
  // Formato "59091-130 NATAL RN" ou "CEP 59091-130"
  for (const linha of linhas) {
    const m = linha.match(/\b(\d{5}-\d{3})\b/)
    if (m) {
      // Ignorar o CEP da distribuidora (Rua Mermoz CEP 59025-250)
      if (linha.toUpperCase().includes('MERMOZ') || linha.toUpperCase().includes('BALDO')) continue
      return m[1]
    }
  }
  return null
}

function extrairCidade(linhas) {
  // Formato "59091-130 NATAL RN"
  for (const linha of linhas) {
    const m = linha.match(/\d{5}-\d{3}\s+([A-ZÁÉÍÓÚÀÂÊÔÃÕÇ][A-ZÁÉÍÓÚÀÂÊÔÃÕÇa-záéíóúàâêôãõç\s]+)\s+([A-Z]{2})$/)
    if (m) {
      if (linha.toUpperCase().includes('MERMOZ') || linha.toUpperCase().includes('BALDO')) continue
      return m[1].trim()
    }
  }
  return null
}

function extrairEstado(linhas) {
  const ufs = ['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO']
  // A UF é a da linha do CEP ("59000-000 CIDADE RN"). Antes pegava o fim de qualquer
  // linha: "RUA X 2145 -PR" (PR = ponto de referência) virava Paraná.
  for (const linha of linhas) {
    if (/MERMOZ|BALDO/i.test(linha)) continue
    const m = linha.match(/^\d{5}-\d{3}\s+.+\s([A-Z]{2})$/)
    if (m && ufs.includes(m[1])) return m[1]
  }
  for (const linha of linhas) {
    if (linha.toUpperCase().includes('MERMOZ')) continue
    const m = linha.match(/\b([A-Z]{2})$/)
    if (m && ufs.includes(m[1])) return m[1]
  }
  return null
}

// ─── CLASSIFICAÇÃO E TIPO ─────────────────────────────────────────────────────

function extrairClassificacao(linhas, textoOriginal) {
  // COSERN: "CLASSIFICAÇÃO: B1 RESIDENCIAL -RESIDENCIAL TIPO DE FORNECIMENTO: ..."
  for (const linha of linhas) {
    const m = linha.match(/CLASSIFICA[ÇC][ÃA]O\s*:\s*(B[1-4]|A[1-4]|A3[Aa]?|AS)\b/i)
    if (m) return m[1].toUpperCase()
  }
  // Texto livre
  const m = textoOriginal.match(/\b(B1|B2|B3|B4|A1|A2|A3[Aa]?|A4|AS)\b/)
  if (m) return m[1].toUpperCase()
  return null
}

function extrairSubgrupo(linhas, textoOriginal) {
  // COSERN: "CLASSIFICAÇÃO: B1 RESIDENCIAL -RESIDENCIAL"
  // Grupo A: a classe vem na linha SEGUINTE ("CLASSIFICAÇÃO: A4 Horo-sazonal Verde" /
  // "INDUSTRIAL -- INDUSTRIAL TIPO DE FORNECIMENTO: ..."). Se há linha de classificação, a classe
  // sai dela e da seguinte — nunca do texto livre (o rodapé tem "Comercial 0800…").
  const iClasse = findLine(linhas, /CLASSIFICA[ÇC][ÃA]O/i)
  if (iClasse >= 0) {
    const trecho = `${linhas[iClasse]} ${linhas[iClasse + 1] || ''}`
    if (/BAIXA\s*RENDA|SOCIAL/i.test(trecho)) return 'Residencial Baixa Renda'
    if (/RESIDENCIAL/i.test(trecho)) return 'Residencial'
    if (/COMERCIAL/i.test(trecho)) return 'Comercial'
    if (/INDUSTRIAL/i.test(trecho)) return 'Industrial'
    if (/RURAL/i.test(trecho)) return 'Rural'
    if (/PODER\s*P[ÚU]BLICO/i.test(trecho)) return 'Poder Público'
    return null
  }
  const tipos = [
    { nome: 'Residencial Baixa Renda', padrao: /BAIXA\s*RENDA|SOCIAL/i },
    { nome: 'Residencial',  padrao: /RESIDENCIAL/i },
    { nome: 'Comercial',    padrao: /COMERCIAL/i },
    { nome: 'Industrial',   padrao: /INDUSTRIAL/i },
    { nome: 'Rural',        padrao: /RURAL/i },
  ]
  for (const { nome, padrao } of tipos) {
    if (padrao.test(textoOriginal)) return nome
  }
  return null
}

/** Modalidade do Grupo A na linha da classificação: "A4 Horo-sazonal Verde" → 'verde'. */
function extrairModalidadeTarifaria(linhas) {
  const i = findLine(linhas, /CLASSIFICA[ÇC][ÃA]O/i)
  if (i < 0) return null
  const l = linhas[i]
  if (/HORO[- ]?SAZONAL\s+VERDE|\bVERDE\b/i.test(l)) return 'verde'
  if (/HORO[- ]?SAZONAL\s+AZUL|\bAZUL\b/i.test(l)) return 'azul'
  if (/CONVENCIONAL/i.test(l)) return 'convencional'
  return null
}

function extrairTipoLigacao(linhas, textoOriginal, distribuidora, grupoA = false) {
  // P1-TENSAO-380V-PARSER-01: detecta voltagem explícita na linha (440V, 380V, 220V, 127V)
  const tensaoNaLinha = (linha) => {
    const m = linha.match(/\b(440|380|220|127)\s*V\b/i)
    return m ? m[1] : null
  }

  // COSERN: "TIPO DE FORNECIMENTO: Conv. Monômia - Trifásico 380V"
  // Verifica a linha com o rótulo E a próxima linha (layout com quebra)
  for (let i = 0; i < linhas.length; i++) {
    if (/TIPO\s*DE\s*FORNECIMENTO/i.test(linhas[i])) {
      const candidatas = [linhas[i], linhas[i + 1] || '']
      for (const l of candidatas) {
        const v = tensaoNaLinha(l)
        if (/TRIF[AÁ]SICO/i.test(l)) return v ? `Trifásico ${v}V` : (grupoA ? 'Trifásico' : 'Trifásico 380V')
        if (/BIF[AÁ]SICO/i.test(l)) return `Bifásico ${v || '220'}V`
        if (/MONOF[AÁ]SICO/i.test(l)) return `Monofásico ${v || '220'}V`
      }
    }
  }

  // Busca livre: procura tensão explícita na linha que contém o tipo de ligação
  const linhaTipo = linhas.find(l => /TRIF[AÁ]SICO|BIF[AÁ]SICO|MONOF[AÁ]SICO/i.test(l))
  const tensaoExplicita = linhaTipo ? tensaoNaLinha(linhaTipo) : null

  const redeNeo = ['COSERN','COELBA','CELPE','ELEKTRO','NEOENERGIA']
  const isNeo = redeNeo.includes(distribuidora)

  if (/TRIF[AÁ]SICO/i.test(textoOriginal)) {
    // Prioridade: tensão explícita no texto; fallback: 380V (padrão BR para trifásico)
    if (tensaoExplicita) return `Trifásico ${tensaoExplicita}V`
    // Grupo A: a fatura não traz a tensão de atendimento; 380 V seria chute (a rede é média tensão).
    return grupoA ? 'Trifásico' : 'Trifásico 380V'
  }
  if (/BIF[AÁ]SICO/i.test(textoOriginal)) return 'Bifásico 220V'
  if (/MONOF[AÁ]SICO/i.test(textoOriginal)) return isNeo ? 'Monofásico 220V' : 'Monofásico 127V'

  return null
}

// ─── CONSUMO ─────────────────────────────────────────────────────────────────

function extrairConsumo(texto) {
  const padroes = [
    /consumo.*?(\d+(?:[.,]\d+)?)\s*kwh/,
    /kwh\s*(?:consumido|lido|total).*?(\d+(?:[.,]\d+)?)/,
  ]
  for (const padrao of padroes) {
    const m = texto.match(padrao)
    if (m) return Math.round(parseFloat(m[1].replace(',', '.')))
  }
  return null
}

function extrairHistorico12Meses(linhas) {
  const meses = ['JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ']
  let historico = []
  let somaConsumo = 0

  // COSERN: "MAR26 438 30" (mês+ano consumo dias). Consumo pode vir com
  // separador de milhar ("1.050") — antes esse mês era descartado em silêncio.
  const comAno = []
  for (const linha of linhas) {
    for (let i = 0; i < meses.length; i++) {
      const m = linha.match(new RegExp(`^(${meses[i]})(\\d{2})\\s+(\\d{1,3}(?:\\.\\d{3})+|\\d+)\\s+\\d+$`, 'i'))
      if (m) {
        const consumo = parseInt(m[3].replace(/\./g, ''), 10)
        // Ignorar valores claramente errados (ex: 30 que é número de dias padrão)
        if (consumo > 10) comAno.push({ mes: meses[i], ano: m[2], consumo, indice: i + 1 })
      }
    }
  }

  /**
   * A COSERN imprime 13 pontos: o mês atual e o mesmo mês do ano anterior. A
   * média anual usa só os 12 MAIS RECENTES — com 13, o mês repetido pesa duas
   * vezes e a média desvia (fatura real: 383,7 com 13 × 387,2 com 12).
   * Ordena por ano/mês (não confia na ordem do texto) e descarta mês repetido.
   */
  if (comAno.length > 0) {
    const chave = (h) => Number(h.ano) * 100 + h.indice
    const vistos = new Set()
    historico = [...comAno]
      .sort((a, b) => chave(b) - chave(a))
      .filter((h) => (vistos.has(chave(h)) ? false : vistos.add(chave(h))))
      .slice(0, 12)
    somaConsumo = historico.reduce((s, h) => s + h.consumo, 0)
  }

  // Fallback: padrão "JAN26: 262"
  if (historico.length === 0) {
    for (let i = 0; i < meses.length; i++) {
      for (const linha of linhas) {
        const m = linha.match(new RegExp(`${meses[i]}\\d*[:\\s]+(\\d+)`, 'i'))
        if (m) {
          const consumo = parseInt(m[1])
          if (consumo > 10) {
            historico.push({ mes: meses[i], consumo, indice: i + 1 })
            somaConsumo += consumo
          }
          break
        }
      }
    }
  }

  if (historico.length === 0) return null

  return {
    historico,
    mediaAnual: Math.round(somaConsumo / historico.length),
    periodoMeses: historico.length,
  }
}

// ─── FINANCEIRO ───────────────────────────────────────────────────────────────

function extrairValor(linhas, texto) {
  // COSERN: "TOTAL A PAGAR R$" na linha N, valor na N+1
  const idx = findLine(linhas, /TOTAL\s*A\s*PAGAR\s*R\$\s*$/i)
  if (idx >= 0) {
    const val = nextLine(linhas, idx)
    if (val) {
      const v = parseFloat(val.replace('.', '').replace(',', '.'))
      if (!isNaN(v)) return v
    }
  }
  // Fallback texto
  const padroes = [
    /total\s*a\s*pagar\s*r\$\s*([\d.,]+)/i,
    /valor\s*total.*?r\$\s*([\d.,]+)/i,
  ]
  for (const padrao of padroes) {
    const m = texto.match(padrao)
    if (m) return parseFloat(m[1].replace('.', '').replace(',', '.'))
  }
  return null
}

function extrairValorKwh(linhas) {
  // COSERN: "Consumo-TUSD kWh 438,00 0,57575596 ..." e "Consumo-TE kWh 438,00 0,41476788 ..."
  // Tarifa total = TUSD + TE
  let tusd = null
  let te = null

  for (const linha of linhas) {
    const mTusd = linha.match(/Consumo[- ]TUSD\s+kWh\s+[\d.,]+\s+([\d.,]{6,})/i)
    if (mTusd) tusd = parseFloat(mTusd[1].replace(',', '.'))

    const mTe = linha.match(/Consumo[- ]TE\s+kWh\s+[\d.,]+\s+([\d.,]{6,})/i)
    if (mTe) te = parseFloat(mTe[1].replace(',', '.'))
  }

  if (tusd && te) {
    const total = parseFloat((tusd + te).toFixed(5))
    return total
  }

  // Fallback: buscar "TARIFA UNIT" ou preço por kWh genérico
  for (const linha of linhas) {
    const m = linha.match(/(?:tarifa|pre[çc]o)\s*unit(?:á|a)rio[\s:R$]+(0[,.][\d]{2,6})/i)
    if (m) {
      const v = parseFloat(m[1].replace(',', '.'))
      if (v >= 0.3 && v <= 2.5) return v
    }
  }

  return null
}

// ─── DISTRIBUIDORA ────────────────────────────────────────────────────────────

function extrairDistribuidora(texto) {
  const distribuidoras = [
    // Nomes por razão social (antes dos genéricos)
    { nome: 'COSERN',     padrao: /cosern|COMPANHIA ENERG[EÉ]TICA DO RIO GRANDE DO NORTE/i },
    { nome: 'COELBA',     padrao: /coelba|COMPANHIA DE ELETRICIDADE DO ESTADO DA BAHIA/i },
    { nome: 'CELPE',      padrao: /celpe|COMPANHIA ENERG[EÉ]TICA DE PERNAMBUCO/i },
    { nome: 'COELCE',     padrao: /coelce|COMPANHIA ENERG[EÉ]TICA DO CEAR[AÁ]/i },
    { nome: 'CERON',      padrao: /ceron/i },
    { nome: 'ELEKTRO',    padrao: /elektro/i },
    { nome: 'ELETROPAULO',padrao: /eletropaulo/i },
    { nome: 'CEMIG',      padrao: /cemig/i },
    { nome: 'CPFL',       padrao: /cpfl/i },
    { nome: 'LIGHT',      padrao: /\blight\b/i },
    { nome: 'EDP',        padrao: /\bedp\b/i },
    { nome: 'CEEE',       padrao: /\bceee\b/i },
    { nome: 'RGE',        padrao: /\brge\b/i },
    { nome: 'CELG',       padrao: /\bcelg\b/i },
    { nome: 'CEB',        padrao: /\bceb\b/i },
    { nome: 'EQUATORIAL', padrao: /equatorial/i },
    { nome: 'ENERGISA',   padrao: /energisa/i },
    { nome: 'ENEL',       padrao: /\benel\b/i },
    { nome: 'NEOENERGIA', padrao: /neoenergia/i },
  ]
  for (const { nome, padrao } of distribuidoras) {
    if (padrao.test(texto)) return nome
  }
  return null
}

export function mapeiaGrupoTarifario(classificacao) {
  // Mapeia classificação ANEEL (B1, B2, B3, etc.) para grupo tarifário
  const mapeamento = {
    'B1': 'B1 - Residencial',
    'B2': 'B2 - Rural',
    'B3': 'B3 - Demais Classes',
    'B4': 'B4 - Iluminação Pública',
    'A1': 'A1 - Altíssima Tensão (230 kV ou mais)',
    'A2': 'A2 - Alta Tensão (88 a 138 kV)',
    'A3': 'A3 - Alta Tensão (69 kV)',
    'A3A': 'A3a - Média Tensão (30 a 44 kV)',
    'A3a': 'A3a - Média Tensão (30 a 44 kV)',
    'A4': 'A4 - Média Tensão (2,3 a 25 kV)',
    'AS': 'AS - Subgrupo Especial',
  }
  return mapeamento[classificacao] || classificacao || null
}

export function extrairFaseETensao(tipoLigacao, { grupoA = false } = {}) {
  // Extrai fase e tensão do tipo de ligação
  if (!tipoLigacao) return { fase: null, tensao: null }

  const tipo = tipoLigacao.toLowerCase()
  let fase = null
  let tensao = null

  if (tipo.includes('monof')) {
    fase = 'Monofásico'
    tensao = tipo.includes('220') ? '220' : '127'
  } else if (tipo.includes('bif')) {
    fase = 'Bifásico'
    tensao = '220'
  } else if (tipo.includes('trif')) {
    fase = 'Trifásico'
    // Grupo A sem tensão explícita: não inventa 380 (a tensão de atendimento é de média tensão).
    tensao = tipo.includes('220') ? '220' : (tipo.includes('380') || !grupoA ? '380' : null)
  }

  return { fase, tensao }
}


// ─── GRUPO A (A1–A4/AS) ───────────────────────────────────────────────────────

/** "33.326,85" → 33326.85 ; vazio/ilegível → null. */
function numBR(x) {
  if (x === undefined || x === null) return null
  const n = parseFloat(String(x).replace(/\./g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}
const NUM = '(\\d{1,3}(?:\\.\\d{3})*(?:,\\d+)?|\\d+(?:,\\d+)?)'

/** Linha do quadro de itens: "<rótulo> <unid> <quant> <preço unit> <valor> …". */
function itemFatura(linhas, rotulo) {
  const re = new RegExp(`^${rotulo}\\s+(?:kWh|kW|kVAr|kVARh)\\s+${NUM}\\s+${NUM}\\s+${NUM}`, 'i')
  for (const l of linhas) {
    const m = l.match(re)
    if (m) return { quantidade: numBR(m[1]), preco: numBR(m[2]), valor: numBR(m[3]) }
  }
  return null
}

/** Linha da tabela do medidor: "<medidor> <grandeza> <posto> <ant> <atual> <const> <consumo>". */
function leituraMedidor(linhas, grandeza, posto) {
  const re = new RegExp(`^\\d{6,}\\s+${grandeza}\\s+${posto}\\s+${NUM}\\s+${NUM}\\s+${NUM}\\s+${NUM}$`, 'i')
  for (const l of linhas) {
    const m = l.match(re)
    if (m) return numBR(m[4])
  }
  return null
}

/** Linha do demonstrativo de consumo: "Consumo Reativo Excedente Na Ponta 102,00 113,00 1,00000 0,00 11,00". */
function demonstrativo(linhas, rotulo) {
  const re = new RegExp(`^${rotulo}\\s+${NUM}\\s+${NUM}\\s+${NUM}\\s+${NUM}\\s+${NUM}$`, 'i')
  for (const l of linhas) {
    const m = l.match(re)
    if (m) return numBR(m[5])
  }
  return null
}

/**
 * Dados de fatura do Grupo A. Layout da Cosern (A4 horo-sazonal verde, conferido numa fatura
 * real em 15/12/2026). Tudo que não achar fica null — nada é inventado.
 *
 *  • consumo FATURADO × MEDIDO: o faturado (TUSD/TE) é o medido + perda de transformação
 *    (2,5 % na fatura conferida: 32.514 → 33.326,85). Para dimensionar a usina vale o MEDIDO.
 *  • fator de potência: derivado do ativo e do reativo medidos (a fatura não o imprime).
 */
export function extrairGrupoA(linhas) {
  const t = linhas.join('\n')
  const demandaContratadaKw = (() => {
    const m = t.match(/Demanda\s+Contratada\s+(\d+(?:[.,]\d+)?)/i)
    return m ? numBR(m[1]) : null
  })()
  const perda = (() => {
    const m = t.match(/Perda\s+de\s+Transforma[çc][ãa]o(?:\s+de)?\s*:?\s*(\d+(?:,\d+)?)\s*%/i)
    return m ? numBR(m[1]) : null
  })()
  const dem = itemFatura(linhas, 'Demanda\\s+Ativa')
  const ultrap = itemFatura(linhas, 'Demanda\\s+Ativa\\s+Ultrap')
  const tusdP = itemFatura(linhas, 'Consumo-TUSD\\s+NPonta')
  const tusdFP = itemFatura(linhas, 'Consumo-TUSD\\s+F\\.Ponta')
  const teP = itemFatura(linhas, 'Consumo-TE\\s+Na\\s+Ponta')
  const teFP = itemFatura(linhas, 'Consumo-TE\\s+F\\.Ponta')

  const ativaPonta = leituraMedidor(linhas, 'Energia\\s+Ativa', 'Ponta')
  const ativaForaPonta = leituraMedidor(linhas, 'Energia\\s+Ativa', 'Fora\\s+Ponta')
  const reativoPonta = demonstrativo(linhas, 'Consumo\\s+Reativo\\s+Na\\s+Ponta')
  const reativoForaPonta = demonstrativo(linhas, 'Consumo\\s+Reativo\\s+Fora\\s+de\\s+Ponta')
  const soma = (a, b) => (a === null && b === null ? null : (a ?? 0) + (b ?? 0))
  const ativaTotal = soma(ativaPonta, ativaForaPonta)
  const reativoTotal = soma(reativoPonta, reativoForaPonta)
  const fp = ativaTotal && reativoTotal !== null
    ? Number((ativaTotal / Math.sqrt(ativaTotal ** 2 + reativoTotal ** 2)).toFixed(3)) : null
  const tarifa = (a, b) => (a && b ? Number((a.preco + b.preco).toFixed(5)) : null)

  const ref = t.match(/REF:M[ÊE]S\/ANO\s*\n?\s*(\d{2}\/\d{4})/i)
  const venc = t.match(/VENCIMENTO\s*\n?\s*(\d{2}\/\d{2}\/\d{4})/i)
  const ciclo = t.match(/LEITURA\s+ANTERIOR\s+(\d{2}\/\d{2}\/\d{4})\s+LEITURA\s+ATUAL\s+(\d{2}\/\d{2}\/\d{4})\s+N[°º]\s*DE\s*DIAS\s+(\d+)/i)
  const medidor = t.match(/^(\d{6,})\s+Energia\s+Ativa/im)

  return {
    referencia: ref ? ref[1] : null,
    vencimento: venc ? venc[1] : null,
    leituraAnterior: ciclo ? ciclo[1] : null,
    leituraAtual: ciclo ? ciclo[2] : null,
    diasCiclo: ciclo ? Number(ciclo[3]) : null,
    medidor: medidor ? medidor[1] : null,
    demandaContratadaKw,
    // Demanda máxima MEDIDA por posto (kW) e a corrigida pela fatura.
    demandaMedidaPontaKw: leituraMedidor(linhas, 'Demanda\\s+Ativa', 'Ponta'),
    demandaMedidaForaPontaKw: leituraMedidor(linhas, 'Demanda\\s+Ativa', 'Fora\\s+Ponta'),
    demandaCorrigidaPontaKw: demonstrativo(linhas, 'Demanda\\s+M[áa]xima\\s+Corrigida\\s+Na\\s+Ponta'),
    demandaCorrigidaForaPontaKw: demonstrativo(linhas, 'Demanda\\s+M[áa]xima\\s+Corrigida\\s+Fora\\s+de\\s+Ponta'),
    // Demanda REAL do ciclo: a maior entre as medidas e as corrigidas (kW). É o que o cliente usa de
    // fato, não o contratado: com ultrapassagem todo mês, o contratado está errado.
    demandaRealKw: (() => {
      const v = [leituraMedidor(linhas, 'Demanda\\s+Ativa', 'Ponta'), leituraMedidor(linhas, 'Demanda\\s+Ativa', 'Fora\\s+Ponta'),
        demonstrativo(linhas, 'Demanda\\s+M[áa]xima\\s+Corrigida\\s+Na\\s+Ponta'), demonstrativo(linhas, 'Demanda\\s+M[áa]xima\\s+Corrigida\\s+Fora\\s+de\\s+Ponta')]
        .filter((x) => x !== null && x > 0)
      return v.length ? Math.max(...v) : null
    })(),
    demandaFaturadaKw: dem?.quantidade ?? null,
    ultrapassagemKw: ultrap?.quantidade ?? null,
    ultrapassagemValorR: ultrap?.valor ?? null,
    // Consumo ativo MEDIDO por posto (kWh).
    consumoAtivoPontaKwh: ativaPonta,
    consumoAtivoForaPontaKwh: ativaForaPonta,
    consumoAtivoTotalKwh: ativaTotal,
    // Consumo FATURADO (já com a perda de transformação).
    consumoFaturadoPontaKwh: tusdP?.quantidade ?? null,
    consumoFaturadoForaPontaKwh: tusdFP?.quantidade ?? null,
    perdaTransformacaoPct: perda,
    reativoPontaKvarh: reativoPonta,
    reativoForaPontaKvarh: reativoForaPonta,
    reativoExcedentePontaKvarh: demonstrativo(linhas, 'Consumo\\s+Reativo\\s+Excedente\\s+Na\\s+Ponta'),
    reativoExcedenteForaPontaKvarh: demonstrativo(linhas, 'Consumo\\s+Reativo\\s+Excedente\\s+Fora\\s+de\\s+Ponta'),
    fatorPotenciaMedido: fp,
    // R$/kWh COM tributos (TUSD + TE). Fora da ponta é o que a usina compensa.
    tarifaPontaKwh: tarifa(tusdP, teP),
    tarifaForaPontaKwh: tarifa(tusdFP, teFP),
    tarifaDemandaKw: dem?.preco ?? null,
  }
}
