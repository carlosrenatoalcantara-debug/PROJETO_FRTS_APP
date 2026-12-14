// Safira: comparação com módulos de mesma potência (pares), 2026-12-14.
import { compararComPares, foraDosPares, duvidasDosPares, pendenciasDoCadastro } from '../safira/safira.js'
let falhas = 0
const ok = (c, m) => { if (c) console.log('  ok', m); else { falhas++; console.log('  FALHOU', m) } }
const mod = (id, wp, esp, extra = {}) => ({ _id: id, tipo: 'modulo', especificacoes: { potencia_wp: wp, ...esp }, ...extra })
const cat = [
  mod('a', 600, { voc: 49.5, isc: 15.3 }),
  mod('b', 600, { voc: 49.9, isc: 15.4 }),
  mod('c', 600, { voc: 41.0, isc: 15.35 }),     // Voc 17 % abaixo
  mod('d', 550, { voc: 30 }),                   // outra potência: não é par
]
const r = compararComPares('voc', 41, cat.slice(0, 2))
ok(r?.fora && r.n === 2, `41 V vs 49,5/49,9 fora: ${JSON.stringify(r)}`)
ok(!compararComPares('voc', 49.7, cat.slice(0, 2))?.fora, 'dentro de 10 %: ok')
ok(compararComPares('voc', 41, cat.slice(0, 1)) === null, '1 par só: sem régua')
ok(compararComPares('voc', 41, [cat[0], mod('x', 600, { voc: 30 })]) === null, 'pares que discordam entre si: sem régua')
ok(compararComPares('voc', 41, cat.slice(0, 3))?.fora, '2 de 3 concordam: régua = maioria')
ok(compararComPares('voc', null, cat) === null, 'sem valor: nada')
const f = foraDosPares(cat[2], cat)
ok(f.length === 1 && f[0].campo === 'voc', `cadastro c: Voc em dúvida (${f[0]?.motivo})`)
ok(foraDosPares(cat[0], cat).length === 0, 'a: com o próprio c (discordante) os pares b/c não formam régua → nada')
ok(foraDosPares({ ...cat[2], fonte_dados: { voc: { fonte: 'safira' } } }, cat).length === 0, 'confirmado pela ficha: não insiste')
ok(foraDosPares({ ...cat[2], ficha_fabricante: { especificacoes: { voc: 41 } } }, cat).length === 0, 'ficha guardada com o mesmo valor: não insiste')
ok(foraDosPares({ _id: 'i', tipo: 'inversor', especificacoes: {} }, cat).length === 0, 'inversor: fora')
ok(pendenciasDoCadastro(cat[2], { catalogo: cat }).lacunas.suspeitos.some((s) => s.campo === 'voc'), 'vira pendência com catálogo')
ok(!pendenciasDoCadastro(cat[2]).lacunas.suspeitos.some((s) => s.campo === 'voc'), 'sem catálogo: comportamento antigo')
const campos = duvidasDosPares({ tipo: 'modulo', equipamento_id: 'novo', campos: [{ key: 'potencia_wp', proposto: 600 }, { key: 'voc', proposto: 41 }, { key: 'isc', proposto: 15.3 }] }, cat)
ok(campos.find((c) => c.key === 'voc').duvida && !campos.find((c) => c.key === 'isc').duvida, 'proposta: Voc com dúvida, Isc não')
const c2 = duvidasDosPares({ tipo: 'modulo', equipamento_id: 'c', campos: [{ key: 'voc', proposto: 41 }] }, cat)
ok(c2[0].duvida, 'potência vem do cadastro e exclui o próprio')
// Outro formato de célula: todos os campos fora juntos → não é dúvida
const fmt = [mod('p', 545, { voc: 49.5, isc: 13.9 }), mod('q', 545, { voc: 49.6, isc: 13.95 }), mod('r', 545, { voc: 38.1, isc: 18.18 })]
ok(foraDosPares(fmt[2], fmt).length === 0, 'Risen 210 mm (Voc e Isc fora juntos): sem dúvida')
ok(duvidasDosPares({ tipo: 'modulo', equipamento_id: 'r', campos: [{ key: 'voc', proposto: 38.1 }, { key: 'isc', proposto: 18.18 }] }, fmt).every((c) => !c.duvida), 'proposta 210 mm: sem dúvida')
if (falhas) { console.log(`FALHAS: ${falhas}`); process.exit(1) } else console.log('safiraPares: tudo ok')
