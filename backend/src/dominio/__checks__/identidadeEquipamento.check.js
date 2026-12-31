/**
 * identidadeEquipamento.check.js — repetidos e erros de digitação no catálogo.
 *
 *   node backend/src/dominio/__checks__/identidadeEquipamento.check.js
 */
import { relacaoEntre, fabricanteAusente, agruparRepetidos } from '../equipamento/identidade.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }
const eq = (fabricante, modelo, extra = {}) => ({ tipo: 'inversor', fabricante, modelo, ...extra })

ok(fabricanteAusente('Não especificado no documento') && fabricanteAusente('Desconhecido') && !fabricanteAusente('Deye'), 'reconhece fabricante vazio disfarçado')

// mesmo modelo
ok(relacaoEntre(eq('Deye', 'SUN2000G3-US-220'), eq('Não especificado no documento', 'SUN2000 G3-US-220')) === 'duplicado', 'grafia com espaço + fabricante ausente = duplicado')
ok(relacaoEntre(eq('Deye', 'SUN2000G-US-220'), eq('Deye', 'SUN2000G3-US-220')) === 'provavel_digitacao', 'G × G3 = provável digitação')

// NÃO é o mesmo
ok(relacaoEntre(eq('Deye', 'SUN1600G3-US-220'), eq('Deye', 'SUN1800G3-US-220')) === null, '1600 × 1800: outra potência')
ok(relacaoEntre(eq('Deye', 'SUN2000G3-US-220'), eq('Deye', 'SUN2000G3-EU-230')) === null, 'US-220 × EU-230: outra versão')
// Variante real com letra a mais (caso SolaX, 2026-12-07)
const fichaUltra = { ficha_fabricante: { variantes_no_documento: ['X3-ULT-15K', 'X3-ULT-15KP', 'X3-ULT-20K', 'X3-ULT-20KP'] } }
ok(relacaoEntre(eq('SolaX', 'X3-ULT-15K', fichaUltra), eq('SolaX', 'X3-ULT-15KP')) === null, '15K × 15KP: a ficha lista as duas variantes')
ok(relacaoEntre(eq('SolaX', 'X3-ULT-20KP', { especificacoes: { n_mppts: 3 } }), eq('SolaX', 'X3-ULT-20K', { especificacoes: { n_mppts: 2 } })) === null, '20KP × 20K: nº de MPPTs diferente')
ok(relacaoEntre(eq('Deye', 'SUN2000G-US-220', { especificacoes: { n_mppts: 4 } }), eq('Deye', 'SUN2000G3-US-220', { especificacoes: { n_mppts: 4, fases: 1 } })) === 'provavel_digitacao', 'G × G3 com mesmos MPPTs segue provável digitação')
ok(relacaoEntre(eq('Deye', 'SUN-M200G4-EU-Q0'), eq('Deye', 'SUN-M2000G4-EU-Q0')) === null, 'M200 × M2000: número diferente')
// Sufixo de versão não é digitação (2026-12-31: a tela sugeria remover os -S da Solis e manter o Deye LV).
ok(relacaoEntre(eq('Solis', 'S6-GR1P3K'), eq('Solis', 'S6-GR1P3K-S')) === null, 'S6-GR1P3K × -S: outra versão')
ok(relacaoEntre(eq('Solis', 'S6-GR1P4.6K'), eq('Solis', 'S6-GR1P4.6K-S')) === null, 'S6-GR1P4.6K × -S: outra versão')
ok(relacaoEntre(eq('Fronius', 'PRIMO 5.0-1'), eq('Fronius', 'PRIMO 5.0-1 SC')) === null, 'PRIMO 5.0-1 × SC: outra versão')
ok(relacaoEntre(eq('Deye', 'SUN-20K-G02-LV'), eq('Deye', 'SUN-20K-G02')) === null, 'SUN-20K-G02 × -LV (rede 127/220): outra versão')
ok(relacaoEntre(eq('Deye', 'SUN-LV-20K-G02'), eq('Deye', 'SUN-20K-G02')) === null, 'trecho LV no meio do nome: outra versão')
ok(relacaoEntre(eq('Deye', 'SUN2000GUS220'), eq('Deye', 'SUN2000G3US220')) === 'provavel_digitacao', 'dígito a mais no meio continua provável digitação')
ok(relacaoEntre(eq('Deye', 'SUN2000G3-US-220'), eq('Hoymiles', 'SUN2000G3-US-220')) === null, 'fabricantes diferentes não se juntam')
ok(relacaoEntre(eq('Deye', 'SUN2000G3'), { ...eq('Deye', 'SUN2000G3'), tipo: 'modulo' }) === null, 'tipos diferentes não se juntam')

// agrupamento e sugestão
const ANTIGO = eq('Deye', 'SUN2000G3-US-220', { _id: 'old', especificacoes: { potencia_kw: 2, n_mppts: 4 }, createdAt: '2026-06-01' })
const NOVO = eq('Não especificado no documento', 'SUN2000 G3-US-220', { _id: 'new', especificacoes: { potencia_kw: 2, n_mppts: 4, corrente_isc_max: 16, entradas: 4 }, createdAt: '2026-11-29' })
const G = eq('Deye', 'SUN2000G-US-220', { _id: 'g', especificacoes: { potencia_kw: 2 }, createdAt: '2026-06-01' })
const OUTRO = eq('Deye', 'SUN1600G3-US-220', { _id: 'x', especificacoes: {} })

const semUso = agruparRepetidos([ANTIGO, NOVO, G, OUTRO])
ok(semUso.length === 1 && semUso[0].itens.length === 3 && semUso[0].relacao === 'provavel_digitacao', 'um grupo com os 3 (duplicado + digitação); 1600 fica fora')
ok(semUso[0].manter === 'old', 'sem uso: mantém o de fabricante informado (o "Não especificado" perde)')

const comUso = agruparRepetidos([ANTIGO, NOVO, G], { g: 1 })
const porId = Object.fromEntries(comUso[0].itens.map((i) => [i._id, i]))
ok(comUso[0].manter === 'g' && porId.old.sugestao === 'remover', 'em uso em projeto: é o que fica')
ok(agruparRepetidos([ANTIGO, NOVO, G], { g: 1, old: 2 })[0].itens.find((i) => i._id === 'g').sugestao === 'trocar_nos_projetos',
  'em uso nunca é sugerido para remoção — pede troca nos projetos')

const comFicha = agruparRepetidos([ANTIGO, { ...NOVO, fabricante: 'Deye', ficha_fabricante: { formato: 'ficha_fabricante/v1' } }])
ok(comFicha[0].manter === 'new', 'com ficha do fabricante guardada vence o mais incompleto')

console.log(falhas ? `\n${falhas} falha(s)` : '\nTodas as verificações passaram.')
process.exit(falhas ? 1 : 0)
