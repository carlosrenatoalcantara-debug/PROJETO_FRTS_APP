/**
 * situacaoProposta.js — a situação do projeto, pura (2026-12-01).
 *
 * Linha principal (antes do aceite): Cadastro → Orçamento → Enviada → Aceita.
 * Só traduz o que o servidor respondeu (opções do grupo + envio); não decide.
 */

import { faltaLocal } from './localDoProjeto'

export const ROTULO_CANAL = {
  whatsapp: 'WhatsApp', email: 'E-mail', link: 'Link copiado', impresso: 'Impresso', pessoalmente: 'Em mãos',
}

export const dataCurta = (d) => (d
  ? new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
  : '')

/** Data do FATO (gravada como AAAA-MM-DD → meia-noite UTC): mostra sem deslocar o dia. */
export const dataDoFato = (d) => (d
  ? new Date(d).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', timeZone: 'UTC' })
  : '')

/** Hoje no fuso local, como AAAA-MM-DD (valor do <input type="date">). */
export function hojeLocal(agora = new Date()) {
  const p = (n) => String(n).padStart(2, '0')
  return `${agora.getFullYear()}-${p(agora.getMonth() + 1)}-${p(agora.getDate())}`
}

export const congelada = (o) => o?.orcamento?.estado === 'APROVADO' && !!o?.baseline

/** Situação da proposta, do orçamento ao aceite — só o que o servidor respondeu. */
export function passosDaSituacao({ opcoes = [], envio = null, aceita = null }) {
  const comOrc = opcoes.filter((o) => o.orcamento).length
  const canais = envio?.canais ?? []
  const vis = envio?.ultimo?.visualizacoes ?? 0
  return [
    {
      rotulo: 'Orçamento salvo',
      feito: opcoes.length > 0 && comOrc === opcoes.length,
      detalhe: `${comOrc} de ${opcoes.length} ${opcoes.length === 1 ? 'opção' : 'opções'}`,
    },
    {
      rotulo: 'Enviada ao cliente',
      feito: !!envio?.enviada,
      detalhe: !envio?.enviada ? 'ainda não'
        : canais.length
          ? canais.slice(0, 4).map((c) => `${ROTULO_CANAL[c.canal] ?? c.canal} ${dataCurta(c.em)}`).join(' · ')
          : 'link gerado; canal não registrado',
    },
    {
      rotulo: 'Visualizada pelo cliente',
      feito: vis > 0,
      detalhe: vis > 0 ? `${vis} ${vis === 1 ? 'visualização' : 'visualizações'}`
        : envio?.enviada ? 'link ainda não aberto' : null,
    },
    {
      // O aceite aprova e congela: um passo só.
      rotulo: 'Aceita, aprovada e congelada',
      feito: !!aceita && congelada(aceita),
      detalhe: !aceita ? null
        : congelada(aceita) ? (aceita.opcao_rotulo ?? aceita.nome)
          : `${aceita.opcao_rotulo ?? aceita.nome}: aceite sem orçamento aprovado`,
    },
  ]
}

/**
 * Linha única do topo do projeto: Cadastro → Orçamento → Enviada → Aceita.
 * As visualizações do cliente entram no detalhe de "Enviada".
 */
export function linhaPrincipal({ projeto = null, opcoes = [], envio = null, aceita = null }) {
  const [orc, env, vis, ace] = passosDaSituacao({ opcoes, envio, aceita })
  const cliente = projeto?.clienteId?.nome ?? (typeof projeto?.clienteId === 'string' ? 'cliente vinculado' : null)
  return [
    // 2026-12-22: projeto novo só tem o cadastro feito com o local marcado no mapa.
    { chave: 'cadastro', rotulo: 'Cadastro', feito: !!projeto?.clienteId && !faltaLocal(projeto),
      detalhe: !projeto?.clienteId ? 'sem cliente' : faltaLocal(projeto) ? 'falta o local no mapa' : cliente },
    { chave: 'orcamento', rotulo: 'Orçamento', feito: orc.feito, detalhe: orc.detalhe },
    {
      chave: 'enviada', rotulo: 'Enviada', feito: env.feito,
      detalhe: env.feito && vis.detalhe ? `${env.detalhe} · ${vis.detalhe}` : env.detalhe,
    },
    { chave: 'aceita', rotulo: 'Aceita', feito: ace.feito, detalhe: ace.detalhe ?? 'aguardando' },
  ]
}
