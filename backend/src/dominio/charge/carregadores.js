/**
 * Forte Charge — vários carregadores no mesmo condomínio (funções puras, 26/12/2026).
 * Cada carregador é uma estação do painel. O primeiro usa o próprio _id do local: recarga gravada
 * antes desta versão, sem `carregador_id`, é sempre dele, mesmo que a ordem ou o nome mudem.
 */
import { totaisDasRecargas } from './calculo.js'
import { arred, somar } from './util.js'

export function carregadoresDe(local) {
  return local.carregadores?.length ? local.carregadores
    : [{ _id: local._id, nome: 'Carregador 1', estacao: local.estacao, estacao_chave: local.estacao_chave }]
}

/** Carregador de uma recarga ou de uma parte da importação. */
export function carregadorDe(local, registro) {
  const id = String(registro?.carregador_id ?? local._id)
  const lista = carregadoresDe(local)
  return lista.find((c) => String(c._id) === id) ?? lista[0]
}

const SOMADOS = ['recargas', 'kwh', 'kwh_linhas', 'bruto', 'cupons', 'taxa', 'gestao', 'repasse']
const OFICIAL = 'total do relatório da plataforma'

/** Totais de cada carregador e do mês: o do mês é a soma deles, cada um com o total oficial quando há. */
export function totaisPorCarregador(local, recargas, importacoes = []) {
  const partes = importacoes.flatMap((i) => (i.partes?.length ? i.partes : [{ sessoes: i.sessoes, totais: i.totais }]))
  const lista = carregadoresDe(local).map((c) => {
    const daqui = (x) => String(carregadorDe(local, x)._id) === String(c._id)
    return { _id: c._id, nome: c.nome, estacao: c.estacao, ...totaisDasRecargas(recargas.filter(daqui), partes.filter(daqui)) }
  })
  if (lista.length === 1) { const { _id, nome, estacao, ...totais } = lista[0]; return { totais, lista } }
  const totais = Object.fromEntries(SOMADOS.map((k) => [k, somar(lista.map((c) => c[k] ?? 0), k.startsWith('kwh') ? 3 : 2)]))
  const comRecarga = lista.filter((c) => c.recargas)
  const oficiais = comRecarga.filter((c) => c.origem === OFICIAL).length
  totais.origem = !oficiais ? 'soma das recargas' : oficiais === comRecarga.length ? OFICIAL : `${OFICIAL} e soma das recargas`
  return { totais, lista }
}

/** Restituição de cada carregador. O arredondamento fica no de maior consumo, para a soma dar o valor do mês. */
export function dividirRestituicao(lista, calculo) {
  if (calculo.restituicao === null || !lista.length) return lista.map((c) => ({ ...c, restituicao: null }))
  const partes = lista.map((c) => ({ ...c, restituicao: arred(c.kwh * calculo.tarifa.valor_kwh) }))
  const maior = partes.reduce((a, b) => (b.kwh > a.kwh ? b : a))
  maior.restituicao = arred(maior.restituicao + calculo.restituicao - somar(partes.map((c) => c.restituicao)))
  return partes
}
