import { numero } from '../charge/formato'

export const kwh = (v) => (v == null ? '—' : `${numero(v, 1)} kWh`)
/** "2026-12-25" → "25/12/2026" */
export const diaBr = (d) => (d ? d.split('-').reverse().join('/') : '—')
export const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`
export const semAcento = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/** O que dizer de cada inversor. `ultima_geracao` pode ser antiga ou não existir. */
export function situacao(e) {
  switch (e.estado) {
    case 'ok': return 'Gerando'
    case 'sem_gerar': return e.ultima_geracao ? `Sem gerar; última geração em ${diaBr(e.ultima_geracao)}` : 'Envia dados, mas nunca gerou'
    case 'sem_dados': return `Sem dados desde ${diaBr(e.ultima_leitura)}`
    case 'nunca_leu': return e.serie_da_conta ? 'Nenhuma leitura recebida; confira no portal' : 'Sem leitura; confira o número de série'
    case 'aguardando': return 'Aguardando a primeira coleta'
    case 'sem_conexao': return 'Conta do fabricante desconectada'
    case 'fora_de_uso': return 'Fora de uso'
    default: return '—'
  }
}

/** Junta as usinas do mesmo cliente numa linha só. Sem cliente, cada usina fica na sua. */
export function porCliente(usinas) {
  const grupos = new Map()
  for (const u of usinas) {
    const k = u.cliente_id ? `cliente:${u.cliente_id}` : u.id
    const g = grupos.get(k)
    if (!g) { grupos.set(k, { ...u, id: k, usinas: [u.usina], dias: { ...u.dias } }); continue }
    const soma = (a, b) => (a == null && b == null ? null : (a ?? 0) + (b ?? 0))
    const dias = { ...g.dias }
    for (const [d, x] of Object.entries(u.dias)) dias[d] = { kwh: (dias[d]?.kwh ?? 0) + x.kwh, lidos: (dias[d]?.lidos ?? 0) + x.lidos }
    grupos.set(k, {
      ...g, dias, usinas: [...g.usinas, u.usina], dia_kwh: soma(g.dia_kwh, u.dia_kwh), mes_kwh: soma(g.mes_kwh, u.mes_kwh),
      parados: g.parados + u.parados, sem_leitura: g.sem_leitura + u.sem_leitura, equipamentos: [...g.equipamentos, ...u.equipamentos],
      fabricantes: [...new Set([...g.fabricantes, ...u.fabricantes])],
    })
  }
  return [...grupos.values()].map((g) => ({ ...g, usina: g.usinas.length > 1 ? `${g.usinas.length} usinas` : g.usina }))
}
