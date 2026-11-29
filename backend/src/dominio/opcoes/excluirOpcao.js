/**
 * excluirOpcao.js — quando uma opção pode sair da proposta (FV-DOM-032).
 *
 * Sair = soft delete: a opção some da lista e da proposta ao cliente, mas o
 * orçamento, a cotação e a Baseline dela ficam no histórico e ela pode ser
 * restaurada. Regras:
 *   • a opção aceita pelo cliente é a que segue para financeiro/engenharia;
 *   • a última opção do grupo é o próprio projeto — exclui-se o projeto.
 *
 * @param {{aceita:boolean, restantes:number}} p  restantes = outras opções ativas do grupo
 * @returns {null | {codigo:string, erro:string}}
 */
export function vetoExcluirOpcao({ aceita, restantes }) {
  if (aceita) return { codigo: 'OPCAO_ACEITA', erro: 'Esta opção foi aceita pelo cliente e não pode ser excluída.' }
  if (!(Number(restantes) > 0)) {
    return { codigo: 'ULTIMA_OPCAO', erro: 'É a única opção da proposta. Para removê-la, exclua o projeto.' }
  }
  return null
}
