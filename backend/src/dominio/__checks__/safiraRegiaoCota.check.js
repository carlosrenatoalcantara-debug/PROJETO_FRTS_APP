/**
 * safiraRegiaoCota.check.js — 2026-12-31
 *
 * Fila da Safira e trava de custo da busca do Gemini:
 *   1. inversor trifásico 127/220 (não existe na rede 220/380 do RN) vai para o
 *      FIM da fila; selecionável (220/380) e sem tensão cadastrada não;
 *   2. sem folga na cota grátis, os fora da região nem entram; pedido explícito entra;
 *   3. cota: para no limite do mês; GEMINI_BUSCA_PAGA libera; reserva de 20 %.
 *
 *   node backend/src/dominio/__checks__/safiraRegiaoCota.check.js
 */
import mongoose from 'mongoose'
import { escolherAlvos, SISTEMA_REDE_REGIAO, valoresSuspeitos } from '../safira/safira.js'
import { situacaoCota, cotaDoMes, buscaPagaLiberada, chaveDoMes, COTA_PADRAO } from '../../services/cotaBuscaGemini.js'

let falhas = 0
const ok = (c, m) => { console.log(`${c ? '✓' : '✗'} ${m}`); if (!c) falhas++ }
const id = (n) => new mongoose.Types.ObjectId(String(n).padStart(24, '0'))
// Inversores com obrigatório faltando (potência) — todos são alvo.
const inv = (n, esp) => ({ _id: id(n), tipo: 'inversor', fabricante: 'Fab', modelo: `INV-${n}`, especificacoes: esp })
const eqs = [
  inv(1, { fases: 3, tensao_ac: '220' }),             // trifásico 127/220 → fora
  inv(2, { fases: 3, tensao_ac: '380' }),             // 220/380 → região
  inv(3, { fases: 3, tensao_ac: '220/380' }),         // selecionável → região
  inv(4, { fases: 3 }),                               // sem tensão → região (não exclui sem dado)
  inv(5, { fases: 1, tensao_ac: '220' }),             // mono 220 → região
]

ok(SISTEMA_REDE_REGIAO === '220/380', 'região padrão 220/380 (RN)')
const fila = escolherAlvos(eqs, new Map())
const ordem = fila.map((a) => a.equipamento.modelo)
ok(ordem.length === 5 && ordem[4] === 'INV-1', `trifásico 220 V por último (${ordem.join(', ')})`)
ok(/127\/220/.test(fila[4].foraDaRegiao ?? ''), 'motivo anotado no alvo')
ok(fila.slice(0, 4).every((a) => !a.foraDaRegiao), 'selecionável, sem tensão e mono 220 ficam na região')

const semFolga = escolherAlvos(eqs, new Map(), { folgaNaCota: false })
ok(semFolga.length === 4 && !semFolga.some((a) => a.equipamento.modelo === 'INV-1'), 'sem folga na cota: fora da região espera')
const pedido = escolherAlvos(eqs, new Map(), { folgaNaCota: false, ids: [String(id(1))] })
ok(pedido.length === 1 && pedido[0].equipamento.modelo === 'INV-1', 'pedido explícito entra mesmo sem folga')
const limitada = escolherAlvos(eqs, new Map(), { limite: 4 })
ok(!limitada.some((a) => a.foraDaRegiao), 'limite da rodada corta os fora da região primeiro')
ok(escolherAlvos(eqs, new Map(), { sistemaRede: null }).every((a) => !a.foraDaRegiao), 'sistema desligado: ninguém fica para trás')

// Modelo "LV" sem tensão (ou com 380 V) vai à ficha (2026-12-31, Deye SUN-20K-G02-LV)
const lv = (m, e) => valoresSuspeitos({ tipo: 'inversor', modelo: m, especificacoes: e }).some((x) => x.campo === 'tensao_ac')
ok(lv('SUN-20K-G02-LV', { fases: 3 }) && lv('SUN-20K-G02-LV', { fases: 3, tensao_ac: '380' }), 'LV sem tensão ou com 380 V: suspeito')
ok(!lv('SUN-20K-G02-LV', { fases: 3, tensao_ac: '220/127' }) && !lv('SUN-20K-G02', { fases: 3 }) && !lv('SOLVER-10K', {}) && !lv('X-LV', { fases: 1 }), 'LV com 220 V, sem LV, "LV" dentro de palavra ou monofásico: não')

// Cota
ok(cotaDoMes({}) === COTA_PADRAO && cotaDoMes({ GEMINI_BUSCA_COTA_MES: '300' }) === 300 && cotaDoMes({ GEMINI_BUSCA_COTA_MES: 'x' }) === COTA_PADRAO, 'cota configurável; inválida volta ao padrão')
ok(situacaoCota(4999).podeBuscar && !situacaoCota(5000).podeBuscar, 'para exatamente na cota')
ok(situacaoCota(9000, { paga: true }).podeBuscar, 'GEMINI_BUSCA_PAGA libera passar da cota')
ok(situacaoCota(3999).folgaParaBaixaPrioridade && !situacaoCota(4000).folgaParaBaixaPrioridade, 'reserva de 20 % para os prioritários')
ok(situacaoCota(NaN).usadas === 0 && situacaoCota(-3).restantes === COTA_PADRAO, 'contagem inválida = 0')
ok(buscaPagaLiberada({ GEMINI_BUSCA_PAGA: 'sim' }) && !buscaPagaLiberada({}) && !buscaPagaLiberada({ GEMINI_BUSCA_PAGA: 'talvez' }), 'liberação só com sim/1/true')
ok(chaveDoMes(new Date('2026-12-31T23:00:00Z')) === 'gemini_busca:2026-12' && chaveDoMes(new Date('2027-01-01T00:00:00Z')) === 'gemini_busca:2027-01', 'chave vira com o mês')

if (falhas) { console.error(`\n${falhas} falha(s).`); process.exit(1) }
console.log('\nTodas as verificações passaram.')
