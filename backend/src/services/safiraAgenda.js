/**
 * Rodada semanal da Safira: segunda-feira, 6h (horário de Natal).
 * Desliga com SAFIRA_AGENDA=desligada. A trava da rodada impede duas ao mesmo
 * tempo; a regra de 30 dias impede pesquisar de novo o que já foi pesquisado.
 */
import cron from 'node-cron'
import { iniciarRodada } from './safiraService.js'

export const AGENDA_SAFIRA = '0 6 * * 1'

export function agendarSafira({ agenda = AGENDA_SAFIRA, env = process.env } = {}) {
  if (String(env.SAFIRA_AGENDA ?? '').toLowerCase() === 'desligada') {
    console.log('ℹ️  Safira: rodada semanal desligada (SAFIRA_AGENDA=desligada)')
    return null
  }
  const tarefa = cron.schedule(agenda, () => {
    iniciarRodada({ gatilho: 'agendada', por: 'agenda semanal' })
      .then((r) => console.log(r.rodada ? `⏰ [Safira] rodada semanal: ${r.alvos.length} equipamento(s)` : '⏰ [Safira] nada a pesquisar nesta semana'))
      .catch((e) => console.warn('⏰ [Safira] rodada semanal não iniciou:', e?.message))
  }, { timezone: 'America/Fortaleza' })
  console.log('✅ Safira: rodada semanal agendada (segunda, 6h)')
  return tarefa
}
