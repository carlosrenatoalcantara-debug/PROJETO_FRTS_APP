/** PDF do As-Built: só equipamentos comissionados; vazio explícito; sem quebrar com medição parcial. Dados fictícios. */
import { renderizarAsBuiltPdf } from '../../services/asBuiltPdf.js'
let falhas = 0
const ok = (c, m) => { console.log((c ? '✓' : '✗ FALHOU') + ' ' + m); if (!c) falhas++ }

const conv = [
  { codigo: 'INV-01', tipo: 'inversor', fabricante: 'Marca Teste', modelo: 'MT-36K', numero_serie: 'SN000111', logger_id: 'LOG-777',
    data_comissionamento: '2026-12-10T12:00:00Z', comissionado_por: 'Técnico Teste', medicao: { voc_v: 612.5, iac_a: 54, observacao: 'ok' } },
  { codigo: 'INV-02', tipo: 'micro', fabricante: 'Marca Teste', modelo: 'MM-2250', numero_serie: 'SN000222', logger_id: null, data_comissionamento: '2026-12-10T12:00:00Z', medicao: {} },
]
const pdf = await renderizarAsBuiltPdf({ projetoNome: 'Casa Teste', revisao: 2, emitidoEm: '2026-12-11T12:00:00Z', emitidoPor: 'Eng Teste', hash: 'abcdef1234567890', conversores: conv })
ok(Buffer.isBuffer(pdf) && pdf.subarray(0, 5).toString() === '%PDF-', 'gera um PDF válido')
ok(pdf.length > 1000, 'PDF com conteúdo')
const vazio = await renderizarAsBuiltPdf({ projetoNome: 'Casa Teste', revisao: 1, emitidoEm: new Date(), hash: 'x', conversores: [] })
ok(vazio.subarray(0, 5).toString() === '%PDF-', 'sem equipamento comissionado ainda gera (com aviso)')
const muitos = await renderizarAsBuiltPdf({ projetoNome: 'Grande', revisao: 1, emitidoEm: new Date(), hash: 'x', conversores: Array.from({ length: 30 }, (_, i) => ({ ...conv[0], codigo: `INV-${i}` })) })
ok(muitos.subarray(0, 5).toString() === '%PDF-' && muitos.length > pdf.length, 'muitos equipamentos paginam sem quebrar')
console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTodas as verificações passaram.')
process.exit(falhas ? 1 : 0)
