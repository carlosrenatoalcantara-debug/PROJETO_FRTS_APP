/**
 * Monta as linhas de uma proposta pela POSIÇÃO do texto na página — domínio PURO.
 *
 * Na proposta real a descrição ocupa 2 ou 3 linhas e a quantidade fica ao lado,
 * no meio delas. Lida linha a linha, a quantidade se solta do equipamento. Aqui
 * a coluna "Qtd" é achada pelo título e cada quantidade é ligada ao bloco de
 * texto que está na altura dela. Sem título de quantidade, nada muda.
 *
 * Entrada: folhas de peças { x, y, w, h, texto, conf? }.
 * Saída: linhas { pagina, texto, tabela?, qtd? }; qtd null = não deu para ler.
 */
const RE_QTD = /^\W*(?:qtde?|quant(?:idade)?)\W*$/i
const RE_DESC = /produto|descri|item|itens|equipamento|material|mercadoria/i
const RE_FIM = /^(?:[+•-]\s*)?(?:(?:valor|pre[çc]o)\s+total|sub\s?-?total|total\b|R\$|termo\s+de|condi[çc][õo]es|observa[çc]|forma\s+de\s+pag|dados\s+(?:do\s+)?pag|ressalvas|raz[ãa]o\s+social)/i
const RE_NUM = /^(\d{1,4})(?:[.,]0{1,3})?\s*(?:p[çc]s?|un|und|unid|m|mt|mts|pt|jg|kit|cj|rl|par|pares)?\.?$/i
const RE_ROTULO = /(?:valor|pre[çc]o)\s+total\s*:?\s*$|total\s+geral\s*:?\s*$/i
const RE_DINHEIRO = /^(?:R\$\s*)?\d{1,3}(?:\.?\d{3})*,\d{2}$/
/** Linha que nunca começa um item: completa o de cima. */
const RE_CONTINUA = /^(?:[^\p{L}\d]*\S{0,2}\s+)?(?:c[óo]d(?:igo)?|fabricante|marca|modelo|ref(?:er[êe]ncia)?)\s*[.:]/iu
/** Linha que sempre começa um item: nunca é engolida pelo de cima. */
const RE_INICIA = /^\W*(?:m[óo]dulo|micro[\s-]?inversor|inversor)(?![\p{L}])/iu
const CONF_MIN = 60
const MAX_LINHAS_TABELA = 400

const meio = (p) => p.y + p.h / 2
const centro = (p) => p.x + p.w / 2
const limpar = (t) => String(t ?? '').replace(/\s+/g, ' ').trim()
const mediana = (v) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] ?? 0

/** Peças na mesma altura → uma linha física. */
function fisicas(pecas) {
  const linhas = []
  for (const p of [...pecas].sort((a, b) => meio(a) - meio(b))) {
    const l = linhas.at(-1)
    if (l && meio(p) - l.c <= Math.max(2.5, Math.min(l.h, p.h) * 0.3)) l.pecas.push(p)
    else linhas.push({ c: meio(p), h: p.h, pecas: [p] })
  }
  for (const l of linhas) l.pecas.sort((a, b) => a.x - b.x)
  return linhas
}
/** Logotipo e risco viram "letras" soltas no OCR: sem três letras ou números seguidos, não é texto. */
const ruido = (p) => p.conf !== undefined && !/[\p{L}\d]{3}/u.test(p.texto) && !RE_NUM.test(p.texto)
const textoDa = (l) => l.pecas.map((p) => p.texto).join('\t')

/** Bloco da tabela → texto, coluna por coluna (a descrição de 3 linhas vira uma só). */
function textoDoBloco(linhas) {
  const cols = []
  for (const p of linhas.flatMap((l) => l.pecas).sort((a, b) => b.w - a.w)) {
    const c = cols.find((k) => Math.min(k.x1, p.x + p.w) - Math.max(k.x0, p.x) > 0)
    if (c) { c.pecas.push(p); c.x0 = Math.min(c.x0, p.x); c.x1 = Math.max(c.x1, p.x + p.w) } else cols.push({ x0: p.x, x1: p.x + p.w, pecas: [p] })
  }
  return cols.sort((a, b) => a.x0 - b.x0).map((c) => c.pecas.sort((a, b) => (Math.abs(meio(a) - meio(b)) < a.h * 0.3 ? a.x - b.x : meio(a) - meio(b))).map((p) => p.texto).join(' ')).join('\t')
}

/**
 * Divide as linhas em blocos seguidos, cada um com no máximo uma quantidade, de
 * modo que cada quantidade fique no meio (ou no topo) do seu bloco. Linha cuja
 * quantidade não foi lida fica em bloco sem quantidade: não herda a do vizinho.
 */
function dividir(linhas, ancoras, h, noTopo) {
  const n = linhas.length; const m = ancoras.length
  const melhor = Array.from({ length: n + 1 }, () => Array(m + 1).fill(null))
  melhor[0][0] = { custo: 0 }
  for (let i = 1; i <= n; i++) {
    for (let j = 0; j <= Math.min(m, i); j++) {
      let vaos = 0
      for (let k = i - 1; k >= 0 && i - k <= 8; k--) {
        if (k < i - 1) {
          if (linhas[k + 1].inicia) break
          // Linhas da mesma célula ficam juntas; vão largo é outra célula.
          const vao = (linhas[k + 1].c - linhas[k].c) / h
          vaos += (vao * 0.1 + Math.max(0, vao - 1.9)) * h
        }
        if (linhas[k].continua && k > 0) continue
        const testar = (ant, custo, a) => { if (ant && (!melhor[i][j] || ant.custo + custo < melhor[i][j].custo - 1e-9)) melhor[i][j] = { custo: ant.custo + custo, de: k, a } }
        testar(melhor[k][j], h * 0.45 + vaos, null)
        if (j > 0) testar(melhor[k][j - 1], Math.abs((noTopo ? linhas[k].c : (linhas[k].c + linhas[i - 1].c) / 2) - ancoras[j - 1].c) + vaos, j - 1)
      }
    }
  }
  const fim = melhor[n][m]
  if (!fim) return null
  const blocos = []
  for (let i = n, j = m, b = fim; i > 0; b = melhor[i][j]) { blocos.unshift({ de: b.de, ate: i, a: b.a }); i = b.de; if (b.a !== null) j-- }
  return { custo: fim.custo, blocos }
}

function montarFolha(pecas, pagina, coluna) {
  const linhas = fisicas(pecas.filter((p) => !ruido(p)))
  let inicio = -1
  for (const [i, l] of linhas.entries()) {
    const q = l.pecas.find((p) => RE_QTD.test(p.texto))
    if (q && l.pecas.some((p) => p !== q && RE_DESC.test(p.texto))) { coluna = { c: centro(q), meia: q.w / 2 }; inicio = i; break }
  }
  const saida = []
  const solta = (l) => saida.push({ pagina, texto: textoDa(l) })
  // Tabela que continua na outra folha não repete o título.
  if (!coluna) { linhas.forEach(solta); return { saida, linhas, coluna: null } }
  linhas.slice(0, inicio + 1).forEach(solta)
  const resto = linhas.slice(inicio + 1)
  const corte = resto.findIndex((l) => l.pecas.some((p) => RE_FIM.test(p.texto)))
  const corpo = corte < 0 ? resto : resto.slice(0, corte)
  const h = mediana(corpo.flatMap((l) => l.pecas.map((p) => p.h))) || 1
  const ehQtd = (p) => RE_NUM.test(p.texto) && Math.abs(centro(p) - coluna.c) <= coluna.meia + 1.5 * h
  const ancoras = corpo.flatMap((l) => l.pecas.filter(ehQtd).map((p) => ({ c: meio(p), n: (p.conf ?? 100) >= CONF_MIN ? Number(RE_NUM.exec(p.texto)[1]) : null })))
  const descritas = corpo.map((l) => { const ps = l.pecas.filter((p) => !ehQtd(p)); return { c: ps.length ? mediana(ps.map(meio)) : 0, pecas: ps, continua: ps.some((p) => RE_CONTINUA.test(p.texto)), inicia: ps.some((p) => RE_INICIA.test(p.texto)) } }).filter((l) => l.pecas.length)
  const opcoes = ancoras.length && descritas.length <= MAX_LINHAS_TABELA ? [false, true].map((t) => dividir(descritas, ancoras, h, t)).filter(Boolean) : []
  if (!opcoes.length) { resto.forEach(solta); return { saida, linhas, coluna: null } }
  const { blocos } = opcoes.sort((a, b) => a.custo - b.custo)[0]
  for (const b of blocos) {
    const bloco = descritas.slice(b.de, b.ate)
    const a = b.a === null ? null : ancoras[b.a]
    // A quantidade tem de estar ao lado do bloco, não acima nem abaixo dele.
    const aoLado = a && a.c >= bloco[0].c - h * 0.7 && a.c <= bloco.at(-1).c + h * 0.7
    saida.push({ pagina, texto: textoDoBloco(bloco), tabela: true, qtd: aoLado && a.n > 0 ? a.n : null })
  }
  if (corte >= 0) resto.slice(corte).forEach(solta)
  return { saida, linhas, coluna: corte < 0 ? coluna : null }
}

/** "Valor total:" com o número embaixo, na mesma coluna. */
function rotulosEmPe(linhas, pagina) {
  return linhas.flatMap((l, i) => l.pecas.flatMap((p, k) => {
    if (!RE_ROTULO.test(p.texto) || k < l.pecas.length - 1) return []
    for (const b of linhas.slice(i + 1)) {
      if (b.c - l.c > p.h * 7) break
      const v = b.pecas.find((q) => Math.min(q.x + q.w, p.x + p.w) - Math.max(q.x, p.x) > 0)
      if (v) return RE_DINHEIRO.test(v.texto) ? [{ pagina, texto: `${p.texto} ${v.texto}` }] : []
    }
    return []
  }))
}

export function montarLinhas(folhas) {
  let coluna = null
  return (Array.isArray(folhas) ? folhas : []).flatMap((f, i) => {
    const pecas = f.map((p) => ({ ...p, texto: limpar(p.texto) })).filter((p) => p.texto && p.w > 0 && p.h > 0)
    const r = montarFolha(pecas, i + 1, coluna)
    coluna = r.coluna
    return [...r.saida, ...rotulosEmPe(r.linhas, i + 1)]
  })
}
