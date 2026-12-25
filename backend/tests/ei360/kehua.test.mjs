import test from 'node:test'
import assert from 'node:assert/strict'
import { createKehuaClient, KehuaApiError, leiturasDoHistorico, normalizarChave } from '../../src/ei360/kehua/kehuaClient.js'

const CHAVE = 'chave-ficticia-0123456789'
const json = (data, code = '0', message = null) => ({ ok: true, status: 200, json: async () => ({ code, message, data }) })
const montar = (respostas) => {
  const pedidos = []
  const api = createKehuaClient({ api_key: CHAVE }, {
    esperar: async () => {},
    fetchImpl: async (url, o) => {
      pedidos.push({ url, ...o, corpo: Object.fromEntries(new URLSearchParams(o.body)) })
      const r = respostas.shift()
      if (r instanceof Error) throw r
      return r
    },
  })
  return { api, pedidos }
}

test('chave: aceita com prefixo e recusa vazia, mascarada ou com quebra de linha', () => {
  assert.equal(normalizarChave(` apiKey ${CHAVE} `), CHAVE)
  for (const v of ['', null, 'abc****wxyz', 'chave com espaco', 'abcdefgh\nX: 1']) assert.throws(() => normalizarChave(v), KehuaApiError)
})

test('pagina as usinas, manda a chave no cabeçalho e nunca segue redirecionamento', async () => {
  const cheia = Array.from({ length: 100 }, (_, i) => ({ stationId: i }))
  const { api, pedidos } = montar([json({ result: cheia, pageSize: 100 }), json({ result: [{ stationId: 100 }], pageSize: 100 })])
  assert.equal((await api.usinas()).length, 101)
  assert.deepEqual(pedidos.map((p) => p.corpo.pageNumber), ['1', '2'])
  assert.equal(pedidos[0].headers.Authorization, `apiKey ${CHAVE}`)
  assert.equal(pedidos[0].redirect, 'error')
  assert.equal(pedidos[0].corpo.clientType, 'open-api')
  assert.equal(pedidos[0].url.includes(CHAVE), false)
})

test('equipamentos podem vir como lista direta', async () => {
  const { api, pedidos } = montar([json([{ sn: 'A' }])])
  assert.deepEqual(await api.equipamentos(), [{ sn: 'A' }])
  assert.equal(pedidos.length, 1)
})

test('erros: chave recusada e limite não repetem; queda de rede e 5xx repetem', async () => {
  for (const [code, tipo] of [['901', 'KEHUA_CHAVE'], ['111000', 'KEHUA_CHAVE'], ['250025', 'KEHUA_LIMITE'], ['999', 'KEHUA_RECUSOU']]) {
    const { api, pedidos } = montar([json(null, code, `eco ${CHAVE}`)])
    await assert.rejects(api.usinas(), (e) => e.codigo === tipo && !e.message.includes(CHAVE))
    assert.equal(pedidos.length, 1)
  }
  const { api, pedidos } = montar([new Error('rede'), { ok: false, status: 502 }, json([])])
  assert.deepEqual(await api.usinas(), [])
  assert.equal(pedidos.length, 3)
})

test('cliente só tem leitura', () => {
  const { api } = montar([])
  assert.deepEqual(Object.keys(api).sort(), ['atuais', 'equipamentos', 'historico', 'usinaAgora', 'usinas'])
})

test('histórico aninhado sai plano e em ordem de horário', () => {
  const r = leiturasDoHistorico({ result: [[{ sn: 'A', historyDataList: [{ collectTime: 2 }, { collectTime: 1 }] }]] })
  assert.deepEqual(r.map((x) => x.collectTime), [1, 2])
  assert.deepEqual(leiturasDoHistorico(null), [])
})
