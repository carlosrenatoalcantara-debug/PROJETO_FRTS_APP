/**
 * AceitePropostaService — aceite = aprovar e congelar, num ato só (2026-12-01).
 *
 * Antes, o aceite (escolher a opção) e a aprovação do orçamento (congelar a
 * Baseline) eram dois botões. Na prática são o mesmo momento: o cliente disse
 * "esta". Agora:
 *
 *   ACEITAR  = domínio decide se pode (exigirAceitavel)
 *            → orçamento vigente da opção vai a APROVADO (emite se rascunho)
 *              e gera a Baseline
 *            → grava o aceite. Se o aceite não gravar, a aprovação é revogada
 *              (compensação; não há transação no standalone).
 *            Se a aprovação for impossível, o aceite NÃO acontece e o erro
 *            volta para a tela.
 *
 *   CANCELAR = o aceite vai ao histórico, a aprovação é revogada (Baseline
 *              marcada, nunca apagada) e a opção volta a ter um rascunho
 *              editável com o mesmo conteúdo.
 *
 * O caminho interno e o público (link do cliente) chamam as MESMAS funções.
 */
import {
  exigirAceitavel, montarEvidenciaAceite, montarCancelamentoAceite,
} from '../dominio/proposta/index.js'
import { OrcamentoService } from './OrcamentoService.js'

const filtroDoProjeto = (projeto) => ({
  projeto_ref: projeto._id, empresa_id: projeto.empresa_id ?? null,
})

export const AceitePropostaService = {
  /**
   * @param {object} a
   * @param {object} a.projeto   documento Mongoose da opção escolhida
   * @param {object[]} a.irmas   opções do grupo (lean)
   * @param {object} a.envio     estado do envio (avaliarEnvio)
   * @param {'interno'|'cliente'} a.origem
   * @param {object} a.evidencia campos extras de montarEvidenciaAceite
   * @param {string|null} a.por  quem aprova (usuário ou "cliente (link)")
   */
  async aceitar({ projeto, irmas = [], envio, origem, evidencia = {}, por = null }) {
    const { repetido } = exigirAceitavel({ opcao: projeto, irmas, envio, origem })
    const filtro = filtroDoProjeto(projeto)
    if (repetido) {
      // Aceite anterior a 2026-12-01 (aceite e aprovação eram atos separados):
      // reaceitar completa o que faltou — aprova e congela. Já aprovado: nada.
      const vig = await OrcamentoService.vigenteDoProjeto(filtro)
      if (!vig || vig.estado === 'APROVADO') return { repetido: true, aprovacao: null }
      return { repetido: true, aprovacao: await OrcamentoService.aprovarVigente(filtro, { por }) }
    }

    const aprovacao = await OrcamentoService.aprovarVigente(filtro, { por })

    projeto.proposta_aceite = montarEvidenciaAceite({ origem, envio, ...evidencia })
    try {
      await projeto.save()
    } catch (err) {
      // Aceite não gravou (corrida no índice de aceite único, por exemplo):
      // desfaz a aprovação que ESTE ato fez. A que já existia fica.
      if (!aprovacao.ja_aprovado) {
        await OrcamentoService.revogarAprovacao(filtro, {
          por, motivo: 'Compensação: o aceite não foi gravado',
        }).catch(() => {})
      }
      throw err
    }
    return { repetido: false, aprovacao }
  },

  /**
   * Cancela o aceite e desfaz a aprovação. Lança OPCAO_NAO_ACEITA se a opção
   * não for a aceita.
   */
  async cancelar({ projeto, usuario = null, motivo = null }) {
    const { historico, aceite } = montarCancelamentoAceite({ opcao: projeto, usuario, motivo })
    const revogacao = await OrcamentoService.revogarAprovacao(filtroDoProjeto(projeto), {
      por: usuario,
      motivo: `Aceite cancelado${motivo ? `: ${motivo}` : ''}`,
    })
    projeto.proposta_aceite_historico = [...(projeto.proposta_aceite_historico ?? []), historico]
    projeto.proposta_aceite = aceite
    await projeto.save()
    return { historico, revogacao }
  },
}

export default AceitePropostaService
