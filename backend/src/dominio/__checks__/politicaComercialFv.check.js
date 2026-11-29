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

console.log(falhas ? `\n${falhas} falha(s)` : '\nTodas as verificações passaram.')
process.exit(falhas ? 1 : 0)
