/**
 * Forte Charge — o que falta para fechar o mês (função pura).
 * `bloqueia: true` impede o fechamento; as demais exigem justificativa por escrito.
 */
import { vigenteNoMes } from './calculo.js'
import { arred, diaLocal, ultimoDiaDoMes } from './util.js'

const proximoDia = (dia) => new Date(Date.parse(`${dia}T00:00:00Z`) + 86400000).toISOString().slice(0, 10)

const mesAnterior = (mes) => new Date(Date.parse(`${mes}-01T00:00:00Z`) - 86400000).toISOString().slice(0, 7)

/** Primeiro dia do mês que nenhum relatório importado cobre; null se cobre tudo. */
export function primeiroDiaSemRelatorio(mes, importacoes) {
  let dia = `${mes}-01`
  const fim = ultimoDiaDoMes(mes)
  for (const i of [...importacoes].sort((a, b) => a.de.localeCompare(b.de))) {
    if (i.de <= dia && i.ate >= dia) dia = proximoDia(i.ate)
  }
  return dia > fim ? null : dia
}

/** Recargas que só apareceram no CSV e continuam sem par nas gravadas. */
export function soNoCsvPendentes(mes, importacoes, recargas) {
  const vistas = new Map()
  for (const i of importacoes) {
    for (const r of i.so_no_csv ?? []) {
      if (r.mes !== mes) continue
      vistas.set(`${new Date(r.fim).getTime()}|${r.kwh}|${r.bruto}`, r)
    }
  }
  return [...vistas.values()].filter((r) => !recargas.some((x) => x.fim
    && new Date(x.fim).getTime() === new Date(r.fim).getTime() && Math.abs(x.kwh - r.kwh) < 0.0101 && Math.abs(x.bruto - r.bruto) < 0.005))
}

export function pendenciasDoMes({ local, mes, recargas, importacoes, fatura, calculo, hoje = new Date() }) {
  const p = []
  const add = (codigo, texto, bloqueia = false) => p.push({ codigo, texto, bloqueia })
  const br = (d) => d.split('-').reverse().join('/')

  if (!importacoes.length) add('SEM_IMPORTACAO', 'Importe o CSV e o PDF do Clube Charger deste mês.', true)
  if (!fatura) add('SEM_FATURA', 'Falta a conta de luz. Carregue a última disponível.', true)
  if (fatura && fatura.referencia < mesAnterior(mes)) add('CONTA_ANTIGA', `O valor do kWh vem da conta de ${br(fatura.referencia)}. Confira se já não há uma mais nova.`)
  if (calculo.tarifa?.creditos > 0 && calculo.tarifa.creditos_pagos === null) {
    add('CREDITO_SOLAR', `A conta teve R$ ${calculo.tarifa.creditos.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} abatidos por crédito solar. Se o condomínio paga à parte por eles, informe o valor em Corrigir valores; se não paga, informe 0.`)
  }
  if (calculo.simples === null) add('SEM_ALIQUOTA', 'Não há alíquota do Simples cadastrada para este mês.', true)

  if (diaLocal(hoje) <= ultimoDiaDoMes(mes)) add('MES_ABERTO', 'O mês ainda não terminou.')
  const falta = importacoes.length ? primeiroDiaSemRelatorio(mes, importacoes) : null
  if (falta) add('PERIODO_INCOMPLETO', `Os relatórios importados não cobrem o dia ${br(falta)}.`)

  const parados = (calculo.carregadores ?? []).filter((c) => !c.recargas)
  if (recargas.length && parados.length) add('CARREGADOR_SEM_RECARGA', `Sem recargas neste mês: ${parados.map((c) => c.nome).join(', ')}. Confira se os relatórios trazem todos os carregadores.`)

  const soCsv = soNoCsvPendentes(mes, importacoes, recargas)
  if (soCsv.length) add('SO_NO_CSV', `${soCsv.length} recarga(s) do CSV não estão no PDF e ficaram fora da conta.`)
  const semDados = recargas.filter((r) => r.kwh > 0 && (!r.fim || !r.contato)).length
  if (semDados) add('SEM_TERMINO', `${semDados} recarga(s) sem hora de término ou contato.`)

  const t = calculo.totais
  const folga = 0.005 * t.recargas + 0.01
  if (Math.abs(arred(t.bruto - t.cupons - t.taxa - t.gestao - t.repasse)) > folga) add('REPASSE_DIVERGENTE', 'O repasse não fecha com recargas, cupons, taxa e gestão.')
  const v = vigenteNoMes(local.vigencias, mes)
  if (v && t.bruto > 0 && Math.abs(t.gestao - t.bruto * v.gestao_pct / 100) > folga) {
    add('GESTAO_DIVERGENTE', `A comissão cobrada não corresponde a ${String(v.gestao_pct).replace('.', ',')}% das recargas.`)
  }
  if (fatura && t.kwh > fatura.kwh_faturado) add('KWH_ACIMA_DA_CONTA', 'As recargas somam mais kWh do que a conta de luz inteira.')
  return p
}
