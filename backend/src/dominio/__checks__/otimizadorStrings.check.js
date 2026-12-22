/**
 * otimizadorStrings.check.js — regras de string SolarEdge e motor da topologia
 * com otimizador (2026-12-22, parte 2). Importa o REPOSITÓRIO (packages/), não
 * o tarball do backend, para validar o código que está sendo mudado.
 */
import { montarModeloOtimizador, distribuirStrings, MOTIVO_OTIMIZADOR } from '../../../../packages/fv-shared/engenharia/otimizadores.js'
import { regraDeString, limitePotenciaString, chaveModeloSolarEdge, chaveModeloOtimizador } from '../../../../packages/fv-shared/engenharia/regrasOtimizadorFabricante.js'
import { gerarUnifilarOtimizadorSVG } from '../../../../packages/fv-shared/engenharia/unifilarOtimizadorSVG.js'

let falhas = 0
const ok = (c, m) => { if (c) console.log('  ok', m); else { falhas++; console.error('  FALHOU', m) } }

// Fichas fictícias de módulo; inversor e otimizador com os números das fichas BR.
const painel = { marca: 'Marca', modelo: 'M550', potenciaW: 550, voc: 49.9, vmpp: 41.9, isc: 14, coef_temp_voc: -0.26, temp_noct: 43, equipamento_id: 'm1' }
const se20 = { marca: 'SolarEdge', modelo: 'SE20.1K', potenciaKW: 20.1, correnteAcMax: 30.45, tensaoMaxEntrada: 900, potenciaMaxCCkWp: 35.175, quantidade: 1 }
const se75 = { marca: 'SolarEdge', modelo: 'SE75K', potenciaKW: 75, correnteAcMax: 120, tensaoMaxEntrada: 1000, potenciaMaxCCkWp: 131.25, quantidade: 1 }
const p1100 = { marca: 'SolarEdge', modelo: 'P1100', ligacao: 2, potencia_w: 1100, tensao_max_entrada: 125, corrente_isc_max: 14.1, corrente_max_saida: 18, modulos_max: 2 }
const s1400 = { marca: 'SolarEdge', modelo: 'S1400', ligacao: 2, potencia_w: 1400, tensao_max_entrada: 125, corrente_isc_max: 20, corrente_max_saida: 24, modulos_max: 2 }
const p601 = { marca: 'SolarEdge', modelo: 'P601', ligacao: 1, potencia_w: 600, tensao_max_entrada: 65, corrente_isc_max: 14.1, corrente_max_saida: 15, modulos_max: 1 }
const tri = { tipoLigacao: 'Trifásico' }
const modelo = (o) => montarModeloOtimizador({ painel, inversor: se20, otimizador: p1100, dadosConsumo: tri, uf: 'RN', ...o })

console.log('Tabela de regras')
ok(chaveModeloSolarEdge('SE27.6K-BR00INM4') === 'SE27.6K' && chaveModeloSolarEdge('SE 33,3K') === 'SE33.3K', 'modelo do inversor normalizado')
ok(chaveModeloOtimizador('P1100-4RMXMBY') === 'P1100', 'modelo do otimizador normalizado')
ok(regraDeString({ otimizador: p1100, inversor: se20, redeV: 380 }).regra?.potencia_max_string_w === 13500, 'P1100 × SE20.1K: base 13.500 W')
ok(regraDeString({ otimizador: s1400, inversor: { ...se20, modelo: 'SE27.6K' }, redeV: 380 }).regra?.potencia_max_string_w === 18600, 'S1400 × SE27.6K: base 18.600 W')
ok(regraDeString({ otimizador: p1100, inversor: se75, redeV: 380 }).inversor?.coluna === 'SE25K', 'SE75K usa a coluna SE25K* por unidade (D2)')
ok(regraDeString({ otimizador: { ...p1100, modelo: 'S1200' }, inversor: se20, redeV: 380 }).motivo?.includes('S1200'), 'S1200 sem ficha BR: sem regra (D3)')
ok(regraDeString({ otimizador: p1100, inversor: se20, redeV: 220 }).regra === null, 'rede 220 V: sem regra')
ok(regraDeString({ otimizador: p1100, inversor: { ...se20, marca: 'Growatt' }, redeV: 380 }).regra === null, 'inversor de outra marca: sem regra')
const rP = regraDeString({ otimizador: p1100, inversor: se20, redeV: 380 }).regra
ok(limitePotenciaString(rP, 1, 0).w === 15750 && limitePotenciaString(rP, 2, 500).w === 18500, 'permitida por nº de strings (D5)')
ok(limitePotenciaString(rP, 2, 2500).w === 13500, 'diferença > 2.000 W: volta à base (D5)')
const r33 = regraDeString({ otimizador: p1100, inversor: { ...se20, modelo: 'SE33.3K' }, redeV: 380 }).regra
ok(limitePotenciaString(r33, 2, 0).w === 15750 && limitePotenciaString(r33, 3, 0).w === 18500, 'SE33.3K: até 2 strings 15.750, 3 ou mais 18.500')

console.log('Distribuição em strings')
const d = distribuirStrings({ modulos: 54, ligacao: 2, potenciaModuloW: 550, regra: rP, maxStrings: 4 })
ok(d.ok && d.strings.length === 2 && d.strings.every((s) => s.modulos === 27 && s.otimizadores === 14), '54 módulos 2/1: 2 × 27, 14 otimizadores cada (um com placa só)')
ok(!distribuirStrings({ modulos: 26, ligacao: 2, potenciaModuloW: 550, regra: rP, maxStrings: 4 }).ok, '26 módulos: abaixo do mínimo de 27')
ok(!distribuirStrings({ modulos: 40, ligacao: 2, potenciaModuloW: 550, regra: rP, maxStrings: 4 }).ok, '40 módulos: 1 string passa da potência, 2 ficam curtas')

console.log('Modelo')
const m27 = modelo({ totalModulos: 27 })
ok(m27.topologia === 'otimizador' && m27.resumo.numStrings === 1 && m27.resumo.numOtimizadores === 14, '27 módulos: 1 string, 14 otimizadores')
ok(m27.resumo.tensaoString === 750, 'tensão fixa 750 V (DS-000066)')
ok(m27.resumo.correnteString === 22.5, 'Ib = 1,25 × 18 A (D4)')
ok(m27.protecoes.dps.ucMin === 1080, 'DPS: Uc ≥ 1,2 × 900 V')
ok(m27.protecoes.djACamp === '32', 'disjuntor CA: 30,45 A + 5 % → 32 A')
ok(m27.protecoes.fusivelString === null, 'uma string: sem fusível')
ok(modelo({ totalModulos: 64 }).impedimento?.motivo.includes('35175'), 'acima da potência CC máxima do inversor: recusa')
ok(modelo({ totalModulos: 27, inversor: { ...se20, potenciaMaxCCkWp: null } }).faltando?.some((f) => f.equipamento === 'inversor' && f.campos.includes('potencia_max_entrada_cc')), 'sem potência CC máxima na ficha: falta dado, não supõe')
ok(modelo({ totalModulos: 27, otimizador: { ...p1100, corrente_max_saida: null } }).faltando?.some((f) => f.equipamento === 'otimizador'), 'sem corrente de saída do otimizador: falta dado')
ok(modelo({ totalModulos: 27, painel: { ...painel, coef_temp_voc: null } }).faltando?.some((f) => f.equipamento === 'modulo'), 'sem coeficiente do Voc: falta dado')
ok(modelo({ totalModulos: 27, painel: { ...painel, potenciaW: 600 } }).impedimento?.motivo.includes('1200 W na entrada'), '2 × 600 W num P1100: não cabe')
ok(modelo({ totalModulos: 27, painel: { ...painel, isc: 15 } }).impedimento?.codigo === MOTIVO_OTIMIZADOR.FORA_DA_REGRA, 'Isc acima do otimizador: recusa')
ok(modelo({ totalModulos: 27, otimizador: { ...p1100, inversor_min_kw: 25 } }).impedimento?.motivo.includes('25 kW'), 'inversor abaixo do mínimo do otimizador: recusa')
ok(modelo({ totalModulos: 27, otimizador: { ...p1100, ligacao: 2, modulos_max: 1 } }).impedimento !== undefined, 'ligação acima do que o otimizador aceita: recusa')
const mP601 = modelo({ totalModulos: 30, otimizador: p601 })
ok(mP601.strings?.length === 2 && mP601.strings.every((s) => s.modulos === 15), 'P601 1/1: 30 módulos em 2 strings de 15 (13.500 W por string)')
ok(modelo({ totalModulos: 14, otimizador: p601, painel: { ...painel, voc: 64.5 } }).impedimento?.motivo.includes('Voc no frio'), 'P601: Voc 64,5 V no frio do RN passa de 65 V — recusa')
const m75 = modelo({ totalModulos: 190, inversor: se75, otimizador: s1400 })
ok(m75.unidades?.length === 3 && m75.resumo.numStrings === 6, 'SE75K: 3 unidades, 2 strings cada')
ok(m75.protecoes.djACamp === '160', 'SE75K: 120 A + 5 % → 160 A')
ok(m75.resumo.tensaoString === null, 'SE75K: tensão da string não declarada na ficha BR — não se inventa')
ok(modelo({ totalModulos: 27, otimizador: { ...p1100, modelo: 'S1200' } }).impedimento?.codigo === MOTIVO_OTIMIZADOR.SEM_REGRA, 'S1200: recusa sem regra')
const dois = modelo({ totalModulos: 108, inversor: { ...se20, quantidade: 2 } })
ok(dois.unidades?.length === 2 && dois.resumo.numPaineis === 108, '2 inversores: módulos divididos entre eles')

console.log('Desenho')
const svg = gerarUnifilarOtimizadorSVG(m27, { painel, inversor: se20 })
ok(svg.startsWith('<?xml') && svg.includes('P1100') && svg.includes('750 V fixa') && svg.includes('DS-000012'), 'SVG com otimizador, tensão fixa e fonte')
let erro = null
try { gerarUnifilarOtimizadorSVG({ topologia: 'string' }) } catch (e) { erro = e.message }
ok(erro === 'MODELO_OTIMIZADOR_INVALIDO', 'modelo de outra topologia não desenha')

if (falhas) { console.error(`${falhas} falha(s)`); process.exit(1) }
console.log('otimizadorStrings: ok')
process.exit(0)
