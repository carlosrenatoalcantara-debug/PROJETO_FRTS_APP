/**
 * irradianciaInpe.check.js — Atlas INPE/LABREN: leitura, ponto mais próximo e
 * importação sob demanda (uma vez por estado), sem rede e sem banco.
 *
 *   node backend/src/dominio/__checks__/irradianciaInpe.check.js
 */
import { readFileSync } from 'node:fs'
import { siglaUF, lerCsvAtlas, montarPontos, pontoMaisProximo, respostaDoPonto } from '../irradiancia/atlasInpe.js'
import { obterIrradianciaInpe } from '../../services/irradianciaInpe.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

// Valores sintéticos no formato do Atlas (Wh/m²·dia).
const CAB = 'ID;UF;LON;LAT;ANNUAL;JAN;FEB;MAR;APR;MAY;JUN;JUL;AUG;SEP;OCT;NOV;DEC'
const H = [CAB,
  '1;Estado X;-35.2490;-5.8005;5600;6000;5900;5800;5500;5000;4600;4800;5500;6100;6300;6400;6100',
  '2;Estado X;-35.1490;-5.8005;5700;6100;6000;5900;5600;5100;4700;4900;5600;6200;6400;6500;6200',
  '3;Estado X;-35.0490;-5.8005;99999;1;1;1;1;1;1;1;1;1;1;1;1',
].join('\n')
const T = H.replace('5600;6000', '5650;5800')

ok(siglaUF('rn') === 'RN' && siglaUF('Rio Grande do Norte') === 'RN' && siglaUF('São Paulo') === 'SP', 'UF por sigla ou nome (com acento)')
ok(siglaUF('Narnia') === null && siglaUF(null) === null, 'UF desconhecida → null')

const h = lerCsvAtlas(H)
ok(h.size === 2, 'linha fora da faixa física é descartada (não se inventa mês)')
ok(h.get('1').anual === 5.6 && h.get('1').mensal[0] === 6, 'Wh → kWh/m²·dia')
let erroCab = null; try { lerCsvAtlas('A;B\n1;2') } catch (e) { erroCab = e.message }
ok(/sem as colunas/.test(erroCab ?? ''), 'CSV com cabeçalho errado falha alto')

const pontos = montarPontos('RN', h, lerCsvAtlas(T))
ok(pontos[0]._id === 'RN-1' && pontos[0].inclinado.anual === 5.65, 'horizontal + inclinado juntos por ID')
const m = pontoMaisProximo(pontos, -5.79, -35.21)
ok(m.ponto._id === 'RN-1' && m.distancia_km < 5, 'ponto mais próximo com distância em km')
const r = respostaDoPonto(m.ponto, m.distancia_km)
ok(r.hsp_dia === 5.6 && r.hsp_mensal.JAN === 6 && r.hsp_mensal.DEC === 6.1 && r.inclinado_latitude.hsp_dia === 5.65, 'resposta no formato da NASA + inclinado')

// Serviço com banco e LABREN falsos.
function bancoFalso() {
  const docs = []
  return {
    docs,
    async exists(q) { return docs.some((d) => d.uf === q.uf) ? { _id: 1 } : null },
    find(q) {
      return { lean: async () => docs.filter((d) => d.uf === q.uf && d.lat >= q.lat.$gte && d.lat <= q.lat.$lte && d.lon >= q.lon.$gte && d.lon <= q.lon.$lte) }
    },
    async bulkWrite(ops) { for (const o of ops) docs.push(o.replaceOne.replacement) },
  }
}
const Modelo = bancoFalso()
let downloads = 0
const deps = { Modelo, baixar: async (n) => { downloads++; return n }, extrair: async (n) => (/TILTED/.test(n) ? T : H) }

const a = await obterIrradianciaInpe({ latitude: -5.79, longitude: -35.21, uf: 'Rio Grande do Norte' }, deps)
ok(a.ok && a.importou === 2 && a.dados.hsp_dia === 5.6, '1º projeto do estado importa e responde')
ok(downloads === 2, 'baixa só os 2 arquivos do estado (horizontal + inclinado)')
const b = await obterIrradianciaInpe({ latitude: -5.80, longitude: -35.15, uf: 'RN' }, deps)
ok(b.ok && b.importou === null && downloads === 2 && b.dados.hsp_dia === 5.7, '2º projeto lê do banco, sem baixar de novo')
const c = await obterIrradianciaInpe({ latitude: -9.5, longitude: -40.0, uf: 'RN' }, deps)
ok(!c.ok && /a menos de 15 km/.test(c.motivo), 'local longe de qualquer ponto → motivo, não um valor inventado')
const d = await obterIrradianciaInpe({ latitude: -5.79, longitude: -35.21, uf: null }, deps)
ok(!d.ok && /UF/.test(d.motivo), 'sem UF → motivo')

// A rota usa o INPE quando pedido e não cai na NASA em silêncio.
const ctrl = readFileSync(new URL('../../controllers/irradianciaController.js', import.meta.url), 'utf8')
ok(ctrl.includes("=== 'inpe'") && ctrl.includes("fonte: 'inpe-labren'") && ctrl.includes('INPE_SEM_PONTO'), 'rota: fonte=inpe responde inpe-labren ou erro com motivo')

console.log(falhas ? `\n${falhas} falha(s)` : '\nTodas as verificações passaram.')
process.exit(falhas ? 1 : 0)
