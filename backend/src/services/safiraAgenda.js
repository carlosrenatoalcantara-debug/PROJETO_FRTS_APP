/**
 * Rodada semanal da Safira: segunda-feira, 6h (horário de Natal).
 * Desliga com SAFIRA_AGENDA=desligada. A trava da rodada impede duas ao mesmo
 * tempo; a regra de 30 dias impede pesquisar de novo o que já foi pesquisado.
 */
import cron from 'node-cron'
import { iniciarRodada } from './safiraService.js'
import { SafiraExecucao, STATUS_EXECUCAO } from '../models/Safira.js'

/** No boot nenhuma rodada está viva: a que ficou "rodando" morreu com o servidor anterior. */
export async function encerrarRodadasOrfas() {
  const r = await SafiraExecucao.updateMany({ status: STATUS_EXECUCAO.RODANDO },
    { $set: { status: STATUS_EXECUCAO.FALHOU, terminada_em: new Date(), erro: 'Interrompida: o servidor reiniciou (deploy). Peça de novo.' } })
  return r.modifiedCount ?? 0
}

export const AGENDA_SAFIRA = '0 6 * * 1'

export function agendarSafira({ agenda = AGENDA_SAFIRA, env = process.env } = {}) {
  if (String(env.SAFIRA_AGENDA ?? '').toLowerCase() === 'desligada') {
    console.log('ℹ️  Safira: rodada semanal desligada (SAFIRA_AGENDA=desligada)')
    return null
  }
  encerrarRodadasOrfas().then((n) => n && console.log(`ℹ️  Safira: ${n} rodada(s) interrompida(s) pelo reinício encerrada(s)`))
    .catch((e) => console.warn('Safira: não encerrou rodadas órfãs:', e?.message))
  const tarefa = cron.schedule(agenda, () => {
    iniciarRodada({ gatilho: 'agendada', por: 'agenda semanal' })
      .then((r) => console.log(r.rodada ? `⏰ [Safira] rodada semanal: ${r.alvos.length} equipamento(s)` : '⏰ [Safira] nada a pesquisar nesta semana'))
      .catch((e) => console.warn('⏰ [Safira] rodada semanal não iniciou:', e?.message))
  }, { timezone: 'America/Fortaleza' })
  console.log('✅ Safira: rodada semanal agendada (segunda, 6h)')
  return tarefa
}
