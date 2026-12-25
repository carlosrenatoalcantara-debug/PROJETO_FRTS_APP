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

  let api = createDeyeClient(cred)
  const empresas = await api.empresas()
  if (empresas.length) {
    console.log('\nEmpresas ligadas à conta:')
    empresas.forEach((e, i) => console.log(`  ${i + 1}. ${e.companyName} (${e.roleName})`))
    const n = Number(await perguntar('Número da empresa (vazio = conta pessoal): '))
    if (n >= 1 && n <= empresas.length) api = createDeyeClient({ ...cred, company_id: empresas[n - 1].companyId })
  }

  console.log('\n═══ RESULTADO (pode copiar daqui para baixo) ═══')
  const usinas = await api.usinas()
  console.log(`usinas: ${usinas.length} · fusos: ${[...new Set(usinas.map((u) => u.regionTimezone))].join(', ') || '—'}`)
  const equipamentos = await api.equipamentos()
  const grupos = new Map()
  for (const d of equipamentos) {
    const k = `${d.deviceType} / produto ${d.productId ?? '—'}`
    grupos.set(k, [...(grupos.get(k) || []), d])
  }
  console.log(`equipamentos: ${equipamentos.length}`)
  for (const [k, l] of grupos) console.log(`  ${k}: ${l.length}`)

  for (const [k, lista] of [...grupos].filter(([g]) => /INVERTER|MICRO_STORAGE/.test(g)).slice(0, 6)) {
    const d = lista.find((x) => x.deviceState === 1) || lista[0]
    console.log(`\n── ${k} (1 exemplo)`)
    try {
      const p = await api.pontos(d.deviceSn, d.deviceType)
      console.log(`fuso: ${p.timeZone ?? '—'}`)
      const [atual] = await api.atuais(d.deviceSn, d.deviceType)
      const numericos = (atual?.dataList || []).filter((x) => x.unit && String(x.value).trim() !== '' && Number.isFinite(Number(x.value)))
      console.log('pontos atuais:', numericos.map((x) => `${x.key}=${x.value} ${x.unit}`).join('; ') || '—')
      const hoje = diaLocal(new Date(), p.timeZone || 'America/Fortaleza')
      const dias = await api.historicoDiario(d.deviceSn, d.deviceType, somarDias(hoje, -3), hoje)
      console.log(`diário pedido de ${somarDias(hoje, -3)} a ${hoje}:`)
      for (const l of dias) console.log(`  ${l.time ?? l.collectionTime}: ${(l.itemList || []).map((x) => `${x.key}=${x.value} ${x.unit}`).join('; ')}`)
    } catch (e) { console.log(`falhou: ${e.message}`) }
  }
} catch (e) {
  console.error(`\n✗ ${e.name === 'DeyeApiError' ? e.message : 'Falha inesperada na homologação.'}`)
  process.exit(1)
}
