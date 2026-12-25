/**
 * Homologação da API Deye com a conta real. Somente leitura; não grava em banco.
 *   cd backend && node scripts/ei360-deye-homologar.mjs [us|eu|india]   (padrão: us)
 *
 * As credenciais são digitadas aqui e ficam só na memória. A saída não traz número
 * de série, nome de usina nem de cliente: pode ser colada numa conversa.
 */
import { createHash } from 'node:crypto'
import readline from 'node:readline'
import { createDeyeClient, DEYE_REGIOES } from '../src/ei360/deye/deyeClient.js'
import { diaLocal, somarDias } from '../src/ei360/deye/deyeConnector.js'

const regiao = process.argv[2] || 'us'   // Américas, inclui o Brasil
if (!DEYE_REGIOES.includes(regiao)) { console.error(`Região inválida: use ${DEYE_REGIOES.join(', ')}.`); process.exit(2) }
if (!process.stdin.isTTY) { console.error('Rode num terminal interativo.'); process.exit(2) }

function perguntar(rotulo, { oculto = false } = {}) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true })
    // Oculto: o rótulo fica numa linha própria. Se o painel muda de tamanho, o
    // readline apaga a linha atual e não a redesenha, porque a escrita está muda.
    if (oculto) process.stdout.write(`${rotulo}\n`)
    rl.question(oculto ? '' : rotulo, (v) => { rl.close(); resolve(v.trim()) })
    if (oculto) rl._writeToOutput = () => {}
  })
}

/** Pergunta sem mostrar o que foi digitado e repete até o formato fazer sentido. */
async function pedir(rotulo, valido, dica) {
  for (;;) {
    const v = await perguntar(`${rotulo} (não aparece na tela): `, { oculto: true })
    if (valido(v)) { console.log(`   ✓ recebido, ${v.length} caracteres`); return v }
    console.log(`   ✗ não parece certo: ${dica} Tente de novo.`)
  }
}

try {
  console.log('\nNada do que você colar aparece na tela. Cole só quando a pergunta surgir.\n')
  const cred = {
    regiao,
    app_id: await pedir('1/4 AppId', (v) => /^\d{8,24}$/.test(v), 'o AppId tem só números.'),
    app_secret: await pedir('2/4 AppSecret', (v) => /^[A-Za-z0-9]{24,}$/.test(v) && /[A-Za-z]/.test(v), 'o AppSecret é longo, só letras e números.'),
    email: await pedir('3/4 E-mail da conta DeyeCloud', (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'digite o e-mail completo.'),
  }
  cred.password_sha256 = createHash('sha256').update(await pedir('4/4 Senha da conta DeyeCloud', (v) => v.length > 0 && !/^[a-f0-9]{32}$/.test(v), 'está vazia ou é o AppSecret.'), 'utf8').digest('hex')

  // Texto da Deye sem nada que tenha sido digitado aqui.
  const explicar = (e) => {
    if (e.name !== 'DeyeApiError') return 'falha inesperada'
    let d = e.detalhe || ''
    for (const v of [cred.app_id, cred.app_secret, cred.email, cred.password_sha256]) d = d.split(v).join('***')
    return e.message + (d ? ` Deye diz: ${d}` : '')
  }
  /** Cada consulta falha sozinha, sem derrubar as outras. */
  const tentar = async (nome, fn) => {
    try { return await fn() } catch (e) { console.log(`${nome}: ✗ ${explicar(e)}`); return null }
  }

  let api = createDeyeClient(cred)
  const empresas = await api.empresas()
  let escolhida = empresas.length === 1 ? empresas[0] : null
  if (empresas.length > 1) {
    console.log('\nEmpresas ligadas à conta:')
    empresas.forEach((e, k) => console.log(`  ${k + 1}. ${e.companyName}`))
    while (!escolhida) escolhida = empresas[Number(await perguntar(`Digite só o número da lista, de 1 a ${empresas.length}: `)) - 1]
  }
  if (escolhida) {
    console.log(`\nEmpresa: ${escolhida.companyName}`)
    api = createDeyeClient({ ...cred, company_id: escolhida.companyId })
  }

  console.log('\n═══ RESULTADO (pode copiar daqui para baixo) ═══')
  console.log(`acesso: ${escolhida ? 'empresa' : 'pessoal'}`)
  const usinas = await tentar('usinas', () => api.usinas()) || []
  console.log(`usinas: ${usinas.length} · fusos: ${[...new Set(usinas.map((u) => u.regionTimezone))].join(', ') || '—'}`)
  const dl = await tentar('lista de equipamentos', () => api.equipamentos())
  console.log(`pela conta (/device/list): ${dl ? dl.length : 'falhou'}`)
  const amostra = usinas.slice(0, 50).map((u) => u.id)
  const porUsina = []
  for (let k = 0; k < amostra.length; k += 10) {
    porUsina.push(...(await tentar('equipamentos por usina', () => api.equipamentosDasUsinas(amostra.slice(k, k + 10))) || []))
  }
  console.log(`pelas ${amostra.length} primeiras usinas (/station/device): ${porUsina.length}`)

  const grupos = new Map()
  for (const d of dl?.length ? dl : porUsina) {
    const k = `${d.deviceType} / produto ${d.productId ?? '—'}`
    grupos.set(k, [...(grupos.get(k) || []), d])
  }
  for (const [k, l] of grupos) console.log(`  ${k}: ${l.length}`)

  const mostrar = (l) => l.map((x) => `${x.key}=${x.value} ${x.unit}`).join('; ') || '—'
  for (const [k, lista] of [...grupos].filter(([g]) => /INVERTER|MICRO_STORAGE/.test(g)).slice(0, 6)) {
    const d = lista.find((x) => (x.deviceState ?? x.connectStatus) === 1) || lista[0]
    console.log(`\n── ${k} (1 exemplo)`)
    const p = await tentar('pontos', () => api.pontos(d.deviceSn, d.deviceType))
    console.log(`fuso: ${p?.timeZone ?? '—'}`)
    const atual = (await tentar('dados atuais', () => api.atuais(d.deviceSn, d.deviceType)))?.[0]
    console.log('pontos atuais:', mostrar((atual?.dataList || []).filter((x) => x.unit && String(x.value).trim() !== '' && Number.isFinite(Number(x.value)))))
    const hoje = diaLocal(new Date(), 'America/Fortaleza')
    const dias = await tentar('diário', () => api.historicoDiario(d.deviceSn, d.deviceType, somarDias(hoje, -3), hoje)) || []
    console.log(`diário pedido de ${somarDias(hoje, -3)} a ${hoje}:`)
    for (const l of dias) console.log(`  ${l.time ?? l.collectionTime}: ${mostrar(l.itemList || [])}`)
  }
  console.log('\nFim.')
} catch (e) {
  console.error(`\n✗ ${e.name === 'DeyeApiError' ? e.message : 'Falha inesperada na homologação.'}`)
  process.exit(1)
}
