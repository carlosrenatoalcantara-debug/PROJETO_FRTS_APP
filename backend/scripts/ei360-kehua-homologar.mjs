/**
 * Homologação da API da Kehua com a conta real. Somente leitura; não grava em banco.
 *   cd backend && npm run ei360:kehua:homologar
 *
 * A APIKey é digitada aqui e fica só na memória. A saída não traz número de série,
 * nome de usina nem de cliente: pode ser colada numa conversa. Faz menos de 15 chamadas.
 */
import { createKehuaClient, leiturasDoHistorico, normalizarChave } from '../src/ei360/kehua/kehuaClient.js'
import { diaLocal, somarDias } from '../src/ei360/deye/deyeConnector.js'
import { pedir } from './perguntaOculta.mjs'

if (!process.stdin.isTTY) { console.error('Rode num terminal interativo.'); process.exit(2) }
const FUSO = 'America/Fortaleza'
const hora = (ms) => new Date(Number(ms)).toLocaleString('pt-BR', { timeZone: FUSO })
const contar = (l, f) => Object.entries(l.reduce((a, x) => ({ ...a, [f(x)]: (a[f(x)] || 0) + 1 }), {})).map(([k, n]) => `${k}: ${n}`).join(' · ') || '—'
/** Só números curtos: identificadores ficam de fora. */
const numericos = (l) => (l || []).filter((x) => /^-?\d{1,9}(\.\d+)?$/.test(String(x.value ?? '').trim()) && !/(^|_)(sn|imei|iccid|mac|ip)|serial/i.test(`${x.code} ${x.name}`))
const mostrar = (l) => numericos(l).map((x) => `${x.code} [${x.name}] = ${x.value}`)

try {
  console.log('\nA chave que você colar não aparece na tela. No portal, use o botão de copiar.\n')
  const chave = await pedir('APIKey da Kehua', (v) => { try { return normalizarChave(v).length >= 16 } catch { return false } },
    'está curta ou veio com asteriscos (use o botão de copiar do portal).')
  const api = createKehuaClient({ api_key: chave })
  const identificadores = [chave]
  const tentar = async (nome, fn) => {
    try { return await fn() } catch (e) {
      let d = e.detalhe || ''
      for (const v of identificadores) if (v) d = d.split(v).join('***')
      console.log(`${nome}: ✗ ${e.name === 'KehuaApiError' ? e.message : 'falha inesperada'}${d ? ` Kehua diz: ${d}` : ''}`)
      if (e.codigo === 'KEHUA_CHAVE' || e.codigo === 'KEHUA_LIMITE') { console.log('\nParei aqui.'); process.exit(1) }
      return null
    }
  }

  console.log('\n═══ RESULTADO (pode copiar daqui para baixo) ═══')
  const usinas = await tentar('usinas', () => api.usinas()) || []
  identificadores.push(...usinas.map((u) => u.stationName))
  console.log(`usinas: ${usinas.length} · fusos: ${contar(usinas, (u) => u.timeZone ?? '—')}`)
  const eqs = await tentar('equipamentos', () => api.equipamentos()) || []
  identificadores.push(...eqs.map((d) => d.sn))
  console.log(`equipamentos: ${eqs.length} · tipos: ${contar(eqs, (d) => d.deviceType)}`)
  console.log(`modelos: ${contar(eqs, (d) => d.deviceModel ?? '—')}`)
  console.log(`com número de série: ${eqs.filter((d) => d.sn).length}`)

  const inversores = eqs.filter((d) => d.sn && /^(0001|0010|0011|0049|0050|0051)/.test(d.deviceType))
  if (inversores.length > 1) {
    const dois = await tentar('dois inversores numa chamada', () => api.atuais(inversores.slice(0, 2).map((d) => d.sn)))
    console.log(`dois inversores numa chamada: ${dois ? `${dois.length} resposta(s)` : 'falhou'}`)
  }

  const ontem = somarDias(diaLocal(new Date(), FUSO), -1)
  const tipos = [...new Set(inversores.map((d) => d.deviceType))].slice(0, 2)
  for (const tipo of tipos) {
    const doTipo = inversores.filter((d) => d.deviceType === tipo)
    const d = doTipo.find((x) => String(x.deviceState ?? x.deviceStatus) === '2') || doTipo[0]
    console.log(`\n── tipo ${tipo}, ${d.deviceModel ?? 'sem modelo'} (1 exemplo)`)
    if (d.stationName) {
      const u = await tentar('usina agora', () => api.usinaAgora(d.stationName))
      if (u) console.log(`usina: dia ${u.dayElec} kWh · mês ${u.monthElec} · ano ${u.yearElec} · agora ${u.generatedPower} kW`)
    }
    const atual = await tentar('tempo real', () => api.atuais(d.sn))
    console.log('tempo real:')
    for (const l of mostrar(atual?.[0]?.dataList)) console.log(`  ${l}`)

    // Três dias numa chamada só: decide se a coleta cabe no limite da Kehua.
    const h = await tentar('histórico', () => api.historico(d.sn, `${somarDias(ontem, -2)} 00:00:00`, `${ontem} 23:59:59`, { pageSize: 1000 }))
    const lidas = leiturasDoHistorico(h)
    console.log(`histórico de ${somarDias(ontem, -2)} a ${ontem}, página de 1000: ${lidas.length} leitura(s), total informado ${h?.total ?? '—'}, página devolvida ${h?.pageSize ?? '—'}`)
    const dias = Map.groupBy(lidas, (x) => diaLocal(new Date(Number(x.collectTime)), FUSO))
    for (const [dia, l] of dias) {
      const v = l.map((x) => (x.dataList || []).find((p) => p.code === 'dayElec')?.value).filter((x) => x != null && x !== '').map(Number)
      console.log(`  ${dia}: ${l.length} leituras, ${hora(l[0].collectTime)} a ${hora(l.at(-1).collectTime)} · dayElec: ${v.length} valores, primeiro ${v[0] ?? '—'}, maior ${v.length ? Math.max(...v) : '—'}, último ${v.at(-1) ?? '—'}`)
    }
    if (lidas.length) console.log(`  códigos no histórico: ${numericos(lidas.at(-1).dataList).map((x) => x.code).slice(0, 60).join(', ') || '—'}`)
  }
  console.log('\nFim.')
} catch (e) {
  console.error(`\n✗ ${e.name === 'KehuaApiError' ? e.message : 'Falha inesperada na homologação.'}`)
  process.exit(1)
}
