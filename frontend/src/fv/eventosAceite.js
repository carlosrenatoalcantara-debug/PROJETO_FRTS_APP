/**
 * Avisos entre partes da tela que não compartilham estado.
 *
 * EVENTO_ACEITE  — o aceite do grupo mudou (aceitou/cancelou). O cabeçalho do
 *                  projeto escuta para atualizar a faixa "não é a escolhida".
 * EVENTO_OPCOES  — kit ou orçamento de uma opção foi salvo. O acordeão de
 *                  opções do Orçamento relê o resumo.
 */
export const EVENTO_ACEITE = 'fv:aceite-mudou'
export const EVENTO_OPCOES = 'fv:opcoes-mudaram'
/** EVENTO_ENVIO — envio/canal da proposta mudou; a Situação no topo relê. */
export const EVENTO_ENVIO = 'fv:envio-mudou'

const avisar = (nome) => {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(nome))
}

export function avisarMudancaDeAceite() { avisar(EVENTO_ACEITE) }
export function avisarMudancaDeOpcoes() { avisar(EVENTO_OPCOES) }
export function avisarMudancaDeEnvio() { avisar(EVENTO_ENVIO) }
