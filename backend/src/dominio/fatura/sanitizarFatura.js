/**
 * sanitizarFatura — tira de um texto de fatura (pdf-parse) os dados pessoais e identificadores,
 * mantendo o LAYOUT e o formato dos campos, para a fatura poder servir de amostra ao leitor
 * (e ser mostrada a terceiros, inclusive a uma IA) sem expor o cliente. LGPD.
 *
 * Puro: sem I/O. Falha FECHADO: `sobras` lista o que ainda parece dado pessoal depois da limpeza
 * (a CLI recusa gravar se houver sobra). Nunca devolve o valor das sobras, só tipo e linha.
 *
 * O que MASCARA (formato preservado, dígitos viram 0):
 *  nome do titular, CPF/CNPJ do cliente, inscrição estadual, UC, número do medidor, endereço
 *  (logradouro, bairro, CEP), e-mail, telefone, chave de acesso, protocolo, nota fiscal,
 *  código de débito, nosso número, linha digitável/código de barras, agência/cedente.
 * O que MANTÉM: distribuidora (nome, CNPJ e endereço públicos), cidade e UF, classe, tarifas,
 *  consumos, demandas, datas e valores. Consumo e valor de um cliente PESSOA FÍSICA são dado
 *  pessoal: para esses, use `{ valores: true }` (zera valores monetários e kWh/kW) — o leitor
 *  deixa de ser testável nos números, mas a estrutura continua.
 */

const ZERA = (s) => String(s).replace(/\d/g, '0')
const eLinhaDaDistribuidora = (l) => /COMPANHIA\s+ENERG|BENEFICI[ÁA]RIO|\|\s*INSCRI[ÇC][ÃA]O|neoenergia\.com|RUA\s+MERMOZ/i.test(l)

/** Rótulos cujo valor vem na(s) linha(s) seguinte(s). */
const ROTULO_NOME = /^NOME\s*DO\s*CLIENTE\s*:?\s*$/i
const ROTULO_ENDERECO = /^ENDERE[ÇC]O\s*:?\s*$/i
const ROTULO_UC = /N[ÚU]MERO\s*DA\s*UNIDADE\s*CONSUMIDORA|C[ÓO]DIGO\s*DO\s*CLIENTE|C[ÓO]DIGO\s*DA\s*INSTALA[ÇC][ÃA]O/i

const escapaRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function sanitizarTextoFatura(texto, { valores = false } = {}) {
  const mascarados = {}
  const conta = (tipo) => { mascarados[tipo] = (mascarados[tipo] ?? 0) + 1 }
  const linhas = String(texto ?? '').split('\n')

  // 1) Descobre o que é do cliente (para trocar em QUALQUER lugar do texto, ex.: linha do pagador).
  const nomes = new Set()
  const enderecos = new Set()
  for (let i = 0; i < linhas.length; i++) {
    const l = linhas[i].trim()
    if (ROTULO_NOME.test(l)) { const n = (linhas[i + 1] ?? '').trim(); if (n.length > 3) nomes.add(n) }
    const mesmo = l.match(/^NOME\s*DO\s*CLIENTE\s*:\s*(.{4,})$/i)
    if (mesmo) nomes.add(mesmo[1].trim())
    if (ROTULO_ENDERECO.test(l)) {
      // logradouro, (bairro), "CEP CIDADE UF": as duas primeiras viram genéricas; a do CEP mantém cidade/UF.
      const seguintes = []
      for (let j = i + 1; j < linhas.length && seguintes.length < 4; j++) if (linhas[j].trim()) seguintes.push(linhas[j].trim())
      const iCep = seguintes.findIndex((x) => /^\d{5}-?\d{3}\b/.test(x))
      seguintes.slice(0, iCep >= 0 ? iCep : 1).forEach((x) => enderecos.add(x))
    }
  }

  let saida = linhas.map((linhaOriginal, i) => {
    let l = linhaOriginal
    const t = l.trim()
    const anterior = (linhas[i - 1] ?? '').trim()
    const dist = eLinhaDaDistribuidora(l)

    // Valor logo abaixo de um rótulo
    if (ROTULO_NOME.test(anterior) && t) { conta('nome'); return 'NOME DO CLIENTE REMOVIDO' }
    if (ROTULO_UC.test(anterior) && /^[\d.\-\/]{6,}$/.test(t)) { conta('uc'); return ZERA(t) }
    // Rótulo + valor na mesma linha
    l = l.replace(/(N[ÚU]MERO\s*DA\s*UNIDADE\s*CONSUMIDORA\s*:?\s*)([\d.\-\/]{6,})/i, (_, a, b) => { conta('uc'); return a + ZERA(b) })
    l = l.replace(/(NOME\s*DO\s*CLIENTE\s*:\s*)(.{4,})$/i, (_, a) => { conta('nome'); return a + 'NOME DO CLIENTE REMOVIDO' })

    if (!dist) {
      // CPF/CNPJ (completos ou mascarados pela distribuidora) e inscrição estadual do cliente
      l = l.replace(/(?<![\d.])\d{3}\.[\d*]{3}\.[\d*]{3}-[\d*]{2}(?![\d*])|(?<![\d.])\d{2}\.\d{3}\.[\d*]{3}\/[\d*]{4}-[\d*]{2}(?![\d*])/g, (m) => { conta('documento'); return ZERA(m).replace(/\*/g, '0') })
      l = l.replace(/(Inscri[çc][ãa]o\s*Estadual\s*:?\s*)([\d*]{5,})/gi, (_, a, b) => { conta('inscricao_estadual'); return a + ZERA(b).replace(/\*/g, '0') })
    }
    // E-mail e telefone
    l = l.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, () => { conta('email'); return 'email@removido.invalido' })
    l = l.replace(/\(?\b\d{2}\)?\s?9?\d{4}-?\d{4}\b/g, (m) => (/[-\s()]/.test(m) ? (conta('telefone'), ZERA(m)) : m))

    // Identificadores longos que não são da distribuidora: medidor, chave, protocolo, nota, débito, boleto
    if (!/neoenergia\.com/i.test(l)) {
      l = l.replace(/(chave\s*de\s*acesso\s*:?\s*)([\d ]{20,})/i, (_, a, b) => { conta('chave_acesso'); return a + ZERA(b) })
      if (/^(\d{4}\s){6,}\d{4}$/.test(t)) { conta('chave_acesso'); return ZERA(l) }
      l = l.replace(/(Protocolo\s*de\s*autoriza[çc][ãa]o\s*:?\s*)(\d{8,})/i, (_, a, b) => { conta('protocolo'); return a + ZERA(b) })
      l = l.replace(/(NOTA\s*FISCAL\s*N[°º]?\s*)(\d{4,})/i, (_, a, b) => { conta('nota_fiscal'); return a + ZERA(b) })
      l = l.replace(/(C[ÓO]D\.?\s*D[ÉE]BITO\s*EM\s*CONTA|C[ÓO]DIGO\s*D[ÉE]BITO\s*EM\s*CONTA)(\s*:?\s*)(\d{5,})/gi, (_, a, b, c) => { conta('debito_conta'); return a + b + ZERA(c) })
      l = l.replace(/(N[°º]\s*MEDIDOR\s*-\s*)(\d{6,})/i, (_, a, b) => { conta('medidor'); return a + ZERA(b) })
      l = l.replace(/^(\d{6,})(\s+(?:Energia|Demanda)\b)/, (_, a, b) => { conta('medidor'); return ZERA(a) + b })
      // linha digitável / código de barras / nosso número / nº documento / agência-cedente
      if (/^\d{5}\.\d{5}\s+\d{5}\.\d{6}/.test(t) || /^\d{40,48}$/.test(t)) { conta('boleto'); return ZERA(l) }
      if (/^\d{8,14}$/.test(t) && /(NOSSO\s*N[ÚU]MERO|N[°º]\s*DO\s*DOCUMENTO|C[ÓO]D\.\s*D[ÉE]BITO)/i.test(anterior)) { conta('boleto'); return ZERA(l) }
      l = l.replace(/(AG[ÊE]NCIA\/?C[ÓO]DIGO\s*CEDENTE\s*)([\d\/\-]+)/i, (_, a, b) => { conta('boleto'); return a + ZERA(b) })
    }
    return l
  })

  // 2) Troca global do que é do cliente, em qualquer linha (pagador, endereço repetido…).
  saida = saida.map((l) => {
    let x = l
    for (const n of nomes) if (n && x.includes(n)) { x = x.split(n).join('NOME DO CLIENTE REMOVIDO'); conta('nome') }
    for (const e of enderecos) if (e && x.includes(e)) { x = x.split(e).join(/\bBAIRRO\b|\//i.test(e) ? 'BAIRRO REMOVIDO' : 'RUA REMOVIDA 0'); conta('endereco') }
    return x
  })

  // 3) Linhas do endereço (rótulo ENDEREÇO:) e CEP — sempre
  const finalmente = []
  for (let i = 0; i < saida.length; i++) {
    const t = saida[i].trim()
    const apos = ROTULO_ENDERECO.test((saida[i - 1] ?? '').trim()) || ROTULO_ENDERECO.test((saida[i - 2] ?? '').trim())
    let l = saida[i]
    if (apos && !/^\d{5}-?\d{3}\b/.test(t) && !/REMOVID/.test(t)) {
      conta('endereco')
      l = /^\d/.test(t) || i === 0 ? 'RUA REMOVIDA 0' : (ROTULO_ENDERECO.test((saida[i - 1] ?? '').trim()) ? 'RUA REMOVIDA 0' : 'BAIRRO REMOVIDO')
    }
    // CEP do cliente (não o da distribuidora): zera
    if (!eLinhaDaDistribuidora(l)) l = l.replace(/\b\d{5}-\d{3}\b/g, (m) => { conta('cep'); return '00000-000' })
    finalmente.push(l)
  }
  saida = finalmente

  // 4) Opcional: pessoa física — zera valores e quantidades.
  if (valores) {
    saida = saida.map((l) => (eLinhaDaDistribuidora(l) ? l : l.replace(/\d{1,3}(?:\.\d{3})*,\d+/g, (m) => { conta('valores'); return ZERA(m) })))
  }

  const textoLimpo = saida.join('\n')
  return { texto: textoLimpo, mascarados, sobras: acharSobras(textoLimpo, [...nomes], [...enderecos]) }
}

/** O que AINDA parece dado pessoal. Devolve tipo e linha (1-based), nunca o valor. */
export function acharSobras(texto, nomes = [], enderecos = []) {
  const sobras = []
  texto.split('\n').forEach((l, i) => {
    const n = i + 1
    const dist = eLinhaDaDistribuidora(l)
    const add = (tipo) => sobras.push({ tipo, linha: n })
    for (const nome of nomes) if (nome && l.includes(nome)) add('nome')
    for (const e of enderecos) if (e && l.includes(e)) add('endereco')
    if (/[\w.+-]+@[\w-]+(\.[\w-]+)+/.test(l) && !/email@removido\.invalido/.test(l)) add('email')
    if (!dist) {
      if (/\b(?!0{3}\.)\d{3}\.\d{3}\.\d{3}-\d{2}\b/.test(l) && !/^[0.\-]+$/.test(l.replace(/\d/g, (d) => (d === '0' ? '0' : 'x')) )) {
        if (/[1-9]/.test((l.match(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/) ?? [''])[0])) add('documento')
      }
      if (/\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/.test(l) && /[1-9]/.test((l.match(/\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/) ?? [''])[0])) add('documento')
      // sequência longa de dígitos com algum dígito diferente de zero (medidor, chave, protocolo…)
      for (const m of l.matchAll(/\d{9,}/g)) if (/[1-9]/.test(m[0]) && !/neoenergia/i.test(l)) add('identificador')
    }
  })
  return sobras
}
