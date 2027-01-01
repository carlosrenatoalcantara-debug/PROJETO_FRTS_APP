/**
 * Rodadas da Safira: todo dia às 6h, 12h e 18h (horário de Natal), até não
 * sobrar lacuna (sem alvo, a rodada não abre). Era semanal: 15 por semana
 * levaria meses; a cota da busca é diária, então 3 rodadas/dia a aproveitam.
 * Desliga com SAFIRA_AGENDA=desligada. A trava da rodada impede duas ao mesmo
 * tempo; a regra de 30 dias impede pesquisar de novo o que já foi pesquisado.
 */
import cron from 'node-cron'
import { iniciarRodada } from './safiraService.js'
import { estudar } from './safiraEstudo.js'
import { SafiraExecucao, STATUS_EXECUCAO } from '../models/Safira.js'

/** No boot nenhuma rodada está viva: a que ficou "rodando" morreu com o servidor anterior. */
export async function encerrarRodadasOrfas() {
  const r = await SafiraExecucao.updateMany({ status: STATUS_EXECUCAO.RODANDO },
    { $set: { status: STATUS_EXECUCAO.FALHOU, terminada_em: new Date(), erro: 'Interrompida: o servidor reiniciou (deploy). Peça de novo.' } })
  return r.modifiedCount ?? 0
}

/** Rodada cortada por deploy: recomeça minutos depois, no máximo uma vez a cada 6 h (sem laço se o servidor cair de novo). */
export const RETOMADA_MS = 3 * 60000
export async function retomarRodada({ iniciar = iniciarRodada, agora = new Date() } = {}) {
  const ha6h = new Date(agora.getTime() - 6 * 3600000)
  if (await SafiraExecucao.exists({ disparada_por: 'retomada', iniciada_em: { $gte: ha6h } })) return null
  return iniciar({ gatilho: 'agendada', por: 'retomada' })
}

export const AGENDA_SAFIRA = '0 6,12,18 * * *'

export function agendarSafira({ agenda = AGENDA_SAFIRA, env = process.env } = {}) {
  if (String(env.SAFIRA_AGENDA ?? '').toLowerCase() === 'desligada') {
    console.log('ℹ️  Safira: rodadas automáticas desligadas (SAFIRA_AGENDA=desligada)')
    return null
  }
  encerrarRodadasOrfas().then((n) => {
    if (!n) return
    console.log(`ℹ️  Safira: ${n} rodada(s) interrompida(s) pelo reinício; retomo em ${RETOMADA_MS / 60000} min`)
    setTimeout(() => retomarRodada().catch((e) => console.warn('Safira: não retomou:', e?.message)), RETOMADA_MS).unref?.()
  })
    .catch((e) => console.warn('Safira: não encerrou rodadas órfãs:', e?.message))
  const tarefa = cron.schedule(agenda, () => {
    iniciarRodada({ gatilho: 'agendada', por: 'agenda' })
      .then(async (r) => {
        if (r.rodada) { console.log(`⏰ [Safira] rodada agendada: ${r.alvos.length} equipamento(s)`); return }
        // Nada a completar: estuda por conta própria, dentro do limite de gasto do mês.
        const e = await estudar()
        console.log(`⏰ [Safira] nenhuma lacuna; estudo ${e.iniciado ? 'começou' : `não começou: ${e.motivo}`}`)
      })
      .catch((e) => console.warn('⏰ [Safira] rodada agendada não iniciou:', e?.message))
  }, { timezone: 'America/Fortaleza' })
  console.log('✅ Safira: rodadas agendadas (todo dia 6h, 12h e 18h)')
  return tarefa
}
