/**
 * loteCatalogo.check.js — upload rápido de PDF não grava lixo, não duplica, não sobrescreve.
 *
 *   node backend/src/dominio/__checks__/loteCatalogo.check.js
 */
import { readFileSync } from 'node:fs'
import { resolverFabricante, acharExistente, completarSemSobrescrever } from '../equipamento/loteCatalogo.js'

let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

const CATALOGO = [
  { _id: 'a', tipo: 'inversor', fabricante: 'Deye', modelo: 'SUN2000G3-US-220' },
  { _id: 'b', tipo: 'inversor', fabricante: 'Hoymiles', modelo: 'HMS-2250DW-4T' },
]

// fabricante
ok(resolverFabricante({ tipo: 'inversor', fabricante: 'Não especificado no documento', modelo: 'SUN2000 G3-US-220' }, CATALOGO).fabricante === 'Deye',
  'placeholder → fabricante do mesmo modelo já cadastrado')
const g3 = resolverFabricante({ tipo: 'inversor', fabricante: 'Não especificado no documento', modelo: 'SUN1300 G3-EU-230' }, CATALOGO)
ok(g3.fabricante === 'Deye' && g3.como === 'pelo_modelo', 'placeholder sem cadastro → deduzido pelo nome do modelo (SUN…G3 = Deye)')
ok(resolverFabricante({ fabricante: 'Desconhecido', modelo: 'XPTO-9' }, CATALOGO).fabricante === null, 'sem pista nenhuma → null (não grava)')
ok(resolverFabricante({ fabricante: 'Growatt', modelo: 'SUN2000G3' }, CATALOGO).fabricante === 'Growatt', 'fabricante informado é respeitado')

// existente
ok(acharExistente({ tipo: 'inversor', fabricante: 'Deye', modelo: 'SUN2000 G3-US-220' }, CATALOGO)?._id === 'a', 'grafia com espaço acha o cadastro existente')
ok(acharExistente({ tipo: 'inversor', fabricante: 'Deye', modelo: 'SUN2000G-US-220' }, CATALOGO) === null, 'provável digitação NÃO é fundida sozinha (vai para Repetidos)')
ok(acharExistente({ tipo: 'inversor', fabricante: 'Deye', modelo: 'SUN2000G3-EU-230' }, CATALOGO) === null, 'outra versão vira cadastro próprio')

// sem sobrescrever
const r = completarSemSobrescrever(
  { corrente_max_entrada: 18, garantia_anos: 10, potencia_kw: 2.25 },
  { corrente_max_entrada: 72, garantia_anos: 15, potencia_kw: 2.25, peso_kg: 5.1, vazio: '' },
)
ok(r.especificacoes.corrente_max_entrada === 18 && r.especificacoes.garantia_anos === 10, 'valor cadastrado não é sobrescrito (caso 18 A → 72 A)')
ok(r.preenchidos.join() === 'peso_kg', 'só o vazio é preenchido')
ok(r.divergencias.map((d) => d.campo).sort().join() === 'corrente_max_entrada,garantia_anos', 'divergências voltam para o operador decidir')

// o controller usa as regras (e não o upsert antigo que sobrescrevia)
const ctrl = readFileSync(new URL('../../controllers/equipamentosController.js', import.meta.url), 'utf8')
const lote = ctrl.slice(ctrl.indexOf('export const criarInversoresLote'), ctrl.indexOf('export const atualizarEquipamento'))
ok(lote.includes('completarSemSobrescrever(') && lote.includes('resolverFabricante(') && lote.includes('acharExistente('), 'lote do Mongo usa as três regras')
ok(!/existente\.especificacoes = \{ \.\.\.\(existente\.especificacoes/.test(lote.slice(lote.indexOf('2026-11-29'))), 'o merge que sobrescrevia saiu do caminho do Mongo')

console.log(falhas ? `\n${falhas} falha(s)` : '\nTodas as verificações passaram.')
process.exit(falhas ? 1 : 0)
