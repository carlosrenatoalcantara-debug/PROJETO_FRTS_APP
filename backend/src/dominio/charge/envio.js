/**
 * Forte Charge — envio automático do dia 10 (regras puras; decisão do dono, 30/12/2026).
 * O mês continua sendo fechado por uma pessoa: aqui só se avisa o síndico do que JÁ foi fechado.
 * O e-mail não leva o PDF nem dados de motoristas: leva o valor e o endereço para entrar.
 */
import { diaLocal } from './util.js'

export const DIA_ENVIO = 10
/** Lembretes a quem ligou o envio, se o mês ainda não foi fechado. */
export const DIAS_LEMBRETE = [8, 10]
/** Depois do dia 10 continua tentando: servidor fora do ar, mês fechado com atraso ou falha do e-mail. */
export const ULTIMO_DIA = 28
export const MAX_TENTATIVAS = 5

/** O que fazer hoje: mês anterior ao da data, no horário de Fortaleza. */
export function tarefasDoDia(hoje) {
  const [ano, mes, dia] = diaLocal(hoje).split('-').map(Number)
  return {
    mes: new Date(Date.UTC(ano, mes - 2, 1)).toISOString().slice(0, 7), dia,
    enviar: dia >= DIA_ENVIO && dia <= ULTIMO_DIA, lembrar: DIAS_LEMBRETE.includes(dia),
  }
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const linha = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()   // assunto sem quebra de linha
const mesBr = (m) => m.split('-').reverse().join('/')
const casas = (v, n) => Number(v).toLocaleString('pt-BR', { minimumFractionDigits: n, maximumFractionDigits: n })
const montar = (subject, paragrafos, link, rotulo) => ({
  subject,
  text: [...paragrafos, `${rotulo}: ${link}`].join('\n\n'),
  html: `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1f2937;max-width:560px">${paragrafos.map((p) => `<p>${esc(p)}</p>`).join('')}<p><a href="${esc(link)}" style="display:inline-block;background:#3f8272;color:#ffffff;padding:10px 16px;border-radius:6px;text-decoration:none">${esc(rotulo)}</a></p></div>`,
})

export function emailDoSindico({ nome, condominio, mes, revisao, kwh, restituicao, link }) {
  const corrigido = revisao > 1
  return montar(linha(`${corrigido ? 'Relatório corrigido' : 'Relatório'} dos carregadores de ${mesBr(mes)}: ${condominio}`), [
    `Olá, ${linha(nome)}.`,
    `${corrigido ? 'O relatório foi corrigido e substitui o anterior.' : 'O relatório das recargas já está disponível.'} ${linha(condominio)}, ${mesBr(mes)}.`,
    `Energia usada nos carregadores: ${casas(kwh, 3)} kWh. Valor a restituir ao condomínio: R$ ${casas(restituicao, 2)}.`,
    'Entre com o seu e-mail e a sua senha para ver a memória de cálculo e baixar o relatório.',
    'Forte Solar',
  ], link, 'Abrir o relatório')
}

export function emailDeLembrete({ mes, condominios, dia, link }) {
  return montar(`Forte Charge: falta fechar ${mesBr(mes)}`, [
    `${mesBr(mes)} ainda não foi fechado em: ${condominios.map(linha).join(', ')}.`,
    dia < DIA_ENVIO ? `O envio aos síndicos é no dia ${DIA_ENVIO}. Só vai o que estiver fechado.` : 'Nada foi enviado aos síndicos destes condomínios. Depois que você fechar, o aviso sai na manhã seguinte.',
  ], link, 'Abrir o Forte Charge')
}
