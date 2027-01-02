/** Abre arquivo de fora num worker com tempo e memória limitados — P1-COT-RESP-01. */
import { Worker } from 'node:worker_threads'

export class ErroLeitura extends Error { constructor(codigo, msg) { super(msg); this.codigo = codigo } }
const PADRAO = 'Não consegui abrir este arquivo.'

/** @param {'linhas'|'linhasKit'|'montar'|'pagina'|'planilha'|'abas'|'csv'|'kit'} acao */
export function lerIsolado(acao, entrada, { limiteMs = 30000 } = {}) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./leituraWorker.js', import.meta.url), {
      workerData: { acao, ...entrada }, resourceLimits: { maxOldGenerationSizeMb: 256 }, env: {},   // sem as variáveis do servidor
    })
    const fim = (f) => { clearTimeout(t); w.removeAllListeners(); w.on('error', () => {}); w.terminate(); f() }
    const t = setTimeout(() => fim(() => reject(new ErroLeitura('DEMOROU', 'O arquivo demorou demais para abrir.'))), limiteMs)
    w.on('message', (m) => fim(() => (m.ok ? resolve(m.r) : reject(new ErroLeitura(m.codigo ?? 'ARQUIVO_INVALIDO', m.mensagem ?? PADRAO)))))
    w.on('error', () => fim(() => reject(new ErroLeitura('ARQUIVO_INVALIDO', PADRAO))))
    w.on('exit', () => fim(() => reject(new ErroLeitura('ARQUIVO_INVALIDO', PADRAO))))
  })
}
