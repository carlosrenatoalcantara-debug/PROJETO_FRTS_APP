/** Favorito da Alice: o arquivo publicado é o gerado do src, e roda sem a extensão. node tests/favorito.check.cjs */
const fs = require('fs')
const path = require('path')
const { createRequire } = require('module')
const req = createRequire(path.join(__dirname, '../../frontend/package.json'))
const { JSDOM } = req('jsdom')
const { gerar, DESTINO } = require('../gerar-favorito.cjs')

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

const codigo = gerar()
ok(fs.existsSync(DESTINO) && fs.readFileSync(DESTINO, 'utf8').replace(/\r\n/g, '\n') === codigo,
  'frontend/public/alice/alice.js igual ao gerado (rode node extensao-alice/gerar-favorito.cjs)')

async function main() {
  // Portal simulado, sem chrome.*; a aba do Forte Solar (opener) responde com a folha.
  const dom = new JSDOM('<body><form id="solicitacao"></form></body>', { url: 'https://gdneoenergiacosern.neoenergia.com/pages/NformularioBasico.jsf', runScripts: 'outside-only' })
  const w = dom.window
  const pedidos = []
  w.opener = { postMessage: (m, origem) => {
    pedidos.push(origem)
    if (origem === 'https://projeto-frts-app.vercel.app') {
      setTimeout(() => w.dispatchEvent(new w.MessageEvent('message', { origin: origem, data: { tipo: 'alice:folha', projetoId: 'p1', folha: { blocos: [] } } })), 5)
    }
  } }
  w.eval(codigo)
  const painel = w.document.getElementById('alice-painel')
  ok(!!painel && /Alice IA/.test(painel.textContent), 'sem extensão: o painel aparece no portal')
  await new Promise((r) => setTimeout(r, 50))
  ok(pedidos.includes('https://projeto-frts-app.vercel.app') && /Folha carregada/.test(w.document.getElementById('alice-msg').textContent),
    'pede a folha à aba do Forte Solar e recebe')
  // Mensagem de outra origem é ignorada.
  const d2 = new JSDOM('<body></body>', { url: 'https://gdneoenergiacosern.neoenergia.com/pages/NformularioBasico.jsf', runScripts: 'outside-only' })
  d2.window.opener = { postMessage: () => setTimeout(() => d2.window.dispatchEvent(new d2.window.MessageEvent('message', { origin: 'https://site-estranho.example', data: { tipo: 'alice:folha', folha: { blocos: [] } } })), 5) }
  d2.window.eval(codigo)
  await new Promise((r) => setTimeout(r, 30))
  ok(!/Folha carregada/.test(d2.window.document.getElementById('alice-msg').textContent), 'folha vinda de outra origem é ignorada')
  // 2.6: Revisão (Passo 3). Só oferece gravar o protocolo com a UC do projeto; grava só no clique.
  const FORTE = 'https://projeto-frts-app.vercel.app'
  const folha3 = { blocos: [{ campos: [{ chave: 'uc_codigo', valor: '7000123456', portal_id: 'codUC' }] }] }
  async function revisao(uc) {
    const d = new JSDOM(`<body><p>O número para acompanhamento desta solicitação é 2612000001.</p><input id="dados_calculados:codUC" value="${uc}" disabled></body>`,
      { url: 'https://gdneoenergiacosern.neoenergia.com/pages/Nrevisao.jsf', runScripts: 'outside-only' })
    const enviados = []
    d.window.opener = { postMessage: (m, origem) => {
      if (origem !== FORTE) return
      enviados.push(m)
      const resp = m.tipo === 'alice:pedir-folha' ? { tipo: 'alice:folha', projetoId: 'p1', folha: folha3 } : { tipo: 'alice:protocolo', situacao: 'gravado' }
      setTimeout(() => d.window.dispatchEvent(new d.window.MessageEvent('message', { origin: FORTE, data: resp })), 5)
    } }
    d.window.eval(codigo)
    await new Promise((r) => setTimeout(r, 40))
    return { doc: d.window.document, enviados }
  }
  const certo = await revisao('7000123456')
  const botao = certo.doc.getElementById('alice-protocolo')
  ok(!!botao && certo.enviados.every((m) => m.tipo === 'alice:pedir-folha'), 'Passo 3: oferece gravar o protocolo, e não grava sozinho')
  botao?.click()
  await new Promise((r) => setTimeout(r, 40))
  const g = certo.enviados.find((m) => m.tipo === 'alice:gravar-protocolo')
  ok(g?.projetoId === 'p1' && g?.protocolo === '2612000001' && /gravado/.test(certo.doc.getElementById('alice-msg').textContent), 'Passo 3: o clique grava o protocolo no projeto da folha')
  const errado = await revisao('7000999999')
  ok(!errado.doc.getElementById('alice-protocolo') && /NÃO é a do projeto/.test(errado.doc.getElementById('alice-msg').textContent), 'Passo 3: pedido de outro cliente avisa e não oferece gravar')
  // Fora do portal: não monta nada.
  const d3 = new JSDOM('<body></body>', { url: 'https://outro.example/', runScripts: 'outside-only' })
  let alerta = ''; d3.window.alert = (t) => { alerta = t }
  d3.window.eval(codigo)
  ok(!d3.window.document.getElementById('alice-painel') && /portal da Cosern/.test(alerta), 'fora do portal: só avisa')
}

main().then(() => {
  console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTodas as verificações passaram.')
  process.exit(falhas ? 1 : 0)
}).catch((e) => { console.error(e); process.exit(1) })
