/**
 * ocultarErroInterno — LGPD/segurança 2026-12-20
 *
 * Rotas PÚBLICAS (link da proposta, campo, cotação, site, calculadora) não
 * devolvem a mensagem interna de um erro 5xx: ela pode trazer nome de coleção,
 * caminho, trecho de consulta ou dado de outro registro. O detalhe fica só no
 * log do servidor; quem está do lado de fora recebe uma mensagem genérica.
 * Respostas 4xx (link expirado, token inválido) passam intactas.
 */
export const MENSAGEM_ERRO_PUBLICO = 'Não foi possível concluir agora. Tente novamente em instantes.'

export function ocultarErroInterno(req, res, next) {
  const json = res.json.bind(res)
  res.json = (corpo) => {
    if (res.statusCode >= 500) {
      const detalhe = corpo && typeof corpo === 'object' ? (corpo.erro ?? corpo.error ?? corpo.message) : corpo
      console.error(`❌ ${req.method} ${req.baseUrl || ''}${req.path} → ${res.statusCode}:`, String(detalhe ?? '').slice(0, 300))
      return json({ erro: MENSAGEM_ERRO_PUBLICO })
    }
    return json(corpo)
  }
  next()
}

export default ocultarErroInterno
