/**
 * microsOrfaos.check.js — troca de inversor não deixa micros[] do anterior.
 *
 *   node backend/src/dominio/__checks__/microsOrfaos.check.js
 */
import { removerMicrosOrfaos, microsOrfaosDoArranjo } from '../topologia/microsOrfaos.js'
import { arranjosCanonicos } from '../topologia/arranjosCanonicos.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

const MICRO = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const SOLIS = 'bbbbbbbbbbbbbbbbbbbbbbbb'
const arranjo = (inversorId, micros, extra = {}) => ({
  id: 'principal', tipo: 'principal', topologia: 'string',
  paineis: [{ equipamento_id: 'm1', potencia_w: 620, quantidade: 88 }],
  inversores: [{ equipamento_id: inversorId, marca: 'X', modelo: 'Y', quantidade: 1 }],
  configuracao_eletrica: { micros },
  ...extra,
})
const MICROS = [{ equipamento_id: MICRO, quantidade: 6, entradas_por_micro: 4, distribuicao: [4, 4, 4, 4, 4, 4] }]

// O caso real: inversor virou Solis, os 6 Hoymiles ficaram.
const trocado = [arranjo(SOLIS, MICROS)]
ok(microsOrfaosDoArranjo(trocado[0])?.removidos.length === 1, 'micros do inversor antigo são detectados')
const limpo = removerMicrosOrfaos(trocado)
ok(limpo[0].configuracao_eletrica.micros.length === 0, 'micros órfãos saem na gravação')
ok(trocado[0].configuracao_eletrica.micros.length === 1, 'entrada não é mutada')
ok(limpo[0].paineis[0].quantidade === 88, 'o resto do arranjo passa intacto')

// A consequência: antes, o projeto virava "micro"; agora, não.
const antes = arranjosCanonicos({ arranjos: trocado }).topologiaProjeto.efetiva
const depois = arranjosCanonicos({ arranjos: limpo }).topologiaProjeto.efetiva
ok(antes === 'micro', 'sem a limpeza, micros[] velhos classificam o projeto como micro (o bug)')
ok(depois !== 'micro', 'com a limpeza, o projeto deixa de ser micro')

// O que NÃO pode mudar.
const intacto = [arranjo(MICRO, MICROS, { topologia: 'micro' })]
ok(removerMicrosOrfaos(intacto)[0] === intacto[0], 'micro do mesmo inversor fica (mesma referência)')
const comoObjeto = { toString: () => MICRO }
ok(microsOrfaosDoArranjo(arranjo(comoObjeto, MICROS)) === null, 'id comparado como texto: ObjectId e string do mesmo valor casam')
const semId = [arranjo(SOLIS, [{ quantidade: 6, distribuicao: [4] }])]
ok(removerMicrosOrfaos(semId)[0] === semId[0], 'micro sem equipamento_id não é julgado: fica')
const semInv = [{ ...arranjo(SOLIS, MICROS), inversores: [] }]
ok(removerMicrosOrfaos(semInv)[0] === semInv[0], 'arranjo sem inversor não é julgado: fica')
const existente = [arranjo(SOLIS, MICROS, { tipo: 'existente' })]
ok(removerMicrosOrfaos(existente)[0] === existente[0], 'arranjo existente nunca é tocado')
const soLeitura = [arranjo(SOLIS, MICROS, { somente_leitura: true })]
ok(removerMicrosOrfaos(soLeitura)[0] === soLeitura[0], 'arranjo somente leitura nunca é tocado')
const mistos = [arranjo(MICRO, [...MICROS, { equipamento_id: SOLIS, quantidade: 1 }])]
ok(removerMicrosOrfaos(mistos)[0].configuracao_eletrica.micros.length === 1, 'só o órfão sai; o válido fica')
ok(removerMicrosOrfaos(null) === null && Array.isArray(removerMicrosOrfaos([])), 'entradas vazias não quebram')

console.log(falhas ? `\n${falhas} falha(s)` : '\nTodas as verificações passaram.')
process.exit(falhas ? 1 : 0)
