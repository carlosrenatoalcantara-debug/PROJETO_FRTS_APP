/**
 * forteCharge.check.js — Forte Charge (25/12/2026), ponta a ponta com banco em memória.
 *
 * Os números são os do primeiro fechamento feito à mão pelo dono (26 recargas,
 * R$ 283,74 a restituir, R$ 128,81 de resultado). Nomes, telefones, UC e nº de
 * sessão são fictícios.
 *
 *   node backend/src/dominio/__checks__/forteCharge.check.js
 */
import http from 'node:http'
import crypto from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import express from 'express'
import mongoose from 'mongoose'
import PDFDocument from 'pdfkit'
import { MongoMemoryServer } from 'mongodb-memory-server'

process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex')
process.env.JWT_REFRESH_SECRET = crypto.randomBytes(48).toString('hex')
process.env.ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex')

const { arred, numeroBr, dataHoraFortaleza, mesLocal } = await import('../charge/util.js')
const { totaisDasRecargas, valorDoKwh, vigenteNoMes } = await import('../charge/calculo.js')
const { documentoValido } = await import('../charge/documento.js')
const { lerFaturaFechamento } = await import('../charge/faturaFechamento.js')
const { casar, lerCsvRecargas, lerPdfResultados } = await import('../charge/relatorioPlataforma.js')
const { primeiroDiaSemRelatorio } = await import('../charge/pendencias.js')
const { fecharMes, montarMes, textoDoPdf } = await import('../../services/chargeService.js')
const { rodarEnvios } = await import('../../services/chargeEnvio.js')
const { tarefasDoDia, emailDoSindico } = await import('../charge/envio.js')
const { ChargeAcesso, ChargeEnvio, ChargeFechamento, ChargeLocal, ChargeRecarga } = await import('../../models/Charge.js')
const { default: User } = await import('../../models/User.js')
const { default: rotas } = await import('../../routes/charge.js')
const freios = await import('../../routes/chargePortal.js')
const { decodificarUsuario, exigirOrganizacao, protegerBloco } = await import('../../middleware/rbacMiddleware.js')
const { default: JWTService } = await import('../../security/jwt.js')

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const secao = (t) => console.log(`\n── ${t}`)
const erroDe = (f) => { try { f(); return null } catch (e) { return e.codigo ?? e.message } }

// ── arquivos fictícios no formato real ───────────────────────────────────
const NOMES = ['Ana Teste da Silva', 'Bruno Teste', 'Carla Teste Lima']
const FONES = ['+5584900000001', '+5584900000002', '+5584900000003']
const ESTACAO = 'ESTACAO TESTE - Estação PRIVADA'
const LINHAS = JSON.parse(readFileSync(new URL('./fixtures/chargeRecargas.json', import.meta.url), 'utf8'))
  .map(([id, ini, min, n, kwh, bruto, taxa, repasse, gestao]) => ({ id, ini, min, n, kwh, bruto, taxa, repasse, gestao }))
const v = (x, c = 2) => x.toFixed(c).replace('.', ',')
const br = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)} ${iso.slice(11, 16)}`
const soma = (l, c) => arred(l.reduce((t, r) => t + r[c], 0))
const TOTAL = { kwh: 269.244, bruto: 481.95, taxa: 28.61, repasse: 438.88, gestao: 14.46 }
const CAB = ['Data/hora · Recarga Cliente kWh Bruto Cupons e ajustes Fee ClubeCharger', '(estimado)', 'Repasse do Operador']
const linhasPdf = (l = LINHAS, total = TOTAL, de = '01/12/2026', ate = '22/12/2026') => {
  const out = ['Zee Flow Eletropostos', 'Relatório de recargas e resultados', `${de} a ${ate} · Sessões cobradas · início da recarga`, 'Detalhamento das recargas', ESTACAO, ...CAB]
  for (const r of l) out.push(`${br(r.ini)} ·`, `#${r.id}`, `${NOMES[r.n]} ${v(r.kwh)} BRL ${v(r.bruto)} BRL 0,00 BRL ${v(r.taxa)} BRL ${v(r.repasse)}`, `Gestão (líquido): BRL ${v(r.gestao)}`)
  out.push(`Total da estação ${l.length} recargas ${v(total.kwh, 3)} BRL ${v(total.bruto)} BRL 0,00 BRL ${v(total.taxa)} BRL ${v(total.repasse)}`, `Gestão (líquido): BRL ${v(total.gestao)}`)
  return out
}
const pdfDe = (linhas) => new Promise((res) => {
  const d = new PDFDocument({ size: 'A4', margin: 30 }); const p = []
  d.on('data', (c) => p.push(c)); d.on('end', () => res(Buffer.concat(p)))
  d.fontSize(8); for (const l of linhas) d.text(l.replace(/\t/g, ' '), 30, undefined, { width: 535 }); d.end()
})
const fimDe = (r) => new Date(Date.parse(`${r.ini}:00Z`) + r.min * 60000).toISOString().slice(0, 16)
const CSV_CAB = 'Estação;Usuário;Telefone;Data/hora (America/Fortaleza);Conector;Status;Origem;Energia;Valor;Modalidade de utilização;ID da tag;Apelido da tag;Frota'
const linhaCsv = (r) => `${ESTACAO};${NOMES[r.n]};${FONES[r.n]};${br(fimDe(r))};Conector 1;Encerrada;Pix;${v(r.kwh)} kWh;BRL ${v(r.bruto)};;;;`
const csvDe = (l, extra = []) => Buffer.from(`\uFEFF${[CSV_CAB, ...l.map(linhaCsv), ...extra].join('\r\n')}\r\n`)
const TARDIA = { n: 0, ini: '2026-12-24T16:00', min: 124, kwh: 12.07, bruto: 21.6 }

const COSERN = (extra = [], total = '2.413,30') => [
  'Consumo-TUSD kWh 2.290,00 0,64562587 1.478,48 78,17 1.478,48 20,00 295,70 0,48236000',
  'Consumo-TE kWh 2.290,00 0,39276153 899,42 47,56 899,42 20,00 179,88 0,29344000',
  'Ilum. Púb. Municipal 266,48', 'Comp.FIC Mês 10/26 231,08-', ...extra,
  'www.neoenergia.com|Ligue grátis 116', 'COMPANHIA ENERGÉTICA DO RIO GRANDE DO NORTE',
  'NÚMERO DA UNIDADE CONSUMIDORA', '1.111.222.333-44', 'DATAS DE LEITURAS LEITURA ANTERIOR 05/11/2026 LEITURA ATUAL 08/12/2026 N° DE DIAS 33',
  'REF:MÊS/ANO', '12/2026 VENCIMENTO', 'TOTAL A PAGAR R$', total, 'CONSUMO FATURADO N°DIAS FAT', 'DEZ26 2290 33', 'NOV26 1778 30',
  'Pagamento em atraso gera multa 2%(Res.1.000/ANEEL),', 'juros 1% a.m (lei 10.438/02) 99,00']
const ENEL = ['Companhia Energética do Ceará', 'Residencial TRIFÁSICO 20/10/2026 18/11/2026 29 17/12/2026', '11/2026', '11110000 / 22220000 R$ 5.820,79',
  'Itens de Fatura Unid. Quant. Preço unit (R$)', 'CIP ILUM PUB PREF MUNICIPAL 181,98 0,00 0,00 0,00% 0,00',
  '\tEnergia Consumida Faturada TE kWh 6.237 0,27388 1.708,21 36,47 1.708,21 20,00% 341,64 0,21326', '\tEnergia Ativa Fornecida TE kWh 59 0,27407 16,17 0,36 16,17 20,00% 3,23 0,21326',
  '\tEnergia Atv Inj TE mUC 11/2026 mPT GD2 kWh 59 0,27373- 16,15- 0,34- 16,15- 20,00% 3,23- 0,21326', '\tEnergia Atv Inj TUSD mUC 11/2026 mPT GD2 kWh 59 0,32678- 19,28- 0,51- 0,00 0,00% 0,00 0,31825',
  '\tEnergia Ativa Fornecida TUSD kWh 59 0,62712 37,00 0,78 37,00 20,00% 7,40 0,48849', '\tEnergia Consumida Faturada TUSD kWh 6.237 0,62736 3.912,86 83,58 3.912,86 20,00% 782,57 0,48849',
  'Subtotal Faturamento 5.638,81', 'NOV26 6296.00 29 LID']

// ── 1 · números e datas ──────────────────────────────────────────────────
secao('números e datas')
ok(arred(1.005) === 1.01 && arred(-1.005) === -1.01 && arred(NaN) === null, 'meio centavo arredonda para cima')
ok(numeroBr('1.478,48') === 1478.48 && numeroBr('231,08-') === -231.08 && numeroBr('6.237') === 6237 && numeroBr('12a') === null, 'números em português')
ok(dataHoraFortaleza('31/02/2026 10:00') === null, 'data que não existe é recusada')
ok(mesLocal(dataHoraFortaleza('31/12/2026 23:30')) === '2026-12', '23:30 de 31/12 é dezembro no horário local')

// ── 2 · conta de luz ─────────────────────────────────────────────────────
secao('conta de luz')
const cos = lerFaturaFechamento(COSERN().join('\n'))
ok(cos.soma_confere && cos.total === 2413.3 && cos.kwh_faturado === 2290 && cos.referencia === '2026-12' && cos.itens.length === 4, 'Cosern: total, kWh do mês (não a média) e referência')
ok(valorDoKwh(cos).valor_kwh === 1.053843, 'Cosern: valor do kWh 1,0538')
const enel = lerFaturaFechamento(ENEL.join('\n'))
ok(enel.soma_confere && enel.total === 5820.79 && enel.kwh_faturado === 6296 && enel.referencia === '2026-11' && enel.avisos.length === 0, 'Enel: total e 6.296 kWh')
ok(valorDoKwh(enel).creditos === 35.43 && valorDoKwh(enel).valor_kwh === 0.924522, 'Enel: valor pago ÷ consumo')
const solar = lerFaturaFechamento(['Companhia Energética do Ceará', '11/2026', '11110000 / 22220000 R$ 1.911,81', 'Itens de Fatura Unid.', 'Ajuste Financeiro A Crédito 142,50- 0,00 0,00', 'CIP ILUM PUB PREF MUNICIPAL 359,76 0,00',
  'Energia Ativa Fornecida TE kWh 8.351 0,27389 2.287,22 48,85', 'Energia Atv Inj TE oUC 09/2026 mPT GD1 kWh 8.348 0,27387- 2.287,13- 48,82-', 'Energia Atv Inj TUSD oUC 10/2026 mPT GD2 kWh 8.348 0,42461- 3.544,61- 94,61-',
  'Energia Ativa Fornecida TUSD kWh 8.351 0,62736 5.239,07 111,89', 'Subtotal Faturamento 1.694,55', 'NOV26 8351.00 29 LID'].join('\n'))
ok(solar.soma_confere && solar.kwh_faturado === 8351 && valorDoKwh(solar).creditos === 5831.74 && valorDoKwh(solar).valor_kwh === 0.228932 && valorDoKwh(solar).creditos_pagos === null, 'crédito solar: só o que foi pago na conta, 1.911,81 ÷ 8.351')
const real = valorDoKwh({ ...solar, creditos_pagos: 4665.39 })
ok(real.base === 6577.2 && real.valor_kwh === 0.787594, 'créditos pagos à parte entram em reais: 6.577,20 ÷ 8.351')
ok(valorDoKwh({ ...solar, creditos_pagos: 0 }).creditos_pagos === 0 && valorDoKwh({ ...cos, creditos_pagos: 50 }).valor_kwh === 1.053843, 'zero é resposta; conta sem crédito ignora o campo')
ok(valorDoKwh({ ...solar, itens: solar.itens.map((x) => ({ ...x, fora_do_calculo: x.categoria === 'injetada' })) }).valor_kwh === 0.228932, 'conta gravada na regra antiga: mesmo resultado')
const atraso = lerFaturaFechamento(COSERN(['Multa 11/2026 40,00', 'Juros de Mora 11/2026 5,50', 'Parcelamento 3/10 100,00'], '2.558,80').join('\n'))
ok(atraso.soma_confere && valorDoKwh(atraso).encargos === 145.5 && valorDoKwh(atraso).valor_kwh === 1.053843, 'multa, juros e parcelamento não mudam o valor do kWh')
ok(lerFaturaFechamento(COSERN([], '2.500,00').join('\n')).soma_confere === false, 'itens que não somam o total: não confere')
ok(lerFaturaFechamento('qualquer coisa').total === null, 'conta desconhecida: nada é inventado')
ok(valorDoKwh({ total: 10, kwh_faturado: 0, itens: [] }) === null, 'sem kWh não há divisão por zero')

// ── 3 · arquivos ─────────────────────────────────────────────────────────
secao('arquivos do Clube Charger')
const lido = lerPdfResultados(linhasPdf().join('\n'))
ok(lido.recargas.length === 26 && lido.totais[0].kwh === 269.244 && lido.recargas[0].estacao === ESTACAO, 'PDF: 26 recargas e totais')
ok(erroDe(() => lerPdfResultados(linhasPdf(LINHAS, { ...TOTAL, bruto: 482.95 }).join('\n'))) === 'TOTAIS_DIVERGENTES', 'PDF com total diferente das linhas: recusado')
const umCentavo = lerPdfResultados(linhasPdf(LINHAS, { ...TOTAL, bruto: 481.96 }).join('\n'))
ok(umCentavo.totais[0].bruto === 481.96, 'PDF com 1 centavo de arredondamento entre linhas e total: aceito')
ok(totaisDasRecargas(umCentavo.recargas, [{ totais: umCentavo.totais[0], sessoes: umCentavo.recargas.map((r) => r.sessao_id) }]).bruto === 481.96, 'nesse caso vale o total oficial')
const quebrado = linhasPdf(); quebrado.splice(quebrado.findIndex((l) => l.startsWith('Gestão')), 1)
ok(['LEITURA_INCOMPLETA', 'TOTAIS_DIVERGENTES'].includes(erroDe(() => lerPdfResultados(quebrado.join('\n')))), 'PDF com recarga ilegível: recusado')
const partido = linhasPdf(); partido.splice(partido.indexOf(`#${LINHAS[3].id}`) + 1, 0, '', '-- 7 of 8 --', '', 'Zee Flow Eletropostos', 'Relatório de recargas e resultados', '01/12/2026 a 22/12/2026 · Sessões cobradas · início da recarga', 'Gerado em 23/12/2026 20:06 | America/Fortaleza Página 8', ESTACAO, ...CAB)
let nomePartido = null; try { nomePartido = lerPdfResultados(partido.join('\n')).recargas[3].cliente_nome } catch (e) { nomePartido = e.codigo }
ok(nomePartido === NOMES[LINHAS[3].n], 'recarga partida entre duas páginas mantém o nome certo')
const doCsv = lerCsvRecargas(csvDe(LINHAS, [linhaCsv(TARDIA)]).toString())
const par = casar(lido.recargas, doCsv)
ok(par.pares.size === 26 && par.semCsv.length === 0 && par.semPdf.length === 1, 'as 26 casam; a de 24/12 fica separada')
const igual = [{ sessao_id: 'a', estacao: ESTACAO, cliente_nome: 'X', kwh: 5, bruto: 9, inicio: new Date('2026-12-01T10:00Z') }, { sessao_id: 'b', estacao: ESTACAO, cliente_nome: 'X', kwh: 5, bruto: 9, inicio: new Date('2026-12-01T10:05Z') }]
const gemeas = casar(igual, igual.map((r) => ({ ...r, fim: new Date(+r.inicio + 36e5) })))
ok(gemeas.pares.size === 0 && gemeas.semCsv.every((s) => s.ambigua), 'duas recargas idênticas: não casa por palpite')
ok(primeiroDiaSemRelatorio('2026-12', [{ de: '2026-12-01', ate: '2026-12-22' }]) === '2026-12-23' && primeiroDiaSemRelatorio('2026-12', [{ de: '2026-12-20', ate: '2027-01-03' }, { de: '2026-11-25', ate: '2026-12-22' }]) === null, 'dias sem relatório são percebidos')
ok(vigenteNoMes([{ desde: '2026-01', aliquota_pct: 6 }, { desde: '2027-01', aliquota_pct: 8 }], '2026-12').aliquota_pct === 6, 'alíquota nova não altera mês antigo')

// ── 4 · ponta a ponta ────────────────────────────────────────────────────
secao('ponta a ponta')
const mongo = await MongoMemoryServer.create()
let servidor
try {
  await mongoose.connect(mongo.getUri())
  await Promise.all(['ChargeLocal', 'ChargeRecarga', 'ChargeImportacao', 'ChargeFatura', 'ChargeFechamento', 'ChargeAcesso'].map((m) => mongoose.model(m).init()))
  const [E1, E2] = [new mongoose.Types.ObjectId(), new mongoose.Types.ObjectId()]
  const pessoa = (nome, perfil, empresa_id) => User.create({ nome, email: `${nome}@check.test`, perfil, empresa_id, ativo: true, senha_hash: 'x'.repeat(60) })
  const jwt = new JWTService()
  const tok = (u) => jwt.generateTokenPair({ id: String(u._id), email: u.email, role: u.perfil, empresa_id: String(u.empresa_id) }).accessToken
  const [adm, dir, vis, outro] = (await Promise.all([pessoa('adm', 'administrador', E1), pessoa('dir', 'diretor', E1), pessoa('vis', 'visualizador', E1), pessoa('outro', 'administrador', E2)])).map(tok)
  const app = express(); app.use(express.json()); app.use(decodificarUsuario); app.use('/api/charge', protegerBloco('charge'), exigirOrganizacao, rotas); app.use('/api/charge-portal', freios.default)
  servidor = http.createServer(app); await new Promise((r) => servidor.listen(0, '127.0.0.1', r))
  const url = `http://127.0.0.1:${servidor.address().port}/api/charge`
  const api = async (t, metodo, rota, corpo) => {
    const form = corpo instanceof FormData
    const r = await fetch(url + rota, { method: metodo, headers: { ...(t ? { Authorization: `Bearer ${t}` } : {}), ...(corpo && !form ? { 'Content-Type': 'application/json' } : {}) }, body: form ? corpo : corpo && JSON.stringify(corpo) })
    const tipo = r.headers.get('content-type') ?? ''
    return { s: r.status, d: tipo.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) }
  }
  const form = (o) => { const f = new FormData(); for (const [k, x] of Object.entries(o)) typeof x === 'string' ? f.append(k, x) : f.append(k, new Blob([x]), k); return f }

  ok((await api(null, 'GET', '/locais')).s === 401, 'sem login: 401')
  ok((await api(dir, 'GET', '/locais')).s === 403 && (await api(vis, 'GET', '/locais')).s === 403, 'diretor e visualizador: sem acesso por padrão')
  const LOCAL = { nome: 'Condomínio Teste', endereco: 'Rua Teste, 1', estacao: 'Estacao  teste', distribuidora: 'Cosern', uc: '1.111.222.333-44', vigencias: [{ desde: '2026-01', aliquota_pct: 6, gestao_pct: 3 }] }
  const l = (await api(adm, 'POST', '/locais', LOCAL)).d
  ok(!!l._id && (await api(adm, 'POST', '/locais', LOCAL)).s === 409, 'cria o local; a mesma estação duas vezes não')
  ok((await api(adm, 'POST', '/locais', { ...LOCAL, estacao: 'x', vigencias: [{ desde: '2026-13', aliquota_pct: 6, gestao_pct: 3 }] })).s === 400, 'vigência inválida: recusada')
  const mesUrl = `/locais/${l._id}/mes/2026-12`
  ok((await api(outro, 'GET', mesUrl)).s === 404 && (await api(outro, 'GET', '/locais')).d.itens.length === 0, 'outra empresa não enxerga o local')

  const pdf = await pdfDe(linhasPdf()); const csv = csvDe(LINHAS, [linhaCsv(TARDIA)])
  const previa = await api(adm, 'POST', '/importar', form({ pdf, csv }))
  if (previa.s !== 200) console.log(previa)
  ok(previa.s === 200 && previa.d.estacoes[0].novas === 26 && await ChargeRecarga.countDocuments() === 0, 'prévia mostra 26 novas e não grava nada')
  ok((await api(outro, 'POST', '/importar', form({ pdf, csv, gravar: 'sim' }))).s === 422, 'estação não cadastrada: não grava')
  const grav = await api(adm, 'POST', '/importar', form({ pdf, csv, gravar: 'sim' }))
  ok(grav.d.gravado && await ChargeRecarga.countDocuments() === 26, 'gravou 26')
  const de2 = await api(adm, 'POST', '/importar', form({ pdf, csv, gravar: 'sim' }))
  ok(de2.d.estacoes[0].ja_existentes === 26 && de2.d.estacoes[0].novas === 0 && await ChargeRecarga.countDocuments() === 26, 'importar de novo não duplica')
  const crua = await ChargeRecarga.collection.findOne({})
  ok(crua.contato.startsWith('enc:v1:'), 'telefone cifrado no banco')
  ok((await api(adm, 'POST', '/importar', form({ pdf: Buffer.from('nada'), csv }))).s === 400, 'arquivo que não é PDF: recusado')

  let m = (await api(adm, 'GET', mesUrl)).d
  ok(m.fatura === null && m.calculo.restituicao === null, 'sem conta de luz: sem valor inventado')
  ok(m.so_no_csv.length === 1 && m.pendencias.some((p) => p.codigo === 'SO_NO_CSV'), 'a recarga de 24/12 aparece como pendência')
  ok(m.recargas[0].contato === FONES[LINHAS.at(-1).n] && m.recargas.every((r) => r.fim), 'contato e término na tela')
  ok((await api(adm, 'POST', `${mesUrl}/fechar`, { justificativa: 'teste de fechamento' })).d.codigo === 'FECHAMENTO_BLOQUEADO', 'sem conta de luz não fecha')

  const lida = (await api(adm, 'POST', `/locais/${l._id}/fatura/ler`, form({ fatura: await pdfDe(COSERN()) }))).d
  ok(lida.uc_confere === true && lida.soma_confere && lida.kwh_faturado === 2290, 'lê a conta enviada em PDF')
  ok((await api(adm, 'PUT', `/locais/${l._id}/fatura`, { ...lida, uc: '999999' })).s === 422, 'conta de outra UC: recusada')
  ok((await api(adm, 'PUT', `/locais/${l._id}/fatura`, { ...lida, total: 2000 })).s === 422, 'total que não bate: recusado')
  await api(adm, 'PUT', `/locais/${l._id}/fatura`, { ...lida, referencia: '2026-10' })
  const antiga = (await api(adm, 'GET', mesUrl)).d
  ok(antiga.calculo.restituicao === 283.74 && antiga.pendencias.some((p) => p.codigo === 'CONTA_ANTIGA' && !p.bloqueia), 'só há conta antiga: usa, e avisa')
  await api(adm, 'PUT', `/locais/${l._id}/fatura`, { ...lida, referencia: '2026-11' })
  m = (await api(adm, 'GET', mesUrl)).d
  ok(m.fatura.referencia === '2026-11' && !m.pendencias.some((p) => ['SEM_FATURA', 'CONTA_ANTIGA'].includes(p.codigo)), 'recargas de dezembro com a conta de novembro, a última disponível: pode fechar')
  await api(adm, 'PUT', `/locais/${l._id}/fatura`, lida)
  m = (await api(adm, 'GET', mesUrl)).d
  const c = m.calculo
  ok(c.totais.recargas === 26 && c.totais.kwh === 269.244 && c.totais.bruto === 481.95 && c.totais.taxa === 28.61 && c.totais.gestao === 14.46 && c.totais.repasse === 438.88, 'totais: 26 recargas, 269,244 kWh, R$ 481,95')
  ok(c.restituicao === 283.74 && c.simples === 26.33 && c.resultado === 128.81, 'restituição 283,74 · Simples 26,33 · resultado 128,81')

  // Relatório do cliente: nada de receita.
  const tc = await textoDoPdf((await api(adm, 'GET', `${mesUrl}/previa?tipo=cliente`)).d)
  const ti = await textoDoPdf((await api(adm, 'GET', `${mesUrl}/previa?tipo=interno`)).d)
  ok(tc.includes('283,74') && tc.includes('269,244') && tc.includes(NOMES[2]) && tc.includes('(84) 90000-0001') && tc.includes('PRÉVIA') && tc.includes('01/12/2026 a 22/12/2026'), 'relatório do cliente: recargas, contato, total e restituição')
  ok(!/481,95|438,88|28,61|14,46|26,33|128,81|Simples|Repasse|Taxa|Gestor|Comissão/i.test(tc), 'relatório do cliente não mostra receita, taxas nem resultado')
  ok(['481,95', '28,61', '14,46', '438,88', '26,33', '128,81', '283,74'].every((x) => ti.includes(x)), 'relatório interno: todos os custos')

  ok((await api(adm, 'POST', `${mesUrl}/fechar`, {})).d.codigo === 'JUSTIFICATIVA', 'com avisos em aberto exige justificativa')
  const depois = { hoje: new Date('2027-01-05T12:00:00Z') }
  const dois = await Promise.allSettled([1, 2].map(() => fecharMes(E1, l._id, '2026-12', { justificativa: 'recorte de 01 a 22/12' }, 'adm', depois)))
  ok(dois.filter((d) => d.status === 'fulfilled').length === 1 && await ChargeFechamento.countDocuments() === 1, 'dois cliques em Fechar: um fechamento')
  const f1 = (await ChargeFechamento.findOne().lean())
  ok(f1.registro.recargas.every((r) => r.contato.startsWith('enc:v1:')), 'telefone cifrado também no fechamento')
  const antes = await textoDoPdf((await api(adm, 'GET', `/fechamentos/${f1._id}/pdf?tipo=interno`)).d)
  await api(adm, 'PUT', `/locais/${l._id}`, { ...LOCAL, vigencias: [{ desde: '2026-01', aliquota_pct: 10, gestao_pct: 3 }] })
  ok(antes === await textoDoPdf((await api(adm, 'GET', `/fechamentos/${f1._id}/pdf?tipo=interno`)).d) && antes.includes('128,81'), 'mudar a alíquota não altera o mês fechado')
  ok((await montarMes(E1, l._id, '2026-12', depois)).mudou_depois_de_fechar, 'a tela avisa que os dados mudaram')
  ok((await api(adm, 'POST', `${mesUrl}/fechar`, { justificativa: 'recorte de teste' })).d.codigo === 'MOTIVO', 'fechar de novo exige motivo')
  ok((await api(adm, 'POST', `${mesUrl}/fechar`, { justificativa: 'recorte de teste', motivo: 'alíquota corrigida' })).d.revisao === 2 && await ChargeFechamento.countDocuments() === 2, 'revisão 2 criada; a 1 continua')
  let imutavel = false; try { await ChargeFechamento.updateOne({ _id: f1._id }, { $set: { hash: 'x' } }) } catch { imutavel = true }
  ok(imutavel, 'fechamento não se edita')
  ok((await api(outro, 'GET', `/fechamentos/${f1._id}/pdf`)).s === 404 && (await api(outro, 'PUT', `/fechamentos/${f1._id}/pagamento`, { data: '2026-12-25' })).s === 404, 'outra empresa não abre nem paga o fechamento')
  ok((await api(adm, 'PUT', `/fechamentos/${f1._id}/pagamento`, { data: '2026-12-25', referencia: 'Pix' })).s === 200, 'registra o pagamento')

  // ── Entrada única ──
  {
  secao('entrada única')
  let emLocal
  const mandar = (t, arqs, local = emLocal) => { const f = new FormData(); if (local) f.append('local_id', local); for (const [nome, b] of arqs) f.append('arquivos', new Blob([b]), nome); return api(t, 'POST', '/entrada', f) }
  const LE = { ...LOCAL, nome: 'Entrada', estacao: ESTACAO, uc: '1.111.222.333-44', titular_documento: '11.222.333/0001-81', codigo_cliente: '7001' }
  ok((await api(dir, 'POST', '/entrada', new FormData())).s === 403 && (await api(null, 'POST', '/entrada', new FormData())).s === 401 && (await mandar(adm, [])).s === 400, 'entrada: exige acesso e arquivo')
  const semLocal = await mandar(outro, [['r.pdf', pdf], ['r.csv', csv]])
  ok(semLocal.s === 404 && (await mandar(outro, [['r.pdf', pdf], ['r.csv', csv]], l._id)).s === 404 && await ChargeRecarga.countDocuments() === 26, 'sem condomínio escolhido, ou de outra empresa: nada é gravado')
  const E3 = new mongoose.Types.ObjectId(); const adm3 = tok(await pessoa('novo', 'administrador', E3))
  const le = (await api(adm3, 'POST', '/locais', LE)).d
  emLocal = le._id
  ok(le.titular_documento === '11222333000181' && (await ChargeLocal.collection.findOne({ nome: 'Entrada' })).titular_documento.startsWith('enc:v1:'), 'CNPJ volta legível e fica cifrado no banco')
  ok((await api(adm3, 'PUT', `/locais/${le._id}`, { ...LE, titular_documento: '11.222.333/0001-82' })).d.codigo === 'DOCUMENTO_INVALIDO', 'CNPJ com dígito errado: recusado')
  ok(['529.982.247-25', '12.ABC.345/01DE-35'].every(documentoValido) && [null, '', '111.111.111-11', '529.982.247-26', '123'].every((x) => documentoValido(x) === null), 'CPF e CNPJ alfanumérico conferidos pelos dígitos')
  const mista = (await mandar(adm3, [['conta.pdf', await pdfDe(COSERN())], ['r.csv', csv], ['foto.png', Buffer.from('x')], ['relatório.pdf', pdf]])).d.itens
  const item = (n) => mista.find((i) => i.arquivo === n)
  ok(item('relatório.pdf')?.situacao === 'gravado' && item('relatório.pdf').recargas === 26 && item('conta.pdf').situacao === 'gravado' && item('foto.png').situacao === 'erro', 'reconhece cada arquivo em qualquer ordem; um ruim não impede os outros')
  const me = (await api(adm3, 'GET', `/locais/${le._id}/mes/2026-12`)).d
  ok(me.fatura.automatica && me.calculo.restituicao === 283.74 && me.fechamentos.length === 0, 'mesmo resultado do caminho manual, marcado como automático e sem fechar')
  await fecharMes(E3, le._id, '2026-12', { justificativa: 'recorte de teste' }, 'adm3', depois)
  ok(!/11222333000181|titular/.test(JSON.stringify((await ChargeFechamento.findOne({ empresa_id: E3 }).lean()).registro)), 'CNPJ do titular não vai para o fechamento nem para o relatório')
  ok((await mandar(adm3, [['conta.pdf', await pdfDe(COSERN())], ['r.csv', csv], ['r.pdf', pdf]])).d.itens.every((i) => i.situacao === 'ja_estava'), 'mandar de novo não duplica')
  ok((await mandar(adm3, [['c.pdf', await pdfDe(COSERN(['Multa 11/2026 40,00'], '2.453,30'))]])).d.itens[0].situacao === 'conferir' && (await api(adm3, 'GET', `/locais/${le._id}/mes/2026-12`)).d.fatura.total === 2413.3, 'outra conta no mesmo mês: não troca sozinha')
  ok((await mandar(adm3, [['c.pdf', await pdfDe(COSERN([], '2.500,00'))]])).d.itens[0].situacao === 'conferir', 'soma que não bate: não grava')
  const outras = LINHAS.map((r, i) => (i ? r : { ...r, taxa: r.taxa + 0.03 }))
  ok((await mandar(adm3, [['r.csv', csv], ['r.pdf', await pdfDe(linhasPdf(outras))]])).d.itens[0].situacao === 'conferir', 'recarga já gravada com outro valor: não altera sozinha')
  const REC = { favorecido: 'Condomínio Teste', documento: '11.222.333/0001-81', pix: 'pix@condominio.test', banco: '', agencia: '', conta: '' }
  const comRec = async (recebimento) => (await api(adm3, 'PUT', `/locais/${le._id}`, { ...LE, recebimento })).d
  ok((await comRec(REC)).recebimento.pix === 'pix@condominio.test' && /^enc:v1:/.test((await ChargeLocal.collection.findOne({ nome: 'Entrada' })).recebimento), 'dados de recebimento: legíveis na tela e cifrados no banco')
  ok((await comRec({ ...REC, banco: '001' })).codigo === 'CONTA_INCOMPLETA' && (await comRec({ ...REC, pix: '' })).codigo === 'SEM_DESTINO' && (await comRec({ ...REC, favorecido: '' })).codigo === 'SEM_FAVORECIDO', 'conta incompleta, sem destino ou sem favorecido: recusada')
  ok((await comRec(undefined)).recebimento?.pix === 'pix@condominio.test' && (await comRec({})).recebimento === null, 'pedido sem o campo não apaga; campo vazio limpa')
  await comRec(REC)
  ok(!(await textoDoPdf((await api(adm3, 'GET', `/locais/${le._id}/mes/2026-12/previa?tipo=cliente`)).d)).includes('pix@') && (await api(dir, 'GET', '/locais')).s === 403, 'dados de recebimento fora do relatório e de quem não tem acesso')
  const lEnel = (await api(adm3, 'POST', '/locais', { ...LOCAL, nome: 'Enel', estacao: 'Enel', distribuidora: 'Enel', uc: '11110000' })).d
  const contaEnel = await pdfDe([...ENEL, 'CNPJ: 07.047.251/0001-70 - CGF: 1', 'CPF/CNPJ: 11.222.333/0001-81 INSC EST: ISENTO'])
  ok(lEnel.titular_documento === null && (await mandar(adm3, [['e.pdf', contaEnel]])).d.itens[0].situacao === 'conferir' && (await mandar(adm3, [['e.pdf', contaEnel]], lEnel._id)).d.itens[0].situacao === 'gravado', 'conta de outro condomínio não entra; no certo, entra')
  const alheio = (await mandar(adm3, [['r.pdf', pdf], ['r.csv', csv]], lEnel._id)).d.itens
  ok(alheio.length === 1 && alheio[0].situacao === 'conferir' && !JSON.stringify(alheio).includes('ESTACAO TESTE') && await ChargeRecarga.countDocuments({ local_id: lEnel._id }) === 0, 'recargas de outro condomínio não entram nem aparecem')
  const preenchido = (await api(adm3, 'GET', '/locais')).d.itens.find((x) => x._id === lEnel._id)
  ok(preenchido.titular_documento === '11222333000181' && preenchido.codigo_cliente === '22220000', 'CNPJ e segundo código da conta completam o cadastro')
  await api(adm3, 'PUT', `/locais/${lEnel._id}`, { ...preenchido, titular_documento: '529.982.247-25' }); await mandar(adm3, [['e.pdf', contaEnel]], lEnel._id)
  ok((await api(adm3, 'GET', '/locais')).d.itens.find((x) => x._id === lEnel._id).titular_documento === '52998224725', 'o que a pessoa digitou não é trocado pela conta')
  secao('pasta do condomínio')
  const pastaDe = async (t, id) => (await api(t, 'GET', '/pastas')).d.itens.find((x) => x.local_id === String(id))
  const doLe = await pastaDe(adm3, le._id); const doEnel = await pastaDe(adm3, lEnel._id)
  const caminhos = (x) => x.arquivos.map((a) => a.caminho.join('/'))
  ok(caminhos(doLe).includes('Contas de energia/2026/12-2026.pdf') && caminhos(doLe).some((x) => x === 'Relatórios/2026/12-2026 - revisão 1.pdf'), 'conta e relatório em ano e mês-ano')
  ok(doEnel.arquivos.filter((a) => a.tipo === 'conta').length === 1 && !doEnel.arquivos.some((a) => doLe.arquivos.some((b) => b._id === a._id)), 'cada condomínio só com os próprios arquivos, sem repetir a conta reenviada')
  const doc = (arq, nome, tipo = 'documento', ref = '') => { const f = new FormData(); f.append('tipo', tipo); f.append('referencia', ref); f.append('arquivo', new Blob([arq]), nome); return f }
  const rota = `/locais/${le._id}/documentos`
  const c1 = await api(adm3, 'POST', rota, doc('%PDF-1', 'Contrato: síndico?.pdf')); await api(adm3, 'POST', rota, doc('%PDF-2', 'Contrato: síndico?.pdf'))
  ok(c1.s === 201 && (await pastaDe(adm3, le._id)).arquivos.filter((a) => a.tipo === 'documento').map((a) => a.caminho.at(-1)).sort().join('|') === 'Contrato síndico (2).pdf|Contrato síndico.pdf', 'nome aceito pelo Windows e sem sobrescrever o de mesmo nome')
  ok((await api(adm3, 'POST', rota, doc('%PDF-1', 'outro.pdf'))).d.ja_estava === true, 'mesmo conteúdo não entra duas vezes')
  ok((await api(adm3, 'POST', rota, doc('MZ', 'x.exe'))).s === 400 && (await api(adm3, 'POST', rota, doc('oi', 'x.pdf'))).s === 400 && (await api(adm3, 'POST', rota, doc('%PDF-3', 'c.pdf', 'conta', '2026-13'))).s === 400, 'formato, PDF falso e mês inválido: recusados')
  ok((await api(outro, 'POST', rota, doc('%PDF-9', 'x.pdf'))).s === 404 && (await api(outro, 'GET', `/documentos/${c1.d._id}`)).s === 404 && (await api(outro, 'DELETE', `/documentos/${c1.d._id}`)).s === 404 && (await api(dir, 'GET', '/pastas')).s === 403, 'outra empresa e quem não tem acesso não veem, abrem nem apagam')
  ok(Buffer.from((await api(adm3, 'GET', `/documentos/${c1.d._id}`)).d).toString() === '%PDF-1' && (await api(adm3, 'DELETE', `/documentos/${c1.d._id}`)).s === 200 && (await api(adm3, 'GET', `/documentos/${c1.d._id}`)).s === 404, 'abre e exclui')

  // Recargas do mês cheio, kWh da última conta disponível.
  const E4 = new mongoose.Types.ObjectId(); const adm4 = tok(await pessoa('quatro', 'administrador', E4))
  const lr = (await api(adm4, 'POST', '/locais', { ...LE, nome: 'Leitura' })).d
  await mandar(adm4, [['c.pdf', await pdfDe(COSERN())], ['r.pdf', pdf], ['r.csv', csv]], lr._id)
  const ver = async (x) => (await api(adm4, 'GET', `/locais/${lr._id}/mes/${x}`)).d
  const dezR = await ver('2026-12')
  ok(dezR.recargas.length === 26 && dezR.fatura.referencia === '2026-12', 'conta lida de 05/11 a 08/12: entram as recargas do mês inteiro')
  ok((await ver('2026-11')).fatura.referencia === '2026-12' && (await ver('2026-10')).fatura === null, 'novembro usa a conta 12/2026, que já saiu; outubro não usa conta de dois meses depois')
  await fecharMes(E4, lr._id, '2026-12', { justificativa: 'recorte de teste' }, 'adm4', depois)
  const nova = { ...dezR.fatura, referencia: '2027-01', total: 4580, itens: [{ descricao: 'Consumo', valor: 4580, categoria: 'energia', fora_do_calculo: false }] }
  ok((await api(adm4, 'PUT', `/locais/${lr._id}/fatura`, nova)).s === 200, 'conta de janeiro chega depois do fechamento')
  const depoisDaNova = await ver('2026-12')
  ok(depoisDaNova.fatura.referencia === '2026-12' && !depoisDaNova.mudou_depois_de_fechar && (await ver('2027-01')).fatura.referencia === '2027-01', 'mês fechado não muda de conta; o seguinte já usa a nova')
  ok((await mandar(adm3, [['r.pdf', pdf]])).d.itens[0].texto.includes('CSV') && (await mandar(adm3, [['r.csv', csv]])).d.itens[0].texto.includes('PDF'), 'arquivo sem o par: diz qual falta')

  }

  // ── Vários carregadores ──
  {
  secao('vários carregadores no condomínio')
  const E5 = new mongoose.Types.ObjectId(); const adm5 = tok(await pessoa('cinco', 'administrador', E5))
  const B = 'ESTACAO NOVA - Estação PRIVADA'
  const DOIS = [{ id: '900001', ini: '2026-12-05T10:00', min: 60, n: 0, kwh: 10.33, bruto: 18.49, taxa: 1.10, repasse: 16.84, gestao: 0.55 }, { id: '900002', ini: '2026-12-06T10:00', min: 60, n: 1, kwh: 5.11, bruto: 9.15, taxa: 0.55, repasse: 8.33, gestao: 0.27 }]
  const TB = { kwh: 15.443, bruto: 27.64, taxa: 1.65, repasse: 25.17, gestao: 0.82 }
  const blocoB = linhasPdf(DOIS, TB).slice(4).map((x) => (x === ESTACAO ? B : x))
  const pdf2 = await pdfDe([...linhasPdf(), ...blocoB])
  const linhaB = (r) => linhaCsv(r).replace(ESTACAO, B)
  const csv2 = csvDe(LINHAS, DOIS.map(linhaB))
  const UC5 = { ...LOCAL, nome: 'Dois', estacao: ESTACAO }
  const d5 = (await api(adm5, 'POST', '/locais', UC5)).d
  ok(d5.carregadores.length === 1 && d5.carregadores[0]._id === d5._id && d5.carregadores[0].nome === 'Carregador 1', 'condomínio começa com um carregador')
  const enviar = async (...a) => { const f = new FormData(); f.append('local_id', d5._id); for (const [n, b] of a) f.append('arquivos', new Blob([b]), n); return (await api(adm5, 'POST', '/entrada', f)).d.itens }
  const ver5 = async (x = '2026-12') => (await api(adm5, 'GET', `/locais/${d5._id}/mes/${x}`)).d
  await enviar(['c.pdf', await pdfDe(COSERN())])
  const falta = await enviar(['r.pdf', pdf2], ['r.csv', csv2])
  ok(falta.length === 2 && falta[0].situacao === 'gravado' && falta[1].situacao === 'conferir' && falta[1].texto.includes('ESTACAO NOVA'), 'segunda estação sem cadastro: avisa em vez de ignorar')

  // Como está em produção: cadastro e recargas de antes desta versão.
  await ChargeLocal.collection.updateOne({ nome: 'Dois' }, { $unset: { carregadores: '' } })
  await ChargeRecarga.collection.updateMany({ empresa_id: E5 }, { $unset: { carregador_id: '' } })
  await mongoose.connection.collection('charge_importacoes').updateMany({ empresa_id: E5 }, { $unset: { partes: '' } })
  const velho = await ver5()
  ok(velho.calculo.restituicao === 283.74 && velho.calculo.carregadores.length === 1 && velho.calculo.carregadores[0].recargas === 26, 'cadastro antigo: mesmo valor de antes')
  const editar = async (carregadores) => (await api(adm5, 'PUT', `/locais/${d5._id}`, { ...UC5, estacao: undefined, carregadores }))
  const primeiro = velho.local.carregadores[0]
  const aInstalar = await editar([primeiro, { nome: 'Garagem B', estacao: '' }])
  ok(aInstalar.s === 200 && aInstalar.d.carregadores[1].estacao === '' && (await ver5()).calculo.carregadores.length === 1, 'segundo carregador ainda sem estação: cadastra e não muda o relatório')
  const [c1, c2] = aInstalar.d.carregadores
  ok((await editar([c1, { nome: 'Outro', estacao: ESTACAO }])).s === 400 && (await editar([c1, { ...c2, nome: 'carregador 1' }])).s === 400 && (await editar([])).s === 400 && (await editar([{ ...c1, estacao: '' }])).s === 400 && (await editar([c1, { _id: String(new mongoose.Types.ObjectId()), nome: 'Z', estacao: 'z' }])).s === 400, 'estação ou nome repetido, lista vazia, primeiro sem estação e código estranho: recusados')
  ok((await editar([c1, { ...c2, estacao: B }])).s === 200, 'estação informada depois da instalação')
  ok((await api(adm5, 'POST', '/locais', { ...UC5, nome: 'Vizinho', estacao: B })).s === 409, 'estação do segundo carregador não entra em outro condomínio')
  const viz = (await api(adm5, 'POST', '/locais', { ...UC5, nome: 'Vizinho', estacao: 'Vizinha', uc: '55556666' })).d
  ok((await api(adm5, 'PUT', `/locais/${viz._id}`, { ...UC5, nome: 'Vizinho', uc: '55556666', carregadores: [viz.carregadores[0], { nome: 'x', estacao: '' }] })).s === 200, 'dois condomínios com carregador a instalar ao mesmo tempo')

  const entrou = await enviar(['r.pdf', pdf2], ['r.csv', csv2])
  ok(entrou.length === 2 && entrou[0].situacao === 'ja_estava' && entrou[1].situacao === 'gravado' && entrou[1].carregador === 'Garagem B', 'arquivo do mês: um já estava, o outro entra no carregador certo')
  const d = await ver5(); const [a, b] = d.calculo.carregadores
  ok(d.recargas.length === 28 && d.calculo.totais.kwh === 284.687 && d.calculo.totais.bruto === 509.59 && d.calculo.totais.repasse === 464.05, 'mês soma os dois carregadores pelos totais oficiais')
  ok(a.recargas === 26 && a.kwh === 269.244 && b.recargas === 2 && b.kwh === 15.443 && b.nome === 'Garagem B', 'cada carregador com o seu consumo')
  ok(d.calculo.restituicao === arred(284.687 * 1.053843) && arred(a.restituicao + b.restituicao) === d.calculo.restituicao, 'partes somam exatamente a restituição do mês')
  ok(d.recargas.filter((r) => r.carregador === 'Garagem B').length === 2 && d.recargas.every((r) => r.fim), 'recarga mostra o carregador e o término')
  ok((await editar([c1])).d.codigo === 'CARREGADOR_COM_RECARGAS' && (await editar([{ ...c2, estacao: B }])).d.codigo === 'CARREGADOR_COM_RECARGAS', 'carregador com recarga não some do cadastro, nem o primeiro')
  await editar([{ ...c2, estacao: B }, c1])
  const invertido = (await ver5()).calculo.carregadores
  ok(invertido.find((x) => x.nome === 'Carregador 1').recargas === 26 && invertido.find((x) => x.nome === 'Garagem B').recargas === 2, 'mudar a ordem não troca as recargas de dono')
  await editar([c1, { ...c2, estacao: B }])
  const t2 = (await textoDoPdf((await api(adm5, 'GET', `/locais/${d5._id}/mes/2026-12/previa?tipo=cliente`)).d)).replace(/\s+/g, ' ')
  ok(['Resumo por carregador', 'Garagem B', 'Total: 26 recargas', 'Total: 2 recargas', '269,244', '15,443', '284,687'].every((x) => t2.includes(x)) && !/509,59|464,05|Repasse|Taxa/.test(t2), 'relatório do condomínio separa por carregador, sem receita')
  const i2 = await textoDoPdf((await api(adm5, 'GET', `/locais/${d5._id}/mes/2026-12/previa?tipo=interno`)).d)
  ok(['Por carregador', '27,64', '25,17', '509,59'].every((x) => i2.includes(x)), 'relatório interno: receita e repasse de cada um')
  if (process.env.CHARGE_PDF_DIR) for (const t of ['cliente', 'interno']) writeFileSync(`${process.env.CHARGE_PDF_DIR}/dois-${t}.pdf`, (await api(adm5, 'GET', `/locais/${d5._id}/mes/2026-12/previa?tipo=${t}`)).d)

  // Janeiro: só o primeiro aparece no PDF; o segundo só no CSV.
  const JAN = [{ id: '910001', ini: '2027-01-05T10:00', min: 60, n: 0, kwh: 10, bruto: 18, taxa: 1, repasse: 16.46, gestao: 0.54 }]
  const pdfJan = await pdfDe(linhasPdf(JAN, { kwh: 10, bruto: 18, taxa: 1, repasse: 16.46, gestao: 0.54 }, '01/01/2027', '31/01/2027'))
  const jan = await enviar(['r.pdf', pdfJan], ['r.csv', csvDe(JAN, [linhaB({ ...JAN[0], n: 1, ini: '2027-01-07T10:00' })])])
  const mj = await ver5('2027-01')
  ok(jan.some((x) => x.carregador === 'Garagem B' && x.situacao === 'conferir') && mj.so_no_csv.length === 1 && mj.pendencias.some((p) => p.codigo === 'CARREGADOR_SEM_RECARGA' && p.texto.includes('Garagem B')), 'carregador que sumiu do PDF: avisa e mostra a recarga do CSV')
  await fecharMes(E5, d5._id, '2026-12', { justificativa: 'recorte de teste' }, 'adm5', depois)
  const f5 = await ChargeFechamento.findOne({ empresa_id: E5 }).lean()
  ok(f5.registro.calculo.carregadores.length === 2 && f5.registro.local.carregadores.length === 2, 'fechamento guarda os dois')
  // Tela antiga ainda aberta manda só a estação: não apaga o segundo.
  ok((await api(adm5, 'PUT', `/locais/${d5._id}`, UC5)).d.carregadores.length === 2, 'pedido sem a lista não apaga carregadores')
  }

  // ── Cadastro completo ──
  {
  secao('cadastro completo')
  const E7 = new mongoose.Types.ObjectId(); const adm7 = tok(await pessoa('sete', 'administrador', E7))
  const enelCompleta = ['Companhia Energética do Ceará', 'CEP: 60135-040', 'B1 RESIDENCIAL-CONV. Residencial', 'Residencial TRIFÁSICO 20/10/2026 18/11/2026 29 17/12/2026', 'CREDITOS TESTE LTDA', 'AV TESTE 100', 'BAIRRO CIDADE CE', 'CEP: 61700-000', 'CPF/CNPJ: 11.222.333/0001-81 INSC EST: ISENTO', ...ENEL.slice(2)]
  const lidoE = lerFaturaFechamento(enelCompleta.join('\n'))
  ok(lidoE.titular_nome === 'CREDITOS TESTE LTDA' && lidoE.endereco === 'AV TESTE 100, BAIRRO CIDADE CE, CEP: 61700-000' && lidoE.fornecimento === 'Trifásico' && lidoE.classificacao.startsWith('B1') && lidoE.soma_confere, 'Enel: titular, endereço, classe e ligação')
  const cad = ['CLASSIFICAÇÃO: B3 COMERCIAL TIPO DE FORNECIMENTO: Conv. Monômia - Trifásico', 'NOME DO CLIENTE:', 'CONDOMÍNIO  SETE', 'CNPJ: 11.222.***/****-**', 'ENDEREÇO:', 'RUA TESTE 7', '59000-000 NATAL RN']
  const cosernCompleta = COSERN().flatMap((x) => (x.startsWith('NÚMERO DA UNIDADE') ? [...cad, x] : x.startsWith('Pagamento em atraso') ? ['12/2026 CÓDIGO DÉBITO EM CONTA 7000000001 VENCIMENTO', x] : [x]))
  const lidoC = lerFaturaFechamento(cosernCompleta.join('\n'))
  ok(lidoC.titular_nome === 'CONDOMÍNIO SETE' && lidoC.endereco === 'RUA TESTE 7, 59000-000 NATAL RN' && lidoC.classificacao === 'B3 COMERCIAL' && lidoC.uc[1] === '7000000001' && lidoC.soma_confere, 'Cosern: titular, endereço, classe e conta contrato')
  ok(cos.titular_nome === '' && cos.uc.length === 1, 'conta sem esses dados: nada é inventado')
  // Unidade digitada com o número do cliente, como no cadastro real.
  const l7 = (await api(adm7, 'POST', '/locais', { ...LOCAL, nome: 'Prédio Sete', endereco: '', estacao: 'sete', distribuidora: 'Enel', uc: '22220000' })).d
  const mandar7 = async (id, linhas) => { const f = new FormData(); f.append('local_id', id); f.append('arquivos', new Blob([await pdfDe(linhas)]), 'c.pdf'); return (await api(adm7, 'POST', '/entrada', f)).d.itens[0] }
  const foi = await mandar7(l7._id, enelCompleta)
  const v7 = async (id) => (await api(adm7, 'GET', '/locais')).d.itens.find((x) => x._id === id)
  const a7 = await v7(l7._id)
  ok(foi.situacao === 'gravado' && a7.uc === '11110000' && a7.codigo_cliente === '22220000' && a7.titular_nome === 'CREDITOS TESTE LTDA' && a7.endereco.startsWith('AV TESTE') && a7.titular_documento === '11222333000181', 'conta completa o cadastro e põe cada número no campo certo')
  ok(a7.documento === null, 'conta em nome de outro: o CNPJ dele não vira o do condomínio')
  const salvar7 = (x) => api(adm7, 'PUT', `/locais/${l7._id}`, { ...a7, ...x })
  ok((await salvar7({ documento: '11.222.333/0001-82' })).s === 400 && (await salvar7({ contato: { email: 'x' } })).s === 400, 'CNPJ ou e-mail inválido: recusado')
  await salvar7({ documento: '11.222.333/0001-81', contato: { nome: 'Síndica Teste', telefone: '84900000001', email: 's@x.test' } })
  const cru7 = await ChargeLocal.collection.findOne({ nome: 'Prédio Sete' }); const b7 = await v7(l7._id)
  ok(b7.documento === '11222333000181' && b7.contato.nome === 'Síndica Teste' && cru7.documento.startsWith('enc:v1:') && cru7.contato.startsWith('enc:v1:'), 'CNPJ e contato: legíveis na tela, cifrados no banco')
  await api(adm7, 'PUT', `/locais/${l7._id}`, { ...LOCAL, nome: 'Prédio Sete', estacao: 'sete', distribuidora: 'Enel', uc: '11110000' })
  ok((await v7(l7._id)).contato?.nome === 'Síndica Teste' && (await v7(l7._id)).titular_nome === 'CREDITOS TESTE LTDA', 'pedido sem os campos não apaga')
  const p7 = (await api(adm7, 'POST', '/locais', { ...LOCAL, nome: 'Creditos Teste Ltda', estacao: 'outra7', distribuidora: 'Enel', uc: '33330000', titular_nome: 'CREDITOS TESTE LTDA', titular_documento: '11.222.333/0001-81' })).d
  ok(p7.documento === '11222333000181', 'conta no nome do próprio condomínio: o CNPJ é o mesmo')
  }

  // ── Envio do dia 10 ──
  {
  secao('envio do dia 10')
  const as9 = (dia) => new Date(`${dia}T12:00:00Z`)
  ok(tarefasDoDia(as9('2027-01-10')).mes === '2026-12' && tarefasDoDia(as9('2027-01-10')).enviar && !tarefasDoDia(as9('2027-01-09')).enviar && !tarefasDoDia(as9('2027-01-29')).enviar && tarefasDoDia(as9('2027-01-08')).lembrar, 'dia 10 de janeiro manda dezembro; antes não')
  ok(tarefasDoDia(new Date('2027-01-10T02:00:00Z')).dia === 9, '23h do dia 9 em Fortaleza ainda não é dia 10')
  const E6 = new mongoose.Types.ObjectId(); const adm6 = tok(await pessoa('seis', 'administrador', E6))
  const criar = async (nome, uc) => (await api(adm6, 'POST', '/locais', { ...LOCAL, nome, estacao: nome, uc })).d
  const [lf, la, ld] = [await criar('Fechado', '66660001'), await criar('Aberto', '66660002'), await criar('Desligado', '66660003')]
  const reg = { calculo: { restituicao: 283.74, totais: { kwh: 269.244 } } }
  const fechar6 = (loc, revisao = 1) => ChargeFechamento.create({ empresa_id: E6, local_id: loc._id, mes: '2026-12', revisao, registro: reg, hash: 'x', fechado_em: new Date() })
  await fechar6(lf); await fechar6(ld)
  const acesso6 = (nome, locs, extra = {}) => ChargeAcesso.create({ empresa_id: E6, local_ids: locs.map((x) => x._id), nome, email: `${nome}@envio.test`, senha_hash: 'x', ...extra })
  await acesso6('ana', [lf, la, ld]); await acesso6('semsenha', [lf], { senha_hash: null }); await acesso6('inativo', [lf], { ativo: false }); await acesso6('vizinha', [ld])
  const caixa = []; const enviar = async (m) => { caixa.push(m); return { enviado: true } }
  const rodar = (dia, e = enviar) => rodarEnvios({ hoje: as9(dia), enviar: e })
  await rodar('2027-01-10')
  ok(caixa.length === 0, 'nasce desligado: nada sai')
  ok((await api(dir, 'PUT', `/locais/${lf._id}/envio`, { ativo: true })).s === 403 && (await api(outro, 'PUT', `/locais/${lf._id}/envio`, { ativo: true })).s === 404 && (await api(adm6, 'PUT', `/locais/${lf._id}/envio`, { ativo: 'sim' })).s === 400, 'só o administrador da própria empresa liga')
  for (const x of [lf, la]) await api(adm6, 'PUT', `/locais/${x._id}/envio`, { ativo: true })
  await rodar('2027-01-08')
  ok(caixa.length === 1 && caixa[0].to.includes('seis') && caixa[0].text.includes('Aberto') && !caixa[0].text.includes('Fechado'), 'dia 8: lembrete só do que falta fechar, a quem ligou')
  caixa.length = 0
  const falhou = await rodar('2027-01-10', async () => { throw new Error('429') })
  ok(falhou.enviados === 0 && falhou.falhas === 2, 'e-mail fora do ar: fica como falha')
  const dupla = await Promise.all([rodar('2027-01-11'), rodar('2027-01-11')])
  ok(dupla[0].enviados + dupla[1].enviados === 1 && caixa.length === 1 && caixa[0].to === 'ana@envio.test', 'no dia seguinte tenta de novo; duas execuções juntas mandam uma vez; sem senha, desativado e condomínio desligado não recebem')
  ok(caixa[0].text.includes('283,74') && caixa[0].text.includes('269,244') && caixa[0].text.includes('/condominio') && !/repasse|taxa|telefone/i.test(caixa[0].text), 'e-mail com kWh, valor e endereço; sem receita nem motorista')
  await rodar('2027-01-12'); ok(caixa.length === 1, 'não repete')
  await fechar6(lf, 2); await fechar6(la); await rodar('2027-01-13')
  ok(caixa.length === 3 && caixa.some((m) => m.subject.startsWith('Relatório corrigido')) && caixa.some((m) => m.subject.includes('Aberto')), 'revisão nova e mês fechado com atraso saem na manhã seguinte')
  await ChargeEnvio.updateMany({ empresa_id: E6 }, { $set: { situacao: 'falhou', tentativas: 5 } }); await rodar('2027-01-14')
  ok(caixa.length === 3, 'para depois de 5 tentativas')
  const le6 = (await api(adm6, 'GET', '/envios')).d.itens
  ok(le6.find((x) => x.nome === 'Fechado').recebem.join() === 'ana' && le6.find((x) => x.nome === 'Desligado').ativo === false && (await api(outro, 'GET', '/envios')).d.itens.every((x) => x.nome !== 'Fechado'), 'tela mostra quem recebe, só da própria empresa')
  await api(adm6, 'PUT', `/locais/${lf._id}`, { ...LOCAL, nome: 'Fechado', estacao: 'Fechado', uc: '66660001' })
  ok((await ChargeLocal.findById(lf._id).lean()).envio.ativo === true, 'editar o cadastro não desliga o envio')
  ok(!emailDoSindico({ nome: '<b>x</b>', condominio: 'A\nB', mes: '2026-12', revisao: 1, kwh: 1, restituicao: 1, link: 'https://x' }).html.includes('<b>') && !emailDoSindico({ nome: 'x', condominio: 'A\nB', mes: '2026-12', revisao: 1, kwh: 1, restituicao: 1, link: 'https://x' }).subject.includes('\n'), 'nomes não viram código no e-mail')
  }

  // ── Acesso do síndico ──
  secao('acesso do síndico')
  const portalUrl = url.replace(/charge$/, 'charge-portal')
  const portal = async (rota, { t, corpo } = {}) => {
    const r = await fetch(portalUrl + rota, { method: corpo ? 'POST' : 'GET', headers: { ...(t ? { Authorization: `Bearer ${t}` } : {}), ...(corpo ? { 'Content-Type': 'application/json' } : {}) }, body: corpo && JSON.stringify(corpo) })
    return { s: r.status, d: (r.headers.get('content-type') ?? '').includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) }
  }
  const SENHA = 'Sindico-Teste-1'; const zerar = () => { for (const x of ['a@sindico.test', 'b@sindico.test', '']) freios.falhasPorConta.limpar(x) }
  const lB = (await api(adm, 'POST', '/locais', { ...LOCAL, nome: 'Outro Condomínio', estacao: 'Outra estação' })).d
  const lE2 = (await api(outro, 'POST', '/locais', { ...LOCAL, nome: 'Outra empresa', estacao: 'Terceira' })).d
  const sind = { nome: 'Síndico A', email: 'A@sindico.test', local_ids: [l._id] }
  for (const [t, quem] of [[null, 'sem login'], [dir, 'diretor'], [vis, 'visualizador']]) ok([401, 403].includes((await api(t, 'POST', '/acessos', sind)).s), `${quem}: não cria acesso`)
  const editor = tok(await User.create({ nome: 'ed', email: 'ed@check.test', perfil: 'visualizador', empresa_id: E1, ativo: true, senha_hash: 'x'.repeat(60), permissoes_blocos: { charge: 'editar' } }))
  ok((await api(editor, 'GET', '/locais')).s === 200 && (await api(editor, 'GET', '/acessos')).s === 403 && (await api(editor, 'POST', '/acessos', sind)).s === 403, 'quem só edita o Forte Charge não gerencia acessos')
  ok((await api(adm, 'POST', '/acessos', { ...sind, local_ids: [lE2._id] })).s === 400 && (await api(adm, 'POST', '/acessos', { ...sind, local_ids: [] })).s === 400, 'local de outra empresa ou nenhum: recusado')
  const novo = (await api(adm, 'POST', '/acessos', sind)).d
  const conv = novo.link.split('#')[1]
  const cru = await ChargeAcesso.findById(novo.acesso._id).lean()
  ok(/\/condominio\/senha#[0-9a-f]{64}$/.test(novo.link) && !JSON.stringify(cru).includes(conv) && !JSON.stringify((await api(adm, 'GET', '/acessos')).d).includes('hash'), 'banco guarda só o resumo do link; a lista não o mostra')
  ok((await api(adm, 'POST', '/acessos', sind)).s === 409, 'e-mail repetido: recusado')
  ok((await portal('/entrar', { corpo: { email: 'a@sindico.test', senha: '' } })).s === 401, 'sem senha criada não entra')
  ok((await portal('/senha', { corpo: { token: conv, senha: 'fraca' } })).s === 400, 'senha fraca: recusada')
  const duas = await Promise.all([1, 2].map(() => portal('/senha', { corpo: { token: conv, senha: SENHA } })))
  ok(duas.map((x) => x.s).sort().join() === '200,400', 'o link serve uma única vez, mesmo em pedidos simultâneos')
  const entra = async (email = 'a@sindico.test', senha = SENHA) => portal('/entrar', { corpo: { email, senha } })
  const tA = (await entra()).d.token
  const lista = (await portal('/relatorios', { t: tA })).d
  const ultima = (await ChargeFechamento.find({ local_id: l._id, mes: '2026-12' }).sort({ revisao: -1 }).lean())
  ok(lista.itens.length === 1 && lista.itens[0].revisao === ultima[0].revisao && lista.locais.length === 1, 'vê só o próprio condomínio e só a revisão que vale')
  ok(!/simples|resultado|repasse|bruto|taxa|gestao|motivo|cliente|contato/i.test(JSON.stringify(lista)), 'a lista não traz receita, taxas, resultado nem motoristas')
  const pdfS = await portal(`/relatorios/${ultima[0]._id}/pdf?tipo=interno`, { t: tA })
  const txtS = await textoDoPdf(pdfS.d)
  ok(pdfS.s === 200 && txtS.includes('Valor a restituir ao condomínio') && !/Simples|Repasse|Resultado|Comissão/.test(txtS), 'pedir o relatório interno devolve o do condomínio')
  ok(ultima.length > 1 && (await portal(`/relatorios/${ultima.at(-1)._id}/pdf`, { t: tA })).s === 404, 'revisão antiga não é entregue')
  const criarB = (await api(adm, 'POST', '/acessos', { nome: 'B', email: 'b@sindico.test', local_ids: [lB._id] })).d
  await portal('/senha', { corpo: { token: criarB.link.split('#')[1], senha: SENHA } })
  const tB = (await entra('b@sindico.test')).d.token
  ok((await portal(`/relatorios/${ultima[0]._id}/pdf`, { t: tB })).s === 404 && (await portal('/relatorios', { t: tB })).d.itens.length === 0, 'síndico de outro condomínio não vê nem baixa')
  ok((await portal('/relatorios/abc/pdf', { t: tA })).s === 404 && (await portal('/relatorios')).s === 401, 'id inválido 404; sem sessão 401')
  ok((await portal('/relatorios', { t: adm })).s === 401 && (await api(tA, 'GET', '/locais')).s === 401 && (await api(tA, 'GET', `/fechamentos/${ultima[0]._id}/pdf?tipo=interno`)).s === 401, 'token da equipe não vale no portal, nem o do síndico na equipe')
  ok((await portal('/entrar', { corpo: { email: { $ne: null }, senha: { $ne: null } } })).s === 401, 'consulta disfarçada no login: recusada')
  ok((await api(outro, 'PUT', `/acessos/${novo.acesso._id}`, { ...sind, local_ids: [lE2._id] })).s === 404 && (await api(outro, 'POST', `/acessos/${novo.acesso._id}/link`)).s === 404 && (await api(outro, 'GET', '/acessos')).d.itens.length === 0, 'outra empresa não vê nem muda o acesso')
  await api(adm, 'PUT', `/acessos/${novo.acesso._id}`, { ...sind, local_ids: [lB._id] })
  ok((await portal(`/relatorios/${ultima[0]._id}/pdf`, { t: tA })).s === 404, 'trocar o condomínio vale na sessão já aberta')
  const link2 = (await api(adm, 'POST', `/acessos/${novo.acesso._id}/link`)).d.link.split('#')[1]
  ok((await portal('/relatorios', { t: tA })).s === 200, 'gerar link não derruba quem está usando')
  await portal('/senha', { corpo: { token: link2, senha: `${SENHA}x` } })
  ok((await portal('/relatorios', { t: tA })).s === 401 && (await entra()).s === 401, 'senha nova derruba a sessão e a senha antigas')
  const tA2 = (await entra('a@sindico.test', `${SENHA}x`)).d.token
  const link3 = (await api(adm, 'POST', `/acessos/${novo.acesso._id}/link`)).d.link.split('#')[1]
  await api(adm, 'PUT', `/acessos/${novo.acesso._id}`, { ...sind, ativo: false })
  ok((await portal('/relatorios', { t: tA2 })).s === 401 && (await entra('a@sindico.test', `${SENHA}x`)).s === 401 && (await portal('/senha', { corpo: { token: link3, senha: SENHA } })).s === 400, 'desativado: sessão, senha e link param de valer')
  await ChargeAcesso.updateOne({ _id: criarB.acesso._id }, { $set: { convite_expira: new Date(Date.now() - 1000), convite_hash: cru.convite_hash } })
  ok((await portal('/senha', { corpo: { token: conv, senha: SENHA } })).s === 400, 'link vencido: recusado')
  zerar(); for (let i = 0; i < 5; i++) await entra('b@sindico.test', 'errada')
  ok((await entra('b@sindico.test')).s === 429, 'cinco senhas erradas travam a conta por alguns minutos')
  secao('mês, continuação')

  // Conta com encargo e crédito solar: cada parcela aparece com o próprio nome.
  const mista = { ...lida, total: 1953.3, itens: [...lida.itens, { descricao: 'Multa', valor: 40, categoria: 'multa', fora_do_calculo: true }, { descricao: 'Crédito', valor: -500, categoria: 'injetada', fora_do_calculo: true }] }
  await api(adm, 'PUT', `/locais/${l._id}/fatura`, mista)
  const tm = (await textoDoPdf((await api(adm, 'GET', `${mesUrl}/previa?tipo=cliente`)).d)).replace(/\s+/g, ' ')
  ok(tm.includes('- multas, juros e parcelamentos R$ 40,00 = R$ 1.913,30'), 'relatório: valor pago sem a multa')

  const semValor = (await api(adm, 'GET', mesUrl)).d
  ok(semValor.pendencias.some((p) => p.codigo === 'CREDITO_SOLAR' && !p.bloqueia && p.texto.includes('500,00')), 'crédito solar sem dizer se é pago à parte: avisa')
  ok((await api(adm, 'PUT', `/locais/${l._id}/fatura`, { ...mista, creditos_pagos: -1 })).s === 400, 'valor negativo: recusado')
  await api(adm, 'PUT', `/locais/${l._id}/fatura`, { ...mista, creditos_pagos: 400 })
  const comValor = (await api(adm, 'GET', mesUrl)).d
  ok(!comValor.pendencias.some((p) => p.codigo === 'CREDITO_SOLAR') && comValor.calculo.tarifa.base === 2313.3, 'com R$ 400 pagos à parte: entram na conta')
  const td = (await textoDoPdf((await api(adm, 'GET', `${mesUrl}/previa?tipo=cliente`)).d)).replace(/\s+/g, ' ')
  ok(td.includes('+ pago à parte pelos créditos de energia solar R$ 400,00 = R$ 2.313,30'), 'relatório do condomínio mostra o que foi pago')

  // Término que chega depois, no CSV seguinte, e complemento à mão.
  await ChargeRecarga.updateOne({ sessao_id: String(LINHAS[0].id) }, { $set: { fim: null, contato: null } })
  const alvo = await ChargeRecarga.findOne({ sessao_id: String(LINHAS[0].id) }).lean()
  ok((await api(adm, 'PUT', `/recargas/${alvo._id}`, { fim: '2026-12-01T10:00' })).s === 400, 'término antes do início: recusado')
  ok((await api(outro, 'PUT', `/recargas/${alvo._id}`, { contato: 'x' })).s === 404, 'outra empresa não altera a recarga')
  const resto = LINHAS.slice(1); const totalResto = { kwh: soma(resto, 'kwh'), bruto: soma(resto, 'bruto'), taxa: soma(resto, 'taxa'), repasse: soma(resto, 'repasse'), gestao: soma(resto, 'gestao') }
  await api(adm, 'POST', '/importar', form({ pdf: await pdfDe(linhasPdf(resto, totalResto)), csv: csvDe(LINHAS), gravar: 'sim' }))
  const completa = await ChargeRecarga.findOne({ sessao_id: String(LINHAS[0].id) }).lean()
  ok(completa.fim && completa.contato.startsWith('enc:v1:'), 'término que chega em outro CSV completa a recarga já gravada')
} finally {
  if (servidor) await new Promise((r) => servidor.close(r))
  await mongoose.disconnect(); await mongo.stop()
}
console.log(falhas === 0 ? '\nOK — Forte Charge.' : `\n${falhas} falha(s).`)
process.exit(falhas === 0 ? 0 : 1)
