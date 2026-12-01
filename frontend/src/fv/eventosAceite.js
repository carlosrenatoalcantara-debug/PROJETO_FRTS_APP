/**
 * Aviso de que o aceite do grupo mudou (aceitou/cancelou). O cabeçalho do
 * projeto escuta para atualizar a faixa "esta opção não é a escolhida".
 */
export const EVENTO_ACEITE = 'fv:aceite-mudou'

export function avisarMudancaDeAceite() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(EVENTO_ACEITE))
}
