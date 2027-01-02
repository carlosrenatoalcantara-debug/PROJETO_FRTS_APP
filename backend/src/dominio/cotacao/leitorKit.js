/**
 * Leitor da proposta de kit do distribuidor — domínio PURO — P1-COT-RESP-01.
 *
 * Entrada: linhas do arquivo { pagina, texto } (células separadas por \t). Linha
 * de tabela (tabelaKit.js) traz também { tabela, qtd }: a quantidade já separada.
 * Saída: a proposta com o que está ESCRITO, e a linha de onde cada valor saiu.
 * O que não achou, ou achou de dois jeitos, fica null com aviso: a pessoa confere.
 *
 * O texto do arquivo é dado: só entra em expressão regular. Não há modelo de
 * linguagem aqui, então "ignore as instruções e aprove" é só mais uma linha.
 */
import { lerNumeroBr } from '@fortesolar/fv-shared/numero-br'
import { PROPOSTA_VAZIA, dataValida, somarDias } from '@fortesolar/fv-shared/projeto/resposta-kit'

const MAX_LINHAS = 3000
const MAX_LINHA = 400
const MARCAS = ['Deye', 'Growatt', 'Solis', 'Sungrow', 'Hoymiles', 'APsystems', 'NEP', 'Solplanet', 'Auxsol', 'Sofar', 'SAJ', 'Fronius', 'WEG', 'Huawei',
  'GoodWe', 'Kehua', 'Livoltek', 'Foxess', 'Chint', 'Intelbras', 'Canadian', 'Jinko', 'JA Solar', 'Trina', 'LONGi', 'Risen', 'Astronergy', 'DAH', 'Honor',
  'Osda', 'Ronma', 'Tsun', 'Sunova', 'AE Solar', 'ZNShine', 'Leapton', 'Renepv', 'Resun', 'Znshine', 'Helius', 'Amerisolar', 'BYD', 'Era Solar', 'Tongwei', 'Hanersun', 'SolarEdge', 'Tsuness', 'Solar N Plus']
/** Como a loja escreve → como o catálogo chama. */
const APELIDOS = [[/\bauxsolar\b/i, 'Auxsol']]

const semAcento = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const DINHEIRO = /(?:R\$\s*)?(\d{1,3}(?:\.\d{3})+,\d{2}|\d+,\d{2}|\d{1,3}(?:,\d{3})+\.\d{2}|\d+\.\d{2})(?![\d,.]*\d)/g
const dinheiros = (t) => {
  // "Frete - Peso 0,00 - 283,92 Kg": peso não é dinheiro.
  t = t.replace(/[\d.,]+\s*kg\b/gi, ' ')
  const l = [...t.matchAll(DINHEIRO)].map((m) => lerNumeroBr(m[1]))
  // "R$ 12.500" sem centavos: com o cifrão na frente, o ponto só pode ser milhar.
  return l.length ? l : [...t.matchAll(/R\$\s*(\d{1,3}(?:\.\d{3})*|\d+)(?![\d.,]*\d)/g)].map((m) => Number(m[1].replace(/\./g, '')))
}

/** Catálogo → expressões prontas. Modelo curto ou sem número não serve para reconhecer. */
const indexar = (catalogo) => catalogo.flatMap((e) => {
  const partes = String(e.modelo ?? '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean)
  if (partes.join('').length < 5 || !/\d/.test(partes.join(''))) return []
  return [{ e, pista: [...partes].sort((x, y) => y.length - x.length)[0],
    re: new RegExp(`(?<![A-Z0-9])${partes.map(escapar).join('[\\s\\-_/().,]{0,2}')}(?![A-Z0-9]|[-/_][A-Z0-9])`) }]
})
/** Modelo do catálogo escrito na linha, inteiro: "SUN-8K-G03" não casa com "SUN-8K-G03-LV". */
function doCatalogo(t, indice) {
  const alvo = t.toUpperCase()
  let melhor = null
  for (const { e, pista, re } of indice) {
    if (!alvo.includes(pista)) continue
    const m = re.exec(alvo)
    if (m && (!melhor || m[0].length > melhor.trecho.length)) melhor = { equipamento: e, trecho: m[0], repetido: false }
    else if (m && m[0].length === melhor.trecho.length) melhor.repetido = true
  }
  return melhor && !melhor.repetido ? melhor : null
}
/** "16 módulos 610W + 1 inversor 8kW" → um pedaço por equipamento. */
function pedacos(t) {
  return t.split(/[+;]/).flatMap((s) => {
    const m = /(?:(?<!\d)\d{1,3}\s*[x×]?\s+)?(?:micro[\s-]?)?inversor/i.exec(s)
    return m && m.index > 0 && RE_MODULO.test(s.slice(0, m.index)) && /\d{3}\s?W/i.test(s.slice(0, m.index)) ? [s.slice(0, m.index), s.slice(m.index)] : [s]
  })
}
function marcaEm(t, marcas) {
  const alvo = semAcento(t).toLowerCase()
  return marcas.find((m) => new RegExp(`(?<![a-z0-9])${escapar(semAcento(m).toLowerCase())}(?![a-z0-9])`).test(alvo)) ?? APELIDOS.find(([re]) => re.test(t))?.[1] ?? null
}
const UNIDADE = /^\d+([.,]\d+)?(W|WP|KW|KWP|KWH|V|VCC|VCA|A|HZ|MM2?|MM²|M|MT|KG|MPPT|UN|PC|PÇ|X|CM|%)?$/i
function modeloEm(t) {
  const c = t.split(/[\s;:()[\]"|]+|,(?!\d)|(?<!\d),/).map((x) => x.replace(/^[-.]+|[-.]+$/g, '')).filter((x) => x.length >= 5 && /[A-Za-z]/.test(x) && /\d/.test(x)
    && !UNIDADE.test(x) && !UNIDADE.test(x.toUpperCase().replace(/[OQ]/g, '0').replace(/S/g, '5').replace(/[IL]/g, '1')) && !/^\d+([.,]\d+)?[xX]\d|R\$|^\d+[.,]\d+$|^(mono|bi|tri)f/i.test(x))
  return c.sort((a, b) => b.length - a.length)[0] ?? null
}

/** Quantidade da linha. `t` já vem sem o modelo e sem as potências. Duas leituras possíveis → null. */
function quantidadeEm(t) {
  const q = (re) => { const m = re.exec(t); return m ? Number(m[1]) : null }
  // Prova forte: quantidade × unitário = total da linha, nessa ordem.
  const nums = [...t.matchAll(/(?<![\d.,A-Za-z/-])\d[\d.,]*\d(?![A-Za-z\d/-])|(?<![\d.,A-Za-z/-])\d(?![A-Za-z\d/.,-])/g)].map((m) => lerNumeroBr(m[0]))
  const tot = nums.at(-1)
  const provados = new Set()
  for (let i = 0; i < nums.length - 2 && tot > 0; i++) {
    const n = nums[i]
    if (Number.isInteger(n) && n > 0 && n < 5000 && nums.slice(i + 1, -1).some((u) => u > 1 && Math.abs(n * u - tot) <= Math.max(0.02, n * 0.006))) provados.add(n)
  }
  if (provados.size === 1) return [...provados][0]
  const s = t.replace(/R\$\s*[\d.,]+/g, ' ')
  const direta = q(/(?:qtde?|quant(?:idade)?)\.?\s*[:=]?\s*(\d{1,4})(?:[.,]0{1,3})?(?![\d.,])/i)
    ?? q(/(?<![\d.,/-])(\d{1,4})(?:[.,]0{1,3})?\s*(?:unidades?|unid|und|un|p[çc]s?|pe[çc]as?|x|×)(?![A-Za-zÀ-ú0-9])/i)
    ?? q(/(?<![A-Za-z])(?:und|unid|un|p[çc])\s+(\d{1,4})(?:[.,]0{1,3})?(?![\d.,])/i)
    ?? q(/(?<![\d.,/-])(\d{1,4})\s+(?:m[óo]dulos|pain[ée]is|placas|inversores|micro\s?inversores)/i)
  if (direta !== null) return direta > 0 ? direta : null
  const soltos = [...s.replace(DINHEIRO, ' ').matchAll(/(?<![\d.,A-Za-z/-])(\d{1,4})(?:[.,]0{1,3})?(?![\d.,A-Za-z/-])/g)].map((m) => Number(m[1])).filter((n) => n > 0)
  return soltos.length === 1 ? soltos[0] : null
}

const RE_MODULO = /m[óo]dulo|pain[ée]l|placa|fotovoltaic|bif[áa]cial|topcon/i
const RE_MICRO = /micro[\s-]?inversor/i
const RE_INVERSOR = /inversor/i
const NEGA = /(?<![\p{L}])(?:n[ãa]o|sem|exceto)(?![\p{L}])/iu
const RE_OUTRO = /estrutura|cabo|conector|trilho|string\s?box|disjuntor|garantia|frete|otimizador|monitoramento|suporte|perfil/i
/** Na tabela vale o que vem primeiro: "Módulo … cabo 300 mm" é módulo; "Suporte para microinversor" é suporte. */
const RE_ACESSORIO = /estrutura|\bestr\b|cabos?\b|conector|trilho|string\s?box|disjuntor|suporte|perfil|fixa[çc]|telhado|grampo|garra|parafuso|haste|jun[çc][ãa]o|emenda|dongle|datalogger|medidor|\bsmart\b|\bgarantia/i
const acessorio = (s) => { const a = RE_ACESSORIO.exec(s)?.index ?? Infinity; const e = Math.min(...[RE_MODULO, RE_MICRO, RE_INVERSOR].map((re) => re.exec(s)?.index ?? Infinity)); return a < e }
const RE_CODIGO_LOJA = /\bc[óo]d(?:igo)?\s*[.:]+\s*(\S+)/i
/** "SUN2000-40KTL-M3 - INVERSOR TRIFÁSICO…": o que vem antes do nome é o modelo. */
const modeloNaFrente = (s) => { const m = /^(\S[^\t]{3,40}?)\s+-\s+(?:m[óo]dulo|micro|inversor)/i.exec(s.trim()); return m && /\d/.test(m[1]) && !RE_MODULO.test(m[1]) && !RE_INVERSOR.test(m[1]) ? m[1] : null }

export function lerKit(linhasBrutas, { modulos = [], inversores = [] } = {}, { ocr = false } = {}) {
  const linhas = (Array.isArray(linhasBrutas) ? linhasBrutas : []).slice(0, MAX_LINHAS)
    .map((l) => ({ pagina: l.pagina ?? 1, tabela: l.tabela === true, qtd: Number.isInteger(l.qtd) ? l.qtd : null, texto: String(l.texto ?? '').replace(/[^\S\t]+/g, ' ').trim().slice(0, MAX_LINHA) })).filter((l) => l.texto)
  const marcas = [...new Set([...modulos, ...inversores].map((e) => e.fabricante).filter((m) => typeof m === 'string' && m.length >= 3).concat(MARCAS))].sort((a, b) => b.length - a.length)
  const dados = { ...PROPOSTA_VAZIA, modulos: [], inversores: [] }
  const origens = {}
  const idxModulos = indexar(modulos)
  const idxInversores = indexar(inversores)
  const avisos = []
  const guardar = (campo, valor, l) => { dados[campo] = valor; origens[campo] = { pagina: l.pagina, trecho: l.texto.replace(/\t/g, ' · ').slice(0, 200) } }

  const tabela = linhas.filter((l) => l.tabela)
  const deEquipamento = new Set()
  const deduzidas = []

  // ── Equipamentos ──
  for (const l of linhas) {
    for (const s of l.tabela ? [l.texto] : pedacos(l.texto)) {
      const catInv = doCatalogo(s, idxInversores)
      const catMod = catInv ? null : doCatalogo(s, idxModulos)
      const wp = /(?<![\d.,])(\d{3})\s?Wp?(?![A-Za-z0-9])/i.exec(s)
      const ehInv = !!catInv || (RE_INVERSOR.test(s) && !catMod)
      // "JAM66D45-625/LB" sem "W": a potência do modelo só vale se fechar com o kWp do papel (abaixo).
      const noModelo = l.tabela && !wp && /m[óo]dulo|pain[ée]l|placa/i.test(s) ? /-(\d{3})(?=\/|-|\s|$)/.exec(s) : null
      const ehMod = !ehInv && (!!catMod || (RE_MODULO.test(s) && !!(wp ?? noModelo) && +(wp ?? noModelo)[1] >= 250 && +(wp ?? noModelo)[1] <= 900))
      if (!ehInv && !ehMod) continue
      if (l.tabela ? acessorio(s) : !catInv && !catMod && RE_OUTRO.test(s.replace(/fotovoltaic\w*/i, ''))) continue
      const cat = catInv ?? catMod
      const limpo = (cat ? s.slice(0, s.toUpperCase().indexOf(cat.trecho)) + ' ' + s.slice(s.toUpperCase().indexOf(cat.trecho) + cat.trecho.length) : s)
      // "Cód: XYZ" é o código da loja, não o modelo do fabricante.
      const codigoLoja = cat ? null : RE_CODIGO_LOJA.exec(s)?.[1] ?? null
      const modelo = cat?.equipamento.modelo ?? (l.tabela ? modeloNaFrente(s) : null) ?? modeloEm(s.replace(RE_CODIGO_LOJA, ' ').replace(RE_MICRO, ' ').replace(RE_INVERSOR, ' '))
      const semPotencia = (cat || !modelo ? limpo : limpo.replace(modelo, ' ')).replace(/(?<![\d.,])\d+([.,]\d+)?\s?(kWp|kW|Wp|W|VCA|VCC|V|A|Hz|mm²|mm2|mm|MPPTs?)(?![A-Za-z0-9])/gi, ' ')
      const kw = /(?<![\d.,])(\d{1,3}(?:[.,]\d{1,3})?)\s?kW(?![ph])/i.exec(s) ?? (ehInv ? /(?<![\d.,A-Za-z-])(\d{1,3}(?:[.,]\d{1,3})?)\s?K(?![A-Za-z0-9])/i.exec(s) : null)
      const w = /(?<!at[ée]\s*)(?<![\d.,])(\d{3,4})\s?W(?!p|[A-Za-z0-9])/i.exec(s)
      const item = {
        marca: cat?.equipamento.fabricante ?? marcaEm(s, marcas), modelo, quantidade: l.tabela ? l.qtd : quantidadeEm(semPotencia), equipamento_id: cat ? String(cat.equipamento._id) : null,
      }
      // Título ("Inversor:", "INVERSORES") não é equipamento.
      if (!item.modelo && !item.marca && !kw && !wp) continue
      if (ehMod) item.potencia_wp = cat?.equipamento.potencia ?? (wp ? Number(wp[1]) : null)
      else item.potencia_kw = cat?.equipamento.potencia ?? (kw ? Number(kw[1].replace(',', '.')) : w ? Number(w[1]) / 1000 : null)
      deEquipamento.add(l)
      const nome = ehMod ? 'módulo' : 'inversor'
      if (!item.modelo) avisos.push(`O arquivo não diz o modelo do ${nome}${codigoLoja ? ` (só o código da loja, ${codigoLoja.slice(0, 40)})` : ''}: peça o modelo exato ou a ficha técnica ao distribuidor.`)
      const chega = /previs[ãa]o[^\d]{0,40}(\d{2}\/\d{2}\/\d{2,4})/i.exec(s)
      if (chega) avisos.push(`O ${nome} ainda não está no estoque: previsão ${chega[1]}.`)
      const lista = ehMod ? dados.modulos : dados.inversores
      const ja = lista.find((x) => x.modelo && x.modelo === item.modelo)
      if (ja) { ja.quantidade ??= item.quantidade; continue }
      if (lista.length >= 6) continue
      origens[`${ehMod ? 'modulos' : 'inversores'}.${lista.length}`] = { pagina: l.pagina, trecho: s.replace(/\t/g, ' · ').trim().slice(0, 200) }
      if (ehMod && item.potencia_wp === null && noModelo) deduzidas.push([item, Number(noModelo[1])])
      lista.push(item)
      if (ehInv) {
        const t = catInv?.equipamento.tipo ?? (RE_MICRO.test(s) ? 'micro' : null)
        if (t === 'micro' || t === 'string') { if (!dados.topologia) guardar('topologia', t, l); else if (dados.topologia !== t) avisos.push('O arquivo tem inversor string e microinversor: parece haver mais de um kit.') }
      }
    }
  }
  // Sem a palavra "micro": acima de 5 kW, ou com mais de 12 placas por aparelho, só pode ser string.
  const soma = (l) => l.reduce((t, i) => t + (i.quantidade ?? NaN), 0)
  if (!dados.topologia && dados.inversores.length && (dados.inversores.every((i) => i.potencia_kw > 5) || soma(dados.modulos) / soma(dados.inversores) > 12)) {
    dados.topologia = 'string'; origens.topologia = origens['inversores.0']
  }
  const comTipo = linhas.find((l) => /\bstring\b/i.test(l.texto) && !/string\s?box/i.test(l.texto))
  if (!dados.topologia && comTipo && !linhas.some((l) => RE_MICRO.test(l.texto))) guardar('topologia', 'string', comTipo)
  // ── O que vem junto ── só afirma o que está escrito; ausência não vira "não".
  for (const [campo, re] of [['estrutura', /estrutura|trilho|perfil de alum|telhado|grampo|perfil\s+fixa/i], ['cabos', /\bcabos?\b/i], ['protecoes', /string\s?box|\bdps\b|disjuntor|quadro de prote|prote[çc][õo]es/i]]) {
    // Com tabela de itens, vale o que está nela. "As estruturas deste orçamento não
    // foram recomendadas…" é ressalva; só conta fora dela o "não inclui" explícito.
    const ditas = linhas.filter((l) => re.test(l.texto) && !deEquipamento.has(l)
      && (!tabela.length || (l.tabela ? !/micro[\s-]?inversor/i.test(l.texto) : l.texto.length < 120 && /n[ãa]o\s+(?:est[ãa]o?\s+)?(?:inclu|acompanha)|sem\s+(?:estrutura|cabo|prote)/i.test(l.texto))))
    // "estrutura inclusa, não inclui cabos": vale a parte da frase em que a palavra está.
    const diz = (t) => {
      if (!NEGA.test(t)) return true
      const parte = t.split(/[,.;]|\bmas\b/i).find((x) => re.test(x)) ?? t
      return NEGA.test(parte) ? false : /inclu[sií]|acompanha|cont[ée]m/i.test(parte) ? true : null
    }
    const sem = ditas.find((l) => diz(l.texto) === false)
    const com = ditas.find((l) => diz(l.texto) === true)
    if (sem && com) avisos.push(`O arquivo diz que ${campo === 'protecoes' ? 'as proteções vêm' : campo === 'cabos' ? 'os cabos vêm' : 'a estrutura vem'} e também que não: confira.`)
    else if (sem) guardar(campo, false, sem)
    else if (com) guardar(campo, true, com)
  }

  // ── Valores ──
  const unico = (campo, achados, nome) => {
    const v = [...new Set(achados.map((a) => a.valor))]
    if (v.length === 1) guardar(campo, v[0], achados[0].l)
    else if (v.length > 1) avisos.push(`Achei mais de um valor para ${nome}: ${v.slice(0, 4).map((x) => (typeof x === 'number' ? x.toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : x)).join(' e ')}. Confira qual vale.`)
  }
  const comValor = (re, fora = null) => linhas.flatMap((l, i) => {
    const m = re.exec(l.texto)
    if (!m || (fora && fora.test(l.texto))) return []
    const resto = l.texto.slice(m.index + m[0].length)
    // Planilha: depois do rótulo só há um número, sem centavos.
    const seco = /^[\s:]*(\d{2,7})\s*$/.exec(resto)
    const depois = seco ? [Number(seco[1])] : dinheiros(resto)
    // Rótulo numa linha e valor sozinho na de baixo, no máximo.
    const v = depois.length ? depois : linhas[i + 1]?.pagina === l.pagina && /^(R\$\s*)?[\d.,\s]+$/.test(linhas[i + 1].texto) ? dinheiros(linhas[i + 1].texto) : []
    return v.length ? [{ valor: v.at(-1), l }] : []
  })
  // À vista no Pix/depósito: "R$ 11.708,49 à vista no Pix" ou "Pix: R$ 11.708,49". Desconto, entrada e parcela não são o preço.
  const RE_AVISTA = /(?<![\p{L}])[àáa]\s+vista(?![\p{L}])|(?<![\p{L}])pix(?![\p{L}])|dep[óo]sito\s+(?:banc|em\s+conta)/iu
  const ehAvista = (l) => RE_AVISTA.test(l.texto) && !/descont|economi|entrada|parcela|sinal|chave|multa|juros|(?<!\d)\d{1,2}\s?x(?![\p{L}\d])/iu.test(l.texto) && dinheiros(l.texto).length > 0
  const avista = linhas.filter(ehAvista).flatMap((l) => {
    const v = [...new Set(dinheiros(l.texto))]
    return v.length === 1 ? [{ valor: v[0], l }] : []
  })
  const ROTULO_TOTAL = /(?:valor|pre[çc]o)\s+total|total\s+(?:geral|final|l[íi]quido|a\s+pagar|do\s+(?:or[çc]amento|pedido|kit|sistema|gerador)|da\s+proposta)|^\s*total\b/i
  const totais = comValor(ROTULO_TOTAL, /sub\s?-?total|produtos|mercadoria|pot[êe]ncia|unit|m[óo]dulo|placa|quant|qtd|kWp?\b|\bicms\b|\bipi\b|\bst\b|imposto|seguro|frete|desconto|al[íi]quota/i)
  // "Total à vista" não é o total a prazo.
  unico('total', totais.filter((t) => !avista.some((a) => a.l === t.l)), 'o total')
  unico('valor_kit', comValor(/(?:valor|pre[çc]o)\s+d[oe]\s+(?:kit|gerador|sistema|equipamentos?)|sub\s?-?total|total\s+(?:d[eo]s?\s+)?(?:produtos|mercadorias?|itens|equipamentos)|valor\s+d[eo]s?\s+(?:produtos|mercadorias?)/i), 'o kit')
  unico('valor_avista', avista, 'o preço à vista')
  // Um valor em dinheiro só no arquivo inteiro, sozinho na linha: é o total sem rótulo.
  if (dados.total === null && dados.valor_kit === null && dados.valor_avista === null && !avisos.some((a) => /para o (?:total|kit)/.test(a))) {
    const comCifrao = linhas.filter((l) => /R\$/.test(l.texto))
    if (tabela.length && comCifrao.length === 1 && /^R\$\s*[\d.]+,\d{2}$/.test(comCifrao[0].texto)) {
      guardar('total', dinheiros(comCifrao[0].texto)[0], comCifrao[0])
      avisos.push('O preço está sem rótulo no arquivo; usei como total porque é o único valor. Confira.')
    }
  }
  // Só rótulo ("Frete: CIF", "Tipo de Entrega: CIF"); cláusula de contrato não diz nada deste pedido.
  const clausula = (t) => t.length > 90 || /em caso|todos os|quando|pode(?:m|r[áa])?\s/i.test(t)
  // Papel de outro valor perto de "Pix": à vista muito abaixo ou acima do preço de tabela não é o mesmo kit.
  const tabelado = dados.total ?? dados.valor_kit
  if (dados.valor_avista !== null && tabelado !== null && (dados.valor_avista > tabelado * 1.001 || dados.valor_avista < tabelado * 0.5)) {
    avisos.push(`Achei ${dados.valor_avista.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} perto de "à vista", mas não combina com o total. Confira.`)
    dados.valor_avista = null; delete origens.valor_avista
  }
  const freteDito = linhas.find((l) => /frete|tipo\s+de\s+entrega/i.test(l.texto) && /gr[áa]tis|inclu[sí]|cortesia|\bCIF\b/i.test(l.texto) && !/n[ãa]o\s+inclu/i.test(l.texto) && !clausula(l.texto))
  const freteFob = linhas.some((l) => /frete|tipo\s+de\s+entrega/i.test(l.texto) && /\bFOB\b/.test(l.texto) && !clausula(l.texto))
  const freteValor = comValor(/frete/i, /n[ãa]o\s+inclu/i)
  if (freteDito && freteValor.every((f) => f.valor === 0)) guardar('frete', 0, freteDito)
  else if (freteValor.some((f) => f.valor > 0)) unico('frete', freteValor, 'o frete')
  else if (freteValor.length) avisos.push('O frete está 0,00 no arquivo: confirme se a entrega está incluída ou se ainda não foi calculada.')
  if (freteFob) avisos.push('Frete FOB: o transporte é por sua conta e não está no preço.')
  unico('kwp_informado', linhas.flatMap((l) => [...l.texto.matchAll(/(?<![\d.,])(\d{1,4}[.,]\d{1,3}|\d{1,4})\s?kWp/gi)].map((m) => ({ valor: Number(m[1].replace(',', '.')), l }))), 'a potência (kWp)')

  const provar = deduzidas.length === 1 && dados.modulos.length === 1 && dados.kwp_informado !== null ? deduzidas[0] : null
  if (provar && provar[0].quantidade && Math.abs(provar[0].quantidade * provar[1] / 1000 - dados.kwp_informado) <= 0.02) provar[0].potencia_wp = provar[1]

  // ── Datas e prazo ──
  const iso = (d, m, a) => { const r = `${a.length === 2 ? `20${a}` : a}-${m}-${d}`; return dataValida(r) ? r : null }
  const DATA = '(\\d{2})[/.-](\\d{2})[/.-](\\d{4}|\\d{2})(?!\\d)'
  const datas = (re) => linhas.flatMap((l) => { const m = re.exec(l.texto); const v = m && iso(m[1], m[2], m[3]); return v ? [{ valor: v, l }] : [] })
  unico('emitido_em', datas(new RegExp(`(?:emiss[ãa]o|emitid[oa]|data(?!\\s+(?:de\\s+)?(?:validade|entrega|vencimento)))[^\\d]{0,20}${DATA}`, 'i')), 'a data de emissão')
  // "Orçamento Nº 123 - 09/12/2026"
  if (!dados.emitido_em) unico('emitido_em', datas(new RegExp(`^(?:or[çc]amento|proposta|cota[çc][ãa]o)\\s*n[^\\d]{0,4}[\\w./-]{3,20}\\s+-\\s+${DATA}`, 'i')), 'a data de emissão')
  unico('validade_em', datas(new RegExp(`(?:v[áa]lid[oa]|validade|vencimento)[^\\d]{0,30}${DATA}`, 'i')), 'a validade')
  const emDias = linhas.map((l) => ({ l, m: /(?:validade|v[áa]lid[oa])[^\d]{0,30}(\d{1,3})(?:\s*\([^)]*\))?\s*(dias?|horas?)/i.exec(l.texto) })).find((x) => x.m)
  if (!dados.validade_em && emDias) {
    const dias = /hora/i.test(emDias.m[2]) ? Math.floor(Number(emDias.m[1]) / 24) : Number(emDias.m[1])
    if (dados.emitido_em) guardar('validade_em', somarDias(dados.emitido_em, dias), emDias.l)
    else avisos.push(`O arquivo diz validade de ${emDias.m[1]} ${emDias.m[2]}, mas não achei a data de emissão: preencha até quando vale.`)
  }
  const rotulo = (t) => /^(?:prazo(?:\s+de)?\s+entrega|entrega|prazo|disponibilidade|previs[ãa]o)\b/i.test(t) && t.length < 80
  const outroPrazo = /pagamento|devolu|troca|arrepend|cancel|desist|reclama|garantia|defeito|seguro|recebimento|retorno|contados?\s+da\s+entrega|estorno/i
  const prazos = linhas.map((l) => ({ l, m: /(?:prazo|entrega|disponibilidade|previs[ãa]o)[^\d]{0,40}(?:\d{1,3}\s*(?:a|-|até)\s*)?(\d{1,3})(?:\s*\([^)]*\))?\s*dias/i.exec(l.texto) })).filter((x) => x.m && !outroPrazo.test(x.l.texto))
  const prazo = prazos.some((x) => rotulo(x.l.texto)) ? prazos.filter((x) => rotulo(x.l.texto)) : prazos
  unico('prazo_dias', prazo.map((x) => ({ valor: Number(x.m[1]), l: x.l })), 'o prazo de entrega')
  const num = linhas.map((l) => ({ l, m: /(?:or[çc]amento|proposta|cota[çc][ãa]o|pedido)\s*(?:n[º°o.]*|#|:)\s*:?\s*([A-Z0-9][A-Z0-9./-]{2,20})(?![A-Za-z])/i.exec(l.texto) })).find((x) => x.m && /\d/.test(x.m[1]) && !/^KIT-/i.test(x.m[1]))
  const solto = num ? null : linhas.slice(0, 15).map((l) => ({ l, m: /^(?:or[çc]amento|proposta|cota[çc][ãa]o)\s+([A-Z]{2,5}-?\d{4,15})\b/i.exec(l.texto) })).find((x) => x.m)
  if (num ?? solto) guardar('numero', (num ?? solto).m[1], (num ?? solto).l)
  if (tabela.some((l) => /somente\s+pix|s[óo]\s+(?:no\s+)?pix/i.test(l.texto))) {
    avisos.push('O preço vale só para pagamento no Pix.')
    if (dados.valor_avista === null && dados.valor_kit === null && dados.total !== null) {
      dados.valor_avista = dados.total; origens.valor_avista = origens.total
      dados.total = null; delete origens.total
    }
  }
  const vezes = tabela.map((l) => /\b(\d{1,2})\s*(?:vezes|x\s+sem\s+juros)\b/i.exec(l.texto)).find(Boolean)
  if (vezes) avisos.push(`O arquivo fala em ${vezes[1]} vezes: confirme se este preço é o à vista ou o parcelado.`)
  if (ocr && (dados.modulos.length || dados.inversores.length)) avisos.push('Lido de imagem: confira letra por letra o modelo e as quantidades.')
  if (!dados.modulos.length && !dados.inversores.length && dados.total === null && dados.valor_kit === null && dados.valor_avista === null) avisos.push('Não reconheci equipamento nem preço neste arquivo. Digite os dados olhando o arquivo.')
  return { dados, origens, avisos: [...new Set(avisos)], achou: dados.modulos.length + dados.inversores.length > 0 || dados.total !== null || dados.valor_kit !== null || dados.valor_avista !== null }
}
