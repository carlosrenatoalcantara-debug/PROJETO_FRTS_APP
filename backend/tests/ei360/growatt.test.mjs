import test from 'node:test'
import assert from 'node:assert/strict'
import { createGrowattClient, GrowattApiError, normalizarToken } from '../../src/ei360/growatt/growattClient.js'

const TOKEN = 'tokenficticio0123456789'
const json = (corpo) => ({ ok: true, status: 200, json: async () => ({ error_code: 0, error_msg: '', ...corpo }) })
const montar = (respostas) => {
  const pedidos = []
  const api = createGrowattClient({ token: TOKEN }, {
    esperar: async () => {},
    fetchImpl: async (url, o) => {
      pedidos.push({ url: new URL(url), ...o })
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

test('só GET, token no cabeçalho, sem seguir redirecionamento e com paginação', async () => {
  const { api, pedidos } = montar([json({ data: { plants: Array(100).fill({ plant_id: 1 }) } }), json({ data: { plants: [{ plant_id: 2 }] } })])
  assert.equal((await api.usinas()).length, 101)
  assert.deepEqual(pedidos.map((p) => [p.method, p.redirect, p.url.searchParams.get('page')]), [['GET', 'error', '1'], ['GET', 'error', '2']])
  assert.equal(pedidos[0].headers.token, TOKEN)
  assert.equal(pedidos[0].url.href.includes(TOKEN), false)
  assert.equal(pedidos[0].url.host, 'openapi.growatt.com')
})

test('energia do dia devolve o número da resposta', async () => {
  const { api, pedidos } = montar([json({ data: 168.9 })])
  assert.equal(await api.energiaDoDia('SN-X', '2026-12-24'), 168.9)
  assert.equal(pedidos[0].url.searchParams.get('date'), '2026-12-24')
})

test('erros: recusa e limite não repetem nem vazam texto; rede e 5xx repetem', async () => {
  for (const [error_code, tipo] of [[10011, 'GROWATT_TOKEN'], [10012, 'GROWATT_LIMITE'], [10001, 'GROWATT_RECUSOU']]) {
    const { api, pedidos } = montar([json({ error_code, error_msg: `eco ${TOKEN}` })])
    await assert.rejects(api.usinas(), (e) => e.codigo === tipo && !e.message.includes(TOKEN))
    assert.equal(pedidos.length, 1)
  }
  const { api, pedidos } = montar([new Error('rede'), { ok: false, status: 503 }, json({ data: { plants: [] } })])
  assert.deepEqual(await api.usinas(), [])
  assert.equal(pedidos.length, 3)
})

test('cliente só tem leitura', () => {
  assert.deepEqual(Object.keys(montar([]).api).sort(), ['energiaDaUsina', 'energiaDoDia', 'equipamentos', 'usinas'])
})
