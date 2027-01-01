/**
 * catalogoFotus.check.js — fichas da distribuidora Fotus como 1º buscador (2027-01-01).
 * Sem rede: página e download injetados.
 *
 *   node backend/src/dominio/__checks__/catalogoFotus.check.js
 */
import { fichasDaPagina, fichasDoModelo, viaFotus } from '../../services/catalogoFotus.js'
import { localizarFichaNaWeb, BuscadorIndisponivel } from '../../services/buscaWebFicha.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const B = 'https://fotus.com.br/wp-content/uploads/'
const a = (titulo, arq) => `<a href="${arq.startsWith('http') ? arq : B + arq}" class="fotus-file-item" data-type="pdf" title="${titulo}" download><div>x</div></a>`
const HTML = [
  a('[PULLING ENERGY] Datasheet - PU600DNM101 (N-Type Bifacial) - 860006035', 'pu600.pdf'),
  a('[PULLING ENERGY] Datasheet - PU600DNM101 (N-Type Bifacial) - 860006035', 'pu600.pdf'),
  a('[PULLING ENERGY] Datasheet - PU(590W~630W)DNM102', 'pu102.pdf'),
  a('[PULLING ENERGY] Registro do INMETRO - PU600DNM101', 'inmetro.pdf'),
  a('[ZNSHINE] Datasheet - (560W-585W) ZXMR-UHLD132 N-Type - 860006053', 'zn585.pdf'),
  a('[ZNSHINE] Datasheet - (430W) ZXM6-NH144 - 860001105', 'zn430.pdf'),
  a('[DEYE] Datasheet - SUN-(6 e 7.5)K-G05P1-EU-CM2 (1)', 'deye6.pdf'),
  a('[DEYE] Datasheet - SUN(12-25)K-SG01HP3-EU-AM2 (AFCI)', 'deye25.pdf'),
  a('[DEYE] Datasheet - SUN-20K-G04P3-EU-CM2-LV', 'deyelv.pdf'),
  a('[PULLING ENERGY] Datasheet - PU600DNM101', 'https://outro.com/x.pdf'),
].join('\n')
const l = fichasDaPagina(HTML)
ok(l.length === 7 && l.every((x) => x.url.startsWith(B)), `lê só fichas técnicas, sem repetir e só do próprio site (${l.length})`)

const placa = (fabricante, modelo, potenciaWp) => fichasDoModelo(l, { fabricante, modelo, potenciaWp, tipo: 'modulo' })
const nomes = (us) => us.map((u) => u.split('/').pop()).join()
ok(nomes(placa('PULLING ENERGY', 'PU-600-DNM101', 600).certas) === 'pu600.pdf', 'mesmo código com traços: acha')
ok(nomes(placa('Pulling Energy', 'PU-620-DNM102', 620).certas) === 'pu102.pdf', 'faixa de potência no meio do nome')
ok(nomes(placa('ZNShine Solar', 'ZXMR-UHLD132-585', 585).certas) === 'zn585.pdf', 'faixa antes do código')
const z = placa('ZNSHINE', 'ZXM6-NH144-455', 455)
ok(!z.certas.length && nomes(z.provaveis) === 'zn430.pdf', 'mesmo código em outra potência: só provável')
ok(!placa('Outra', 'PU-600-DNM101', 600).certas.length && !placa('ZNSHINE', '455', 455).provaveis.length, 'outra marca ou nome só com a potência: nada')
const inv = (modelo) => nomes(fichasDoModelo(l, { fabricante: 'Deye', modelo, tipo: 'inversor' }).certas)
ok(inv('SUN-6K-G05P1-EU-CM2') === 'deye6.pdf' && inv('SUN-7.5K-G05P1-EU-CM2') === 'deye6.pdf' && inv('SUN-7K-G05P1-EU-CM2') === '', 'inversor "(6 e 7.5)K": só as duas potências')
ok(inv('SUN-15K-SG01HP3-EU-AM2') === 'deye25.pdf' && inv('SUN-30K-SG01HP3-EU-AM2') === '', 'inversor "(12-25)K": dentro da faixa')
ok(inv('SUN-20K-G04P3-EU-CM2') === '', 'versão LV não serve ao modelo sem LV')

// ── buscador: cache, pane e integração ───────────────────────────────────────
const alvo = { fabricante: 'PULLING ENERGY', modelo: 'PU-600-DNM101', tipo: 'modulo', potenciaWp: 600 }
let idas = 0
const pagina = async () => { idas++; return { ok: true, text: async () => HTML } }
const cai = async () => { idas++; throw new Error('fora do ar') }
const t0 = Date.now()
ok(await viaFotus(alvo, { fetchFn: cai, agora: t0 }) === null, 'site fora do ar: pula, sem erro')
ok(await viaFotus(alvo, { fetchFn: pagina, agora: t0 + 60000 }) === null && idas === 1, 'e não insiste por 30 min')
const t1 = t0 + 31 * 60000
ok((await viaFotus(alvo, { fetchFn: pagina, agora: t1 }))?.length === 1, 'volta e acha')
await viaFotus(alvo, { fetchFn: pagina, agora: t1 + 3600000 })
ok(idas === 2, 'página lida uma vez por dia')
ok((await viaFotus(alvo, { fetchFn: cai, agora: t1 + 25 * 3600000 }))?.length === 1, 'caiu no dia seguinte: usa a última lista boa')

const fotus = ['fotus', (x) => viaFotus(x, { fetchFn: pagina, agora: t1 })]
let brave = 0
const comBrave = ['brave', async () => { brave++; return ['https://znshine.com/a.pdf'] }]
const r1 = await localizarFichaNaWeb(alvo, { buscadores: [fotus, comBrave] })
ok(r1.buscadores.join() === 'fotus' && brave === 0, 'achou na Fotus: não gasta os outros buscadores')
const r2 = await localizarFichaNaWeb({ fabricante: 'ZNSHINE', modelo: 'ZXM6-NH144-455', tipo: 'modulo', potenciaWp: 455 }, { buscadores: [fotus, comBrave] })
ok(r2.buscadores.join() === 'fotus,brave' && r2.candidatos.length === 2, 'só provável: os outros também procuram')
const r3 = await localizarFichaNaWeb({ ...alvo, modelo: 'XX-99-YYY' }, { buscadores: [fotus, ['gemini', async () => { throw new BuscadorIndisponivel('gemini', 'cota') }]] })
ok(r3.buscadores.length === r3.indisponiveis.length, 'nada na Fotus e Gemini fora: continua "busca indisponível"')

console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo.')
process.exit(falhas ? 1 : 0)
