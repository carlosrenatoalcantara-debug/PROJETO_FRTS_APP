/**
 * datasheetBuscaWebController.js — 2026-12-13
 *
 * "Buscar na web" no cadastro novo: o operador digita fabricante + modelo e o
 * sistema faz o que ele faria no Google — pesquisa, acha a ficha oficial, baixa
 * e lê pelo leitor único. Resposta no MESMO formato do extrair-multi
 * (itens/estado/mensagem/fonte), para a tela tratar igual ao upload.
 * Não grava nada: quem salva é a tela, como no upload.
 */
import { buscarFicha, ErroFicha } from '../services/fichaFabricanteService.js'
import { extrairVariantesDoPdf, TIPOS_LEITOR } from './datasheetMultiController.js'

const texto = (v, max = 120) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max)
const chave = (v) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')

export async function buscarNaWeb(req, res) {
  const fabricante = texto(req.body?.fabricante, 80)
  const modelo = texto(req.body?.modelo, 120)
  const tipo = TIPOS_LEITOR.includes(req.body?.tipo) ? req.body.tipo : 'modulo'
  if (chave(modelo).length < 3) {
    return res.status(400).json({ sucesso: false, itens: [], estado: 'entrada_invalida', mensagem: 'Informe o modelo (ex.: TSM-NEG21C.20).' })
  }
  const equipamento = { tipo, fabricante, modelo, especificacoes: {} }
  const leituras = []   // guarda a leitura completa: a busca devolve só a variante escolhida
  const extrair = async (buf) => {
    const r = (await extrairVariantesDoPdf(buf, { tipoEsperado: tipo, fabricante })).r
    if (r?.itens?.length) leituras.push(r)
    return r
  }
  try {
    const r = await buscarFicha({ equipamento, soWeb: true, extrair })
    const nomes = new Set((r.variantes ?? []).map(chave))
    const leitura = leituras.find((l) => l.itens.some((i) => nomes.has(chave(i.modelo)))) ?? leituras[0]
    let itens = (leitura?.itens ?? []).filter((i) => i?.modelo)
    // Inversor: a ficha cobre a série; fica só o modelo pedido quando ele casa.
    if (tipo !== 'modulo' && r.modelo_ficha) {
      const so = itens.filter((i) => chave(i.modelo) === chave(r.modelo_ficha))
      if (so.length) itens = so
    }
    itens = itens.map((i) => ({ ...i, fabricante: i.fabricante || r.fabricante_ficha || fabricante }))
    return res.json({
      sucesso: itens.length > 0, itens, total: itens.length,
      estado: itens.length ? 'ok' : 'sem_modelos',
      mensagem: r.motivo ?? null,
      escolhido: r.modelo_ficha ?? null,
      fonte: { origem: 'busca_web', url: r.url ?? null, buscadores: r.buscadores ?? [] },
    })
  } catch (e) {
    if (!(e instanceof ErroFicha)) {
      console.error('[buscar-na-web] erro:', e?.message)
      return res.status(500).json({ sucesso: false, itens: [], estado: 'erro', mensagem: 'Falha interna na busca. Tente de novo.' })
    }
    const temporario = ['BUSCA_INDISPONIVEL', 'LEITURA_INDISPONIVEL'].includes(e.codigo)
    return res.status(temporario ? 503 : 404).json({ sucesso: false, itens: [], estado: String(e.codigo).toLowerCase(), mensagem: e.message })
  }
}
