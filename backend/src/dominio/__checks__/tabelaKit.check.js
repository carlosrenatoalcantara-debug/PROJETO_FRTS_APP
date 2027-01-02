/**
 * Proposta real de distribuidor: tabela com descrição em várias linhas e a
 * quantidade numa coluna própria. Dados FICTÍCIOS no formato dos arquivos reais.
 * Rodar: node src/dominio/__checks__/tabelaKit.check.js
 */
import { montarLinhas } from '../cotacao/tabelaKit.js'
import { lerKit } from '../cotacao/leitorKit.js'
import { limparGrade } from '../arquivos/limparGrade.js'

let falhas = 0
const ok = (c, nome, extra) => { if (c) console.log(`  ✓ ${nome}`); else { falhas++; console.error(`  ✗ ${nome}`, extra !== undefined ? JSON.stringify(extra) : '') } }
/** [x, y, texto, largura?] → peça de 9 pt. */
const P = (...l) => l.map(([x, y, texto, w]) => ({ x, y, w: w ?? texto.length * 5, h: 9, texto }))
const ler = (...folhas) => lerKit(montarLinhas(folhas))
const tab = (folhas) => montarLinhas(folhas).filter((l) => l.tabela)

console.log('Quantidade no meio de uma célula de 3 linhas')
const A = P([55, 30, 'Orçamento Nº 900001 - 09/12/2026'], [55, 40, 'Validade da Proposta: 10/12/2026'], [55, 50, 'Tipo do frete: FOB'], [200, 60, 'Gerador Fotovoltaico de 11,25 kWp'],
  [75, 80, 'Código', 36], [275, 80, 'Descrição', 51], [494, 80, 'Qtd.', 21],
  [154, 93, 'MODULO BIFACIAL MONO TOPCON ABC66D45-625/LB N-TYPE JA'], [57, 98, 'ABC66D45-625/LB', 73], [500, 98, '18', 9], [154, 103, 'SOLAR'],
  [154, 113, 'INVERSOR MONOFÁSICO 220V XG 7.5RS-L2 AFCI C/ WI-FI 3 MPPT 3'], [69, 118, 'XG7.5RS-L2', 49], [502, 118, '1', 4], [154, 123, 'ENT CC DPS DC/CA SUNGROW'],
  [72, 134, '200000651', 43], [154, 134, 'PERFIL TRILHO 2,40M'], [500, 134, '12', 9],
  [72, 145, '14905', 24], [154, 145, 'ROLO DE CABO C/ 50M PRETO 6,0MM² 1,8KVCC'], [502, 145, '1', 4],
  [300, 170, 'R$ 17.759,48'], [55, 190, 'O cancelamento poderá ocorrer no prazo de até 07'], [55, 200, '(sete) dias corridos contados da entrega do Produto, prazo de 90 dias para reclamação'])
const a = ler(A)
ok(a.dados.modulos.length === 1 && a.dados.modulos[0].quantidade === 18 && a.dados.modulos[0].marca === 'JA Solar' && a.dados.modulos[0].modelo === 'ABC66D45-625/LB', 'módulo: quantidade, marca quebrada em duas linhas e modelo', a.dados.modulos)
ok(a.dados.inversores.length === 1 && a.dados.inversores[0].quantidade === 1 && a.dados.inversores[0].modelo === 'XG7.5RS-L2', 'inversor: 1, e não os "3 MPPT"', a.dados.inversores)
ok(a.dados.modulos[0].potencia_wp === 625 && ler(A.filter((p) => !/kWp/.test(p.texto))).dados.modulos[0].potencia_wp === null, 'potência tirada do modelo só quando fecha com o kWp do papel')
ok(a.dados.total === 17759.48 && a.avisos.some((x) => /sem rótulo/.test(x)), 'preço sem rótulo: usado e avisado')
ok(a.dados.frete === null && a.avisos.some((x) => /FOB/.test(x)) && a.dados.prazo_dias === null, 'FOB avisado; prazo de devolução não é prazo de entrega', a.dados.prazo_dias)
ok(a.dados.topologia === 'string' && a.dados.protecoes === null && a.dados.emitido_em === '2026-12-09' && a.dados.validade_em === '2026-12-10', 'string pelas 18 placas; DPS de dentro do inversor não é proteção do kit')

console.log('Quantidade antes da descrição, alinhada no topo')
const B = ler(P([40, 10, 'Tipo de Entrega:', 60], [110, 10, 'CIF', 15], [47, 30, 'QTD', 15], [271, 30, 'Produtos', 32], [508, 30, 'Disponibilidade', 55],
  [40, 44, '60', 9], [87, 44, 'EXA-RC-66HD CF-620W-0.3M - MÓDULO FOTOVOLTAICO DE 620W BIFACIAL - FRAME -', 377], [505, 44, 'Previsão:', 35], [87, 53, 'CABOS DE 300mm - CONECTORES PV-JM608- ERA SOLAR', 212], [505, 53, '22/12/2026', 42],
  [40, 68, '1', 4], [87, 68, 'SUN2000-40KTL-M3 - INVERSOR TRIFÁSICO DE 40kW 380V - HUAWEI', 293], [505, 68, 'Disponível', 37],
  [40, 82, '60', 9], [87, 82, 'PRO-T2.4-H - TRILHO TIPO "C"', 171], [505, 82, 'Disponível', 37],
  [40, 110, 'Valor Total:', 50], [110, 110, 'R$ 52.900,00', 60], [40, 130, 'Em caso de Entrega frete (CIF) por conta da loja a descarga não está inclusa no valor do frete e fica com o integrador.']))
ok(B.dados.modulos[0]?.modelo === 'EXA-RC-66HD CF-620W-0.3M' && B.dados.modulos[0].quantidade === 60 && B.dados.modulos[0].marca === 'Era Solar', 'o que vem antes de "- MÓDULO" é o modelo inteiro', B.dados.modulos)
ok(B.dados.inversores[0]?.potencia_kw === 40 && B.dados.inversores[0].quantidade === 1 && B.dados.topologia === 'string', 'inversor trifásico', B.dados.inversores)
ok(B.dados.frete === 0 && B.dados.total === 52900 && B.avisos.some((x) => /previsão 22\/12\/2026/.test(x)), 'CIF é frete incluído; falta de estoque avisada', B.avisos)

console.log('Micro, peso do frete e parcelamento')
const C = ler(P([40, 10, 'Frete - Peso', 60], [453, 10, '0,00 - 283,92 Kg', 80], [218, 30, 'PRODUTOS', 50], [495, 30, 'QTD', 19],
  [57, 54, 'Módulo Fotovoltaico OSDA 620W BIFACIAL - ( 12 VEZES ) - ODX620-33V', 371], [502, 54, '8', 5],
  [77, 78, 'Micro Inversor NEP 2.25K ( 4 MODULO POR MICRO ATÉ 750W) - BDX-2250 - ( 12 VEZES )', 331], [502, 78, '2', 5],
  [77, 102, 'KIT ESTRUTURA FIBROCIMENTO P/ 4 MODULOS 2,40MT - (12 VEZES)', 331], [502, 102, '2', 5], [285, 130, 'VALOR TOTAL DA PROPOSTA (R$)', 162], [513, 130, '9.053,20', 40]))
ok(C.dados.frete === null && C.avisos.some((x) => /frete está 0,00/.test(x)), 'peso em kg não vira frete; 0,00 é perguntado', C.dados.frete)
ok(C.dados.modulos[0]?.quantidade === 8 && C.dados.inversores[0]?.quantidade === 2 && C.dados.inversores[0].potencia_kw === 2.25, '8 placas e 2 micros de 2,25 kW (não 750 W, não "12")', [C.dados.modulos, C.dados.inversores])
ok(C.dados.topologia === 'micro' && C.dados.estrutura === true && C.avisos.some((x) => /12 vezes/.test(x)), 'micro, estrutura e aviso do parcelado')
ok(lerKit([{ texto: 'Inversor AUXSOLAR 7,3K - ASX-7,3SL-G2 C/AFCI', tabela: true, qtd: 1 }]).dados.inversores[0].modelo === 'ASX-7,3SL-G2', 'vírgula dentro do modelo não corta')
ok(lerKit([{ texto: 'Inversor ASX-7,3SL-G2', tabela: true, qtd: 1 }], { inversores: [{ _id: 'a'.repeat(24), fabricante: 'Auxsol', modelo: 'ASX-7.3SL-G2', potencia: 7.3, tipo: 'string' }] }).dados.inversores[0].equipamento_id === 'a'.repeat(24), '"7,3" casa com "7.3" do catálogo')

console.log('Código da loja, continuação na outra folha e total embaixo do rótulo')
const D1 = P([40, 10, 'Emissão em 16/12/2026, válido por 3 dias'], [40, 20, 'Cotação WEB-009900111'], [40, 25, 'As estruturas deste orçamento não foram recomendadas pela loja'], [200, 40, 'Produto', 40], [480, 40, 'Quantidade', 50],
  [100, 60, 'MODULO BIFACIAL 620W CABO 0.3M RONMA SOLAR', 250], [100, 72, 'Cód: MFXX-BF-132-620W', 120], [100, 84, 'Fabricante: RONMA', 100], [490, 84, '8 PC', 20],
  [100, 110, 'MICROINVERSOR 4MPPT 220V 2.5KW GROWATT', 250], [100, 122, 'Cód: MINXX-2.5KW', 120], [490, 122, '2 PC', 20], [100, 134, 'Fabricante: GROWATT', 100])
const D2 = P([100, 20, 'SUPORTE PARA FIXACAO DE MICROINVERSOR', 250], [100, 32, 'Cód: SUPXX', 80], [490, 32, '2 PC', 20], [100, 60, 'CABO SOLAR 4MM PRETO', 200], [100, 72, 'Cód: CBXX-4MM', 90], [490, 72, '16 M', 20], [100, 90, 'PERFIL FIXACAO MODULO', 200], [490, 90, '8 PC', 20],
  [40, 120, 'Total de Produtos:', 90], [150, 120, 'R$ 7.509,66', 60], [40, 132, 'Valor do Frete:', 90], [150, 132, 'R$ 436,85', 60], [400, 132, 'Valor total:', 60], [40, 144, 'Total de ICMS:', 90], [150, 144, 'R$ 0,00', 60], [400, 152, 'R$ 7.946,51', 70])
const d = ler(D1, D2)
ok(d.dados.modulos[0]?.quantidade === 8 && d.dados.modulos[0].modelo === null && d.avisos.some((x) => /código da loja, MFXX-BF-132-620W/.test(x)), 'código da loja não vira modelo', d.dados.modulos)
ok(d.dados.inversores.length === 1 && d.dados.inversores[0].quantidade === 2, 'suporte para microinversor não é inversor', d.dados.inversores)
ok(d.dados.total === 7946.51 && d.dados.valor_kit === 7509.66 && d.dados.frete === 436.85, 'total embaixo do rótulo; imposto 0,00 não atrapalha', [d.dados.total, d.avisos])
ok(d.dados.estrutura === true && d.dados.cabos === true && d.dados.validade_em === '2026-12-19' && d.dados.numero === 'WEB-009900111', 'estrutura vem da tabela, não da ressalva', d.dados)

console.log('O que não deu para ler fica vazio, nunca com o número do vizinho')
const E = (q2, conf) => { const l = P([200, 10, 'Produto', 40], [480, 10, 'Quantidade', 50], [50, 30, 'MODULO 620W RONMA', 200], [490, 30, '16', 10], [50, 54, 'MICROINVERSOR DEYE 2.25KW', 200], [490, 54, q2, 10], [50, 78, 'CABO SOLAR', 100], [490, 78, '2', 5]); l.forEach((p) => { p.conf = 95 }); l.find((p) => p.texto === q2).conf = conf; return tab([l]).map((x) => x.qtd) }
ok(JSON.stringify(E('5', 95)) === '[16,5,2]', 'com boa leitura', E('5', 95))
ok(JSON.stringify(E('5', 0)) === '[16,null,2]', 'leituras que discordaram: vazio', E('5', 0))
ok(JSON.stringify(E('~', 20)) === '[16,null,2]', 'quantidade ilegível: a linha fica sem, as outras não mudam', E('~', 20))
ok(lerKit([{ texto: 'RONMA 620W BIFACIAL CABO S0O0MM', tabela: true, qtd: 16 }]).dados.modulos[0].modelo === null, 'medida lida torta pelo OCR não vira modelo')
const juntas = P([40, 10, 'QTD', 15], [200, 10, 'Produtos', 40], [40, 30, '16', 9], [87, 30, 'MODULO 620W RONMA', 200], [87, 40, 'INVERSOR DEYE 8KW', 200], [40, 50, '2', 5], [87, 50, 'CABO SOLAR', 100])
ok(JSON.stringify(tab([juntas]).map((x) => x.qtd)) === '[16,null,2]', 'inversor sem quantidade logo abaixo do módulo não herda nem some', tab([juntas]))
const semTitulo = montarLinhas([P([50, 30, 'MODULO 620W RONMA', 200], [490, 30, '16', 10])])
ok(semTitulo.length === 1 && !semTitulo[0].tabela && semTitulo[0].texto === 'MODULO 620W RONMA\t16', 'sem coluna de quantidade: linhas como antes')
ok(montarLinhas(null).length === 0 && montarLinhas([[]]).length === 0 && montarLinhas([[{ texto: null }]]).length === 0, 'entrada vazia ou quebrada não derruba')
const t0 = Date.now(); montarLinhas([P([200, 1, 'Produto', 40], [480, 1, 'Quantidade', 50], ...Array.from({ length: 3000 }, (_, i) => [50, 12 + i * 12, 'X'.repeat(30), 200]), ...Array.from({ length: 3000 }, (_, i) => [490, 12 + i * 12, '1', 5]))])
ok(Date.now() - t0 < 3000, 'arquivo enorme não trava', Date.now() - t0)

console.log('Limpeza da foto')
const L = 400; const H = 120; const px = new Uint8ClampedArray(L * H).fill(235)
for (let x = 0; x < L; x++) for (const y of [20, 21, 90, 91]) px[y * L + x] = 60
for (let y = 0; y < H; y++) for (const x of [300, 301]) px[y * L + x] = 60
for (let y = 45; y < 65; y++) for (let x = 340; x < 344; x++) px[y * L + x] = 20
limparGrade(px, L, H)
ok(px[20 * L + 50] === 255 && px[60 * L + 300] === 255 && px[20 * L + 300] === 255, 'riscos da grade e cruzamentos apagados')
ok(px[50 * L + 341] === 20 && px[5 * L + 5] === 255, 'número preservado; marca d\'água clareada')

console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo')
process.exit(falhas ? 1 : 0)
