/**
 * memorialDescritivoCosern.check.js — 2026-12-07
 *
 * O memorial descritivo segue o modelo do portal da Cosern e sai da FOLHA:
 *   1. trifásico com micros (como o modelo de 13,5 kW): UC, gerador, bloco de
 *      micro com a proteção repetida por modelo, bloco de inversor vazio;
 *   2. monofásico string: nível "220V", bloco de micro vazio;
 *   3. sem área / sem RT → lacunas, nada inventado;
 *   4. ampliação: existente antes do novo, totais somados.
 *
 *   node backend/src/dominio/__checks__/memorialDescritivoCosern.check.js
 */
import { montarFolha } from '../homologacao/folhaHomologacao.js'
import { montarMemorialCosern } from '../homologacao/memorialDescritivoCosern.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const RT = { nome: 'Técnico Fictício', registro: 'CFT 000/RN' }

// ── 1 · Trifásico, micros ───────────────────────────────────────────────────
const projTri = { fatura_extracao: { tipo_ligacao: 'Trifásico 380V', subgrupo: 'B1', classificacao: 'Residencial' },
  localizacao: { latitude: -5.9, longitude: -35.2 } }
const compMicro = {
  modulos: [{ marca: 'Marca M', modelo: 'MOD-600', potencia_w: 600, quantidade: 24 }],
  inversores: [{ marca: 'Marca U', modelo: 'MICRO-2250', potencia_kw: 2.25, quantidade: 6, tipo: 'micro', fases: 1 }],
}
const folhaTri = montarFolha({ projeto: projTri, potenciaCaKw: 13.5, composicao: compMicro, areaModulosM2: 50,
  protecaoCa: { disjuntor_a: 32, corrente_a: 30 },
  dados: { motivo: 'modificacao_contratual_conexao', categoria_padrao: 'T6', protecao_cc_a: 10 } })
const m1 = montarMemorialCosern({ folha: folhaTri, composicao: compMicro, protocolo: '0000000001', rt: RT })
ok(m1.uc.tipo_padrao === 'Trifásica' && m1.uc.nivel_tensao === '380/220V', `UC: ${m1.uc.tipo_padrao} ${m1.uc.nivel_tensao}`)
ok(m1.uc.disjuntor_geral === '32 A' && m1.uc.fator_potencia === '0,92', `disjuntor ${m1.uc.disjuntor_geral}, FP ${m1.uc.fator_potencia}`)
ok(m1.uc.potencia_disponibilizada === '19,38', `potência disponibilizada T6 = 19,38 kW (${m1.uc.potencia_disponibilizada})`)
ok(m1.geracao.gerador.modelos === 'MOD-600 - 600W' && m1.geracao.gerador.quantidade === 24 && m1.geracao.gerador.potencia_kw === '14,4 kW',
  `gerador: ${m1.geracao.gerador.modelos}, ${m1.geracao.gerador.quantidade}, ${m1.geracao.gerador.potencia_kw}`)
ok(m1.geracao.gerador.area_m2 === '50 m²', 'área da folha')
ok(m1.geracao.micros.modelos === 'MICRO-2250' && m1.geracao.micros.quantidade === 6 && m1.geracao.micros.potencia_kw === '13,5',
  `micros: ${m1.geracao.micros.quantidade} × ${m1.geracao.micros.modelos} = ${m1.geracao.micros.potencia_kw} kW`)
ok(m1.geracao.micros.protecao_ca_tipo === 'Disjuntor' && m1.geracao.micros.protecao_ca_a === '32' && m1.geracao.micros.protecao_cc_a === '10',
  'proteções da folha (CA = unifilar, CC informada)')
ok(m1.geracao.inversores.modelos === null && m1.geracao.inversores.quantidade === null, 'bloco de inversor string vazio')
ok(m1.numero_solicitacao === '0000000001' && m1.completo, `completo, sem lacunas (${m1.lacunas.join(', ')})`)
ok(m1.seguranca.some((s) => s.id === '5.5' && s.placa?.titulo === 'CUIDADO'), 'placa de advertência 5.5')

// ── 2 · Monofásico, string ──────────────────────────────────────────────────
const projMono = { fatura_extracao: { tipo_ligacao: 'Monofásico 220V', subgrupo: 'B1' } }
const compStr = {
  modulos: [{ marca: 'Marca M', modelo: 'MOD-555', potencia_w: 555, quantidade: 18 }],
  inversores: [{ marca: 'Marca I', modelo: 'INV-8K', potencia_kw: 8, quantidade: 1, tipo: 'string', fases: 1 }],
}
const folhaMono = montarFolha({ projeto: projMono, potenciaCaKw: 8, composicao: compStr,
  catalogoInversores: {}, dados: { motivo: 'modificacao_contratual_conexao', categoria_padrao: 'M3' } })
const m2 = montarMemorialCosern({ folha: folhaMono, composicao: compStr, rt: null })
ok(m2.uc.nivel_tensao === '220V' && m2.uc.disjuntor_geral === '63 A' && m2.uc.potencia_disponibilizada === '12,75',
  `monofásico: ${m2.uc.nivel_tensao}, ${m2.uc.disjuntor_geral}, ${m2.uc.potencia_disponibilizada} kW (modelo: 63 A → 12,75)`)
ok(m2.geracao.inversores.modelos === 'INV-8K' && m2.geracao.micros.modelos === null, 'string no bloco de inversor; micro vazio')

// ── 3 · Lacunas ─────────────────────────────────────────────────────────────
ok(!m2.completo && m2.lacunas.includes('Área (m²)') && m2.lacunas.includes('Responsável técnico'),
  `sem área e sem RT → lacunas (${m2.lacunas.join(', ')})`)
ok(m2.geracao.gerador.area_m2 === null, 'área não estimada')
ok(m2.geracao.inversores.protecao_cc_a === null, 'corrente CC sem cadastro: em branco')

// ── 4 · Ampliação ───────────────────────────────────────────────────────────
const existente = { modulos: [{ marca: 'Marca M', modelo: 'MOD-600', potencia_w: 600, quantidade: 16 }],
  inversores: [{ marca: 'Marca U', modelo: 'MICRO-2250', potencia_kw: 2.25, quantidade: 4, tipo: 'micro' }] }
const novo = { modulos: [{ marca: 'Marca M', modelo: 'MOD-620', potencia_w: 620, quantidade: 8 }],
  inversores: [{ marca: 'Marca U', modelo: 'MICRO-2250', potencia_kw: 2.25, quantidade: 2, tipo: 'micro' }] }
const m4 = montarMemorialCosern({ folha: folhaTri, composicao: novo, composicaoExistente: existente, rt: RT })
ok(m4.geracao.gerador.modelos === 'MOD-600 - 600W | MOD-620 - 620W', `existente antes do novo (${m4.geracao.gerador.modelos})`)
ok(m4.geracao.gerador.quantidade === 24 && m4.geracao.micros.quantidade === 6 && m4.geracao.micros.potencia_kw === '13,5',
  'totais somam existente + novo')

console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo')
process.exit(falhas ? 1 : 0)
