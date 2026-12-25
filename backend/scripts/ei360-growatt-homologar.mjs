/**
 * Homologação da API da Growatt com a conta real. Somente leitura; não grava em banco.
 *   cd backend && npm run ei360:growatt:homologar
 *
 * O token é digitado aqui e fica só na memória. A saída não traz número de série,
 * nome de usina nem de cliente: pode ser colada numa conversa.
 */
import { createGrowattClient, energiaHoje, normalizarToken } from '../src/ei360/growatt/growattClient.js'
import { diaLocal, somarDias } from '../src/ei360/deye/deyeConnector.js'
import { pedir } from './perguntaOculta.mjs'

if (!process.stdin.isTTY) { console.error('Rode num terminal interativo.'); process.exit(2) }
const TENTATIVAS_LISTA = 10
const dormir = (ms) => new Promise((r) => setTimeout(r, ms))
const contar = (l, f) => Object.entries(l.reduce((a, x) => ({ ...a, [f(x)]: (a[f(x)] || 0) + 1 }), {})).map(([k, n]) => `${k}: ${n}`).join(' · ') || '—'

/** Forma da resposta sem valores nem séries: { min: [2 x {120 campos}] }. */
const forma = (x, n = 0) => {
  if (Array.isArray(x)) return `[${x.length} x ${x.length ? forma(x[0], n + 1) : '—'}]`
  if (x && typeof x === 'object') {
    const k = Object.keys(x)
    if (k.length > 8 || n > 5) return `{${k.length} campos}`
    return `{ ${k.map((c) => `${/^[a-zA-Z_-]{1,20}$/.test(c) ? c : '<série>'}: ${forma(x[c], n + 1)}`).join(', ')} }`
  }
  return x === null ? 'nulo' : typeof x
}
/** Acha as leituras em qualquer nível da resposta. */
const leituras = (x) => {
  if (Array.isArray(x)) return x.flatMap(leituras)
  if (!x || typeof x !== 'object') return []
  return energiaHoje(x) !== null ? [x] : Object.values(x).flatMap(leituras)
}

/** Contadores de energia diferentes de zero: o campo certo muda com o modelo. */
const contadores = (x) => Object.entries(x)
  .filter(([k, v]) => /^[a-zA-Z0-9]{1,30}$/.test(k) && /today|total/i.test(k) && String(v ?? '').trim() !== '' && Number(v) > 0)
  .map(([k, v]) => `${k}=${Number(Number(v).toFixed(2))}`).join(' ')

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
    }
  }

  console.log('\n═══ RESULTADO (pode copiar daqui para baixo) ═══')
  let eqs = []
  for (let n = 1; n <= TENTATIVAS_LISTA; n++) {
    eqs = await tentar('lista de equipamentos', () => api.equipamentos()) || []
    if (eqs.length || n === TENTATIVAS_LISTA) break
    console.log(`lista vazia (${n} de ${TENTATIVAS_LISTA}). O vínculo pode demorar; tento de novo em 1 minuto…`)
    await dormir(Number(process.env.EI360_ESPERA_MS) || 60000)
  }
  identificadores.push(...eqs.flatMap((d) => [d.deviceSn, d.datalogSn]))
  console.log(`equipamentos: ${eqs.length} · tipos: ${contar(eqs, (d) => d.deviceType)}`)

  const ontem = somarDias(diaLocal(new Date(), 'America/Fortaleza'), -1)
  for (const [k, tipo] of [...new Set(eqs.map((d) => d.deviceType))].entries()) {
    const sns = eqs.filter((d) => d.deviceType === tipo).map((d) => d.deviceSn).slice(0, 50)
    if (k) await dormir(5500)
    console.log(`\n── tipo ${tipo}, ${sns.length} equipamento(s)`)
    const u = await tentar('última leitura', () => api.ultimos(sns, tipo))
    if (u) {
      const l = leituras(u)
      console.log(`última leitura: ${forma(u)}`)
      for (const x of l.slice(0, 5)) console.log(`  ${x.time ?? '—'} · energia do dia ${energiaHoje(x)} kWh · potência ${x.pac ?? '—'} W`)
    }
    const h = await tentar(`dia ${ontem}`, () => api.dia(sns, tipo, ontem))
    if (h) {
      console.log(`dia ${ontem}: ${forma(h)}`)
      const porSerie = Map.groupBy(leituras(h), (x) => x.serialNum ?? x.deviceSn ?? x.sn ?? '?')
      let i = 0
      for (const [, l] of porSerie) {
        const v = l.map((x) => Number(energiaHoje(x))).filter(Number.isFinite)
        const t = l.map((x) => String(x.time ?? '')).sort()
        console.log(`  equipamento ${++i}: ${l.length} leituras, ${t[0]} a ${t.at(-1)} · energia do dia: maior ${Math.max(...v)} kWh`)
        const ultima = [...l].sort((a, b) => (String(a.time) < String(b.time) ? -1 : 1)).at(-1)
        if (tipo !== 'max' || i === 1) console.log(`    contadores às ${String(ultima.time).slice(11)}: ${contadores(ultima)}`)
      }
    }
  }
  console.log('\nFim.')
} catch (e) {
  console.error(`\n✗ ${e.name === 'GrowattApiError' ? e.message : 'Falha inesperada na homologação.'}`)
  process.exit(1)
}
