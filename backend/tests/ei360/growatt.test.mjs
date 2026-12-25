import test from 'node:test'
import assert from 'node:assert/strict'
import { createGrowattClient, energiaHoje, GrowattApiError, normalizarToken } from '../../src/ei360/growatt/growattClient.js'

const TOKEN = 'tokenficticio0123456789'
const json = (corpo) => ({ ok: true, status: 200, json: async () => ({ code: 0, message: 'SUCCESSFUL_OPERATION', ...corpo }) })
const montar = (respostas) => {
  const pedidos = []
  const api = createGrowattClient({ token: TOKEN }, {
    esperar: async () => {},
    fetchImpl: async (url, o) => {
      pedidos.push({ ...o, url, corpo: Object.fromEntries(new URLSearchParams(o.body)) })
      const r = respostas.shift()
      if (r instanceof Error) throw r
      return r
    },
  })
  return { api, pedidos }
}

test('token inválido é recusado antes de sair da máquina', () => {
  for (const v of ['', null, 'curto', 'com espaco no meio 123', 'a\nb: c0000000000000000']) assert.throws(() => normalizarToken(v), GrowattApiError)
})

test('lista pagina, manda o token só no cabeçalho e não segue redirecionamento', async () => {
  const { api, pedidos } = montar([json({ data: { pages: 2, data: [{ deviceSn: 'A' }] } }), json({ data: { pages: 2, lastPager: true, data: [{ deviceSn: 'B' }] } })])
  assert.deepEqual((await api.equipamentos()).map((d) => d.deviceSn), ['A', 'B'])
  assert.deepEqual(pedidos.map((p) => p.corpo), [{ page: '1' }, { page: '2' }])
  assert.equal(pedidos[0].headers.token, TOKEN)
  assert.equal(pedidos[0].redirect, 'error')
  assert.equal(pedidos[0].url, 'https://openapi.growatt.com/v4/new-api/queryDeviceList')
})

test('lista vazia não repete', async () => {
  const { api, pedidos } = montar([json({ data: { pages: 0, data: [] } })])
  assert.deepEqual(await api.equipamentos(), [])
  assert.equal(pedidos.length, 1)
})

test('dia vai em lote e recusa lista vazia ou acima do limite', async () => {
  const { api, pedidos } = montar([json({ data: {} })])
  await api.dia(['A', 'B'], 'min', '2026-12-24')
  assert.deepEqual(pedidos[0].corpo, { deviceSn: 'A,B', deviceType: 'min', date: '2026-12-24' })
  assert.throws(() => api.dia([], 'min', '2026-12-24'), GrowattApiError)
  assert.throws(() => api.dia(Array(51).fill('A'), 'min', '2026-12-24'), GrowattApiError)
})

test('erros: recusa e limite não repetem nem vazam texto; rede e 5xx repetem', async () => {
  for (const [code, tipo] of [[2, 'GROWATT_TOKEN'], [102, 'GROWATT_LIMITE'], [12, 'GROWATT_PERMISSAO'], [1, 'GROWATT_RECUSOU']]) {
    const { api, pedidos } = montar([json({ code, message: `eco ${TOKEN}` })])
    await assert.rejects(api.equipamentos(), (e) => e.codigo === tipo && !e.message.includes(TOKEN))
    assert.equal(pedidos.length, 1)
  }
  const { api, pedidos } = montar([new Error('rede'), { ok: false, status: 503 }, json({ data: { data: [] } })])
  assert.deepEqual(await api.equipamentos(), [])
  assert.equal(pedidos.length, 3)
})

test('energia do dia: campo muda com o tipo e zero é leitura válida', () => {
  assert.equal(energiaHoje({ powerToday: 0 }), 0)
  assert.equal(energiaHoje({ eacToday: '12.3', powerToday: 9 }), '12.3')
  assert.equal(energiaHoje({}), null)
})

test('cliente só tem leitura', () => {
  assert.deepEqual(Object.keys(montar([]).api).sort(), ['dia', 'equipamentos', 'ultimos'])
})
