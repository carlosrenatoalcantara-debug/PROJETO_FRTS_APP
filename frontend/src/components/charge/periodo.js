import { mesBr } from './formato'

/**
 * Período a pedir ao painel. O PDF vai no máximo até ONTEM: pedir o mês inteiro antes de ele acabar
 * faria o sistema tratar como cobertos dias que ainda não aconteceram.
 */
export function periodoDaBusca(mes, agora = new Date()) {
  if (!/^\d{4}-\d{2}$/.test(mes ?? '')) return { erro: 'Escolha o mês no Forte Charge.' }
  const dia = (d) => d.toISOString().slice(0, 10)
  const [a, m] = mes.split('-').map(Number)
  const fortaleza = agora.getTime() - 3 * 3600 * 1000
  const hoje = dia(new Date(fortaleza)); const ontem = dia(new Date(fortaleza - 24 * 3600 * 1000))
  const de = `${mes}-01`; const fim = dia(new Date(Date.UTC(a, m, 0))); const seguinte = dia(new Date(Date.UTC(a, m, 1)))
  if (de > ontem) return { erro: `Ainda não há um dia completo de recargas em ${mesBr(mes)}.` }
  // O CSV leva um dia a mais: traz o término da recarga que passou da meia-noite.
  return { de, ate: fim < ontem ? fim : ontem, csv_ate: seguinte < hoje ? seguinte : hoje, rotulo: mesBr(mes) }
}
