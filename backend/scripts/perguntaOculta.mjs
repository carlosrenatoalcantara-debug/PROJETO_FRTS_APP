/** Perguntas de terminal para os scripts de homologação do EI360. */
import readline from 'node:readline'

export function perguntar(rotulo, { oculto = false } = {}) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true })
    // Oculto: o rótulo fica numa linha própria. Se o painel muda de tamanho, o
    // readline apaga a linha atual e não a redesenha, porque a escrita está muda.
    if (oculto) process.stdout.write(`${rotulo}\n`)
    rl.question(oculto ? '' : rotulo, (v) => { rl.close(); resolve(v.trim()) })
    if (oculto) rl._writeToOutput = () => {}
  })
}

/** Pergunta sem mostrar o que foi digitado e repete até o formato fazer sentido. */
export async function pedir(rotulo, valido, dica) {
  for (;;) {
    const v = await perguntar(`${rotulo} (não aparece na tela): `, { oculto: true })
    if (valido(v)) { console.log(`   ✓ recebido, ${v.length} caracteres`); return v }
    console.log(`   ✗ não parece certo: ${dica} Tente de novo.`)
  }
}
