/**
 * solicitacaoSite.js — o que o site institucional pode mandar ao sistema.
 *
 * Um visitante preenche uma calculadora ou o contato; a equipe recebe um e-mail
 * e o visitante, a confirmação. Este módulo é a CERCA: só passam campos
 * conhecidos, com tamanho limitado e sem quebra de cabeçalho. O destino é fixo
 * no servidor — nada aqui escolhe para quem o e-mail vai, então o formulário
 * não serve de disparador para terceiros.
 *
 * Puro: sem rede, sem banco.
 */

export const TIPOS = Object.freeze({
  fotovoltaica: { rotulo: 'Simulação fotovoltaica', modelo: 'simulacao' },
  agroenergia: { rotulo: 'Simulação de agroenergia', modelo: 'simulacao' },
  armazenamento: { rotulo: 'Simulação de armazenamento (BESS)', modelo: 'simulacao' },
  orcamento: { rotulo: 'Solicitação de orçamento', modelo: 'orcamento' },
  contato: { rotulo: 'Contato pelo site', modelo: 'contato' },
})

export const LIMITES = Object.freeze({
  nome: 120, email: 254, telefone: 20, rotulo: 60, valor: 300, itens: 40, mensagem: 2000,
  // Preenchido em menos que isso desde a abertura da página: robô.
  minimoMs: 3000,
})

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[A-Za-z]{2,}$/
// Link no nome viraria propaganda dentro da confirmação que mandamos a terceiros.
const TEM_LINK = /(https?:\/\/|www\.|\.(com|net|org|br|ru|xyz|top|info)(\/|\b))/i

/** Texto de uma linha: sem controle, sem quebra, espaços colapsados, cortado no limite. */
export function linha(v, max) {
  if (v === null || v === undefined) return ''
  if (typeof v !== 'string' && typeof v !== 'number') return ''
  return String(v).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
}

/** Texto de vários parágrafos: mantém \n, remove o resto do controle. */
function paragrafos(v, max) {
  if (typeof v !== 'string') return ''
  return v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n').trim().slice(0, max)
}

/** Telefone BR em dígitos (10–13); null se não parecer telefone. */
export function telefoneValido(v) {
  const d = String(v ?? '').replace(/\D/g, '')
  return d.length >= 10 && d.length <= 13 ? d : null
}

/** Lista [{rotulo, valor}] só com pares preenchidos — o que não veio não aparece no e-mail. */
function pares(lista) {
  if (!Array.isArray(lista)) return []
  const saida = []
  for (const item of lista.slice(0, LIMITES.itens)) {
    const rotulo = linha(item?.rotulo, LIMITES.rotulo)
    const valor = linha(item?.valor, LIMITES.valor)
    if (rotulo && valor) saida.push({ rotulo, valor })
  }
  return saida
}

/**
 * @param {object} corpo  JSON recebido do site
 * @param {{ agora?: number }} [opcoes]
 * @returns {{ ok: true, dados: object, robo: boolean } | { ok: false, erros: string[] }}
 *   `robo: true` → resposta de sucesso sem enviar nada (não ensina o robô a desviar).
 */
export function validarSolicitacao(corpo, { agora = Date.now() } = {}) {
  const c = corpo && typeof corpo === 'object' && !Array.isArray(corpo) ? corpo : {}
  const erros = []

  const tipo = typeof c.tipo === 'string' ? c.tipo.trim().toLowerCase() : ''
  if (!TIPOS[tipo]) erros.push('Tipo de solicitação inválido.')

  const cli = c.cliente && typeof c.cliente === 'object' ? c.cliente : {}
  const nome = linha(cli.nome, LIMITES.nome)
  const email = linha(cli.email, LIMITES.email).toLowerCase()
  const telefoneBruto = linha(cli.telefone, LIMITES.telefone)
  const telefone = telefoneBruto ? telefoneValido(telefoneBruto) : null

  if (nome.length < 2) erros.push('Informe o nome.')
  else if (TEM_LINK.test(nome)) erros.push('O nome não pode conter endereço de site.')
  // E-mail: obrigatório no contato (é o único retorno); nas calculadoras é opcional,
  // como no site — sem ele não há confirmação, mas a equipe recebe e liga.
  if (email && !EMAIL_RE.test(email)) erros.push('Informe um e-mail válido.')
  if (!email && tipo === 'contato') erros.push('Informe o e-mail.')
  // Calculadora e orçamento: a equipe liga de volta. Contato pode vir só com e-mail.
  if (TIPOS[tipo] && tipo !== 'contato' && !telefone) erros.push('Informe um telefone com DDD.')
  if (telefoneBruto && !telefone) erros.push('Telefone inválido.')

  const mensagem = paragrafos(c.mensagem, LIMITES.mensagem)
  if (tipo === 'contato' && mensagem.length < 5) erros.push('Escreva a mensagem.')

  const entradas = pares(c.entradas)
  const resultado = pares(c.resultado)
  if (TIPOS[tipo]?.modelo === 'simulacao' && !entradas.length) erros.push('Os dados da simulação não vieram.')

  if (erros.length) return { ok: false, erros }

  // Armadilhas de robô: campo invisível preenchido ou envio instantâneo.
  const iniciado = Number(c.iniciado_em)
  const robo = linha(c.site_url, 200) !== ''
    || (Number.isFinite(iniciado) && iniciado > 0 && agora - iniciado < LIMITES.minimoMs)

  const pagina = linha(c.pagina, 200)
  return {
    ok: true,
    robo,
    dados: {
      tipo,
      rotulo: TIPOS[tipo].rotulo,
      modelo: TIPOS[tipo].modelo,
      cliente: { nome, email, telefone },
      entradas,
      resultado,
      mensagem,
      origem: c.origem === 'sistema' ? 'sistema' : 'site',
      pagina: /^https:\/\/(www\.)?fortesolar\.com\.br(\/|$)/.test(pagina) ? pagina : '',
      recebido_em: new Date(agora).toISOString(),
    },
  }
}

export default { TIPOS, LIMITES, validarSolicitacao, telefoneValido, linha }
