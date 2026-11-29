/**
 * politicaComercialFv.check.js — FV-COM-001 F2
 *
 * A política comercial FV (`EmpresaConfig.fv_padroes.comercial`) entra no banco
 * pelo PUT /api/empresa, validada aqui. Valor ausente é null — lacuna, nunca
 * um padrão inventado no servidor.
 *
 *   node backend/src/dominio/__checks__/politicaComercialFv.check.js
 */
import { validarFvPadroes, validarPoliticaComercial } from '../empresa/fvPadroes.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

const VALIDA = {
  inflacao_energia_aa_pct: 5.5,
  pacote_pct: 60,
  extra_estrutura_r_por_modulo: { Solo: 125, Laje: 25, Fibrocimento: 0 },
  pagador_extra_estrutura: 'forte_solar',
  custos_adicionais: [
    { descricao: 'Mão de obra', base: 'por_modulo', valor: 80 },
    { descricao: 'Material elétrico', base: 'fixo', valor: 1500 },
    { descricao: 'Impostos', base: 'pct', valor: 6 },
  ],
}

ok(validarPoliticaComercial(VALIDA).ok, 'política completa é aceita')
ok(validarFvPadroes({ comercial: VALIDA }).ok, 'entra pelo grupo fv_padroes')
ok(validarPoliticaComercial({ pacote_pct: null, inflacao_energia_aa_pct: null }).ok, 'null é lacuna aceita')
ok(validarPoliticaComercial({}).ok, 'objeto vazio é aceito (nada configurado)')
ok(!validarPoliticaComercial([]).ok, 'lista não é política')
ok(!validarPoliticaComercial({ pacote_pct: -1 }).ok, '% negativo é recusado')
ok(!validarPoliticaComercial({ inflacao_energia_aa_pct: '5' }).ok, 'string não passa por número')
ok(!validarPoliticaComercial({ extra_estrutura_r_por_modulo: { Solo: -10 } }).ok, 'extra negativo é recusado')
ok(!validarPoliticaComercial({ pagador_extra_estrutura: 'cliente' }).ok, 'pagador fora do vocabulário é recusado')
ok(!validarPoliticaComercial({ custos_adicionais: [{ descricao: '', base: 'fixo', valor: 1 }] }).ok, 'custo sem descrição é recusado')
ok(!validarPoliticaComercial({ custos_adicionais: [{ descricao: 'X', base: 'mensal', valor: 1 }] }).ok, 'base desconhecida é recusada')
ok(!validarPoliticaComercial({ custos_adicionais: [{ descricao: 'X', base: 'fixo', valor: NaN }] }).ok, 'NaN é recusado')
ok(!validarFvPadroes({ comercial: { pacote_pct: -5 } }).ok, 'erro da política sobe pelo grupo')
ok(validarFvPadroes({ eficiencia_padrao: 0.75 }).ok, 'eficiência continua validando como antes')

// ── Campos absorvidos do CFG-04 (2026-11-29) ──────────────────────────────────
const CFG04 = {
  impostos_pct: 6, comissao_pct: 3, lucro_minimo_pct: 20, validade_proposta_dias: 15,
  reajuste_tarifa_aa_pct: 5, tarifa_kwh_padrao: 0.95, degradacao_aa_pct: 0.5, boleto_taxa_am_pct: 1.99,
  financiamento: { taxa_am_pct: 1.49, parcelas: 60, carencia_meses: 3 },
  cartao: { parcelas_max: 12, parcelas_padrao: 3, acrescimo_pct: [3.2525, 5.697, 6.5189] },
}
ok(validarPoliticaComercial({ ...VALIDA, ...CFG04 }).ok, 'política com os campos do CFG-04 é aceita')
ok(!validarPoliticaComercial({ impostos_pct: 100 }).ok, 'imposto de 100% é recusado')
ok(!validarPoliticaComercial({ validade_proposta_dias: 1.5 }).ok, 'validade fracionada é recusada')
ok(!validarPoliticaComercial({ financiamento: { parcelas: 0 } }).ok, 'financiamento com 0 parcelas é recusado')
ok(!validarPoliticaComercial({ cartao: { parcelas_max: 12, parcelas_padrao: 13 } }).ok, 'parcelas padrão acima do máximo é recusado')
ok(!validarPoliticaComercial({ cartao: { acrescimo_pct: [3, -1] } }).ok, 'acréscimo negativo é recusado')
ok(!validarPoliticaComercial({ cartao: { parcelas_max: 30 } }).ok, 'mais de 24 parcelas é recusado')

console.log(falhas ? `\n${falhas} falha(s)` : '\nTodas as verificações passaram.')
process.exit(falhas ? 1 : 0)
