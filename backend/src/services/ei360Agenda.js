/**
 * Coleta diária do EI360 às 7h30 (horário de Natal): o dia anterior já está fechado
 * com a folga de 6 h do conector. Desliga com EI360_AGENDA=desligada.
 */
import cron from 'node-cron'
import { servicoDeye } from './ei360DeyeService.js'
import { servicoGrowatt } from './ei360GrowattService.js'

export const AGENDA_EI360 = '30 7 * * *'

export function agendarEi360({ agenda = AGENDA_EI360, env = process.env } = {}) {
  if (String(env.EI360_AGENDA ?? '').toLowerCase() === 'desligada') {
    console.log('ℹ️  EI360: coleta automática desligada (EI360_AGENDA=desligada)')
    return null
  }
  const tarefa = cron.schedule(agenda, () => {
    for (const s of [servicoDeye, servicoGrowatt]) {
      s.coletarTodas()
        .then((r) => r.conexoes && console.log(`⏰ [EI360] ${s.nome}: ${r.conexoes} conexão(ões), ${r.falhas} com falha`))
        .catch((e) => console.warn(`⏰ [EI360] coleta ${s.nome} não rodou:`, e?.name))
    }
  }, { timezone: 'America/Fortaleza' })
  console.log('✅ EI360: coleta diária agendada (7h30)')
  return tarefa
}
