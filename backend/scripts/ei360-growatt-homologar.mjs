/**
 * Homologação da API da Growatt com a conta real. Somente leitura; não grava em banco.
 *   cd backend && npm run ei360:growatt:homologar
 *
 * O token é digitado aqui e fica só na memória. A saída não traz número de série,
 * nome de usina nem de cliente: pode ser colada numa conversa.
 */
import { createGrowattClient, normalizarToken } from '../src/ei360/growatt/growattClient.js'
import { diaLocal, somarDias } from '../src/ei360/deye/deyeConnector.js'
import { pedir } from './perguntaOculta.mjs'

if (!process.stdin.isTTY) { console.error('Rode num terminal interativo.'); process.exit(2) }
const TIPOS = { 1: 'inversor', 2: 'armazenamento', 3: 'outros', 4: 'MAX', 5: 'SPH', 6: 'SPA', 7: 'MIN', 8: 'PCS', 9: 'HPS', 10: 'PBD' }
const contar = (l, f) => Object.entries(l.reduce((a, x) => ({ ...a, [f(x)]: (a[f(x)] || 0) + 1 }), {})).map(([k, n]) => `${k}: ${n}`).join(' · ') || '—'
const pausa = () => new Promise((r) => setTimeout(r, 1500))

try {
  console.log('\nO token que você colar não aparece na tela.\n')
  const token = await pedir('Token da Growatt', (v) => { try { return !!normalizarToken(v) } catch { return false } }, 'o token tem só letras e números, sem espaços.')
  const api = createGrowattClient({ token })
  const identificadores = [token]
  const tentar = async (nome, fn) => {
    try { return await fn() } catch (e) {
      let d = e.detalhe || ''
      for (const v of identificadores) if (v) d = d.split(v).join('***')
      console.log(`${nome}: ✗ ${e.name === 'GrowattApiError' ? e.message : 'falha inesperada'}${d ? ` Growatt diz: ${d}` : ''}`)
      if (e.codigo === 'GROWATT_TOKEN') { console.log('\nParei aqui.'); process.exit(1) }
      return null
    } finally { await pausa() }
  }

  console.log('\n═══ RESULTADO (pode copiar daqui para baixo) ═══')
  const usinas = await tentar('usinas', () => api.usinas()) || []
  identificadores.push(...usinas.map((u) => u.name))
  console.log(`usinas: ${usinas.length}`)

  // Uma consulta por usina, em sequência: mostra se o limite de 5 min é por usina ou pela conta.
  const eqs = []
  for (const [k, u] of usinas.slice(0, 20).entries()) {
    const l = await tentar(`equipamentos da usina ${k + 1}`, () => api.equipamentos(u.plant_id))
    if (l) eqs.push(...l.map((d) => ({ ...d, plant_id: u.plant_id })))
  }
  identificadores.push(...eqs.flatMap((d) => [d.device_sn, d.datalogger_sn]))
  console.log(`equipamentos: ${eqs.length} · tipos: ${contar(eqs, (d) => TIPOS[d.type] ?? d.type)}`)

  const ontem = somarDias(diaLocal(new Date(), 'America/Fortaleza'), -1)
  const geram = eqs.filter((d) => d.device_sn && String(d.type) !== '3')
  const amostra = [...geram.filter((d) => !d.lost), ...geram.filter((d) => d.lost)].slice(0, 3)
  for (const [k, d] of amostra.entries()) {
    console.log(`\n── exemplo ${k + 1}: ${TIPOS[d.type] ?? d.type}`)
    for (const dia of [ontem, somarDias(ontem, -1)]) {
      const v = await tentar(`energia de ${dia}`, () => api.energiaDoDia(d.device_sn, dia))
      if (v !== null) console.log(`energia de ${dia}: ${typeof v === 'object' ? JSON.stringify(Object.keys(v ?? {})) : v} kWh`)
    }
  }
  if (amostra[0]) {
    const l = await tentar('usina por dia', () => api.energiaDaUsina(amostra[0].plant_id, somarDias(ontem, -2), ontem)) || []
    console.log(`\nusina do exemplo 1, por dia: ${l.map((x) => `${x.date} = ${x.energy}`).join(' · ') || '—'}`)
  }
  console.log('\nFim.')
} catch (e) {
  console.error(`\n✗ ${e.name === 'GrowattApiError' ? e.message : 'Falha inesperada na homologação.'}`)
  process.exit(1)
}
