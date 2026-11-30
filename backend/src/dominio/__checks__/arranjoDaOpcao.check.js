/**
 * arranjoDaOpcao.check.js — FV-ORC-001 (a). Dados fictícios.
 *
 *   node backend/src/dominio/__checks__/arranjoDaOpcao.check.js
 */
import { arranjoDaOpcao, blocosString, blocosMicro, NIVEL, VALIDACAO } from '../proposta/arranjoDaOpcao.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const secao = (t) => console.log(`\n── ${t}`)

const painel = (q, w = 600) => ({ marca: 'ModX', modelo: 'M600', potencia_w: w, quantidade: q })

secao('1 · String com topologia gravada que fecha')
{
  const p = {
    arranjos: [{ topologia: 'string', paineis: [painel(20)], inversores: [{ marca: 'InvY', modelo: 'S10K', potencia_kw: 10, quantidade: 1 }] }],
    engenharia_eletrica: {
      arranjo: { mppts: [{ mppt: 1, strings_paralelo: 1, modulos_por_string: 10 }, { mppt: 2, strings_paralelo: 1, modulos_por_string: 10 }] },
      compatibilidade: { compativel: true },
    },
  }
  const r = arranjoDaOpcao(p)
  ok(r.nivel === NIVEL.DETALHADO, 'detalhado')
  ok(r.blocos.length === 2 && r.blocos[0].strings[0] === 10, '2 MPPT × 1 string de 10')
  ok(r.utilizacao_pct === 120, '12 kWp ÷ 10 kW = 120%')
  ok(r.validacao.status === VALIDACAO.OK, 'validação ok')
  ok(r.resumo.includes('20 placas') && r.resumo.includes('120% de utilização'), `resumo: ${r.resumo}`)
}

secao('2 · String multi-inversor: só resumo, nunca diagrama inventado')
{
  const p = {
    arranjos: [{ topologia: 'string', paineis: [painel(40)], inversores: [{ marca: 'InvY', modelo: 'S10K', potencia_kw: 10, quantidade: 2 }] }],
    engenharia_eletrica: { arranjo: { mppts: [{ mppt: 1, strings_paralelo: 1, modulos_por_string: 10 }] }, compatibilidade: { compativel: true } },
  }
  const r = arranjoDaOpcao(p)
  ok(r.nivel === NIVEL.RESUMO && r.blocos === null, 'resumo (2 × 10 ≠ 40)')
  ok(r.resumo.includes('2 × InvY S10K (10,00 kW)'), 'cita 2 inversores')
  ok(r.validacao.status === VALIDACAO.ALERTA, 'topologia não fecha com o kit → alerta')
}

secao('2b · 2 inversores iguais, mesma topologia cada → detalhado × 2')
{
  const p = {
    arranjos: [{ topologia: 'string', paineis: [painel(40)], inversores: [{ marca: 'InvY', modelo: 'S10K', potencia_kw: 10, quantidade: 2 }] }],
    engenharia_eletrica: { arranjo: { mppts: [{ mppt: 1, strings_paralelo: 2, modulos_por_string: 10 }] }, compatibilidade: { compativel: true } },
  }
  const r = arranjoDaOpcao(p)
  ok(r.nivel === NIVEL.DETALHADO && r.por_inversor === 2, 'detalhado, por inversor × 2')
  ok(r.validacao.status === VALIDACAO.OK, 'validação ok')
}

secao('3 · Topologia por entrada prevalece sobre a contagem')
{
  const b = blocosString([{ mppt: 1, strings_paralelo: 2, modulos_por_string: 9, entradas: [{ entrada: 1, strings: [{ modulos: 9 }] }, { entrada: 2, strings: [{ modulos: 8 }] }] }])
  ok(JSON.stringify(b[0].strings) === '[9,8]' && b[0].modulos === 17, 'strings reais 9+8')
  ok(blocosString(null) === null && blocosString([]) === null, 'vazio → null')
}

secao('4 · Micro com ramais gravados')
{
  const micro = { marca: 'Deye', modelo: 'SUN-M2250', quantidade: 4, entradas_por_micro: 4, modulos_por_entrada: 1, distribuicao: [4, 4, 4, 4], arranjos: [{ micros: [1, 2], fase: 'L1' }, { micros: [3, 4], fase: 'L1' }] }
  const p = {
    arranjos: [{
      topologia: 'micro', paineis: [painel(16)],
      inversores: [{ marca: 'Deye', modelo: 'SUN-M2250', potencia_kw: 2.25, quantidade: 1 }],
      configuracao_eletrica: { micros: [micro] },
    }],
  }
  const r = arranjoDaOpcao(p)
  ok(r.nivel === NIVEL.DETALHADO && r.blocos.length === 2, '2 ramais')
  ok(r.blocos[0].micros === 2 && r.blocos[0].modulos === 8, 'ramal 1: 2 micros, 8 placas')
  ok(r.potencia_ca_kw === 9, 'CA usa quantidade de micros[] (4 × 2,25)')
  ok(r.utilizacao_pct === 107, '9,6 ÷ 9 = 107%')
  ok(r.validacao.status === VALIDACAO.OK, 'validação ok')
}

secao('5 · Micro com placas acima das entradas → falha')
{
  const r = blocosMicro([{ modelo: 'X', entradas_por_micro: 2, modulos_por_entrada: 1, distribuicao: [3, 2] }])
  ok(r.falha && r.falha.includes('2 entradas'), 'falha explícita')
}

secao('6 · Sem topologia e sem dados: resumo, não avaliado, sem quebrar')
{
  const r = arranjoDaOpcao({ arranjos: [{ paineis: [painel(10)], inversores: [{ modelo: 'S5K', marca: 'InvY', potencia_kw: 5 }] }] })
  ok(r.nivel === NIVEL.RESUMO && r.validacao.status === VALIDACAO.NAO_AVALIADA, 'resumo + não avaliada')
  const v = arranjoDaOpcao({})
  ok(v.total_modulos === 0 && v.utilizacao_pct === null, 'projeto vazio não quebra')
  ok(v.resumo.includes('inversor não definido'), 'resumo honesto')
}

secao('7 · CC/CA acima do teto prevalece')
{
  const r = arranjoDaOpcao({
    arranjos: [{ topologia: 'string', paineis: [painel(20)], inversores: [{ marca: 'I', modelo: 'S5K', potencia_kw: 5 }] }],
    engenharia_eletrica: { compatibilidade: { compativel: true } },
  })
  ok(r.validacao.status === VALIDACAO.FALHA, '12 kWp em 5 kW → falha')
}

console.log(falhas ? `\n${falhas} falha(s)` : '\nTodos os checks passaram.')
process.exit(falhas ? 1 : 0)
