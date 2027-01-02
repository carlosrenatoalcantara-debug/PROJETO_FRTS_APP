/**
 * Prepara a foto de uma tabela para o OCR: clareia a marca d'água e apaga os
 * riscos da grade, que fazem o OCR engolir números curtos ("6", "24").
 * Puro: recebe a imagem em tons de cinza e altera o próprio vetor.
 */
const FUNDO = 165        // texto é mais escuro que isto
const ESPESSURA = 10     // px: letra encostada no risco é mais alta que isto
const CRUZ = 7           // px em volta do cruzamento de dois riscos

export function limparGrade(px, larg, alt, passo = larg) {
  // Duas passadas: o risco borrado é mais claro que o texto; o título com fundo
  // cinza só mostra os riscos depois que o cinza vira branco.
  passada(px, larg, alt, passo, 210)
  return passada(px, larg, alt, passo, FUNDO)
}

function passada(px, larg, alt, passo, risco) {
  const n = larg * alt
  const tinta = new Uint8Array(n)
  for (let y = 0; y < alt; y++) for (let x = 0; x < larg; x++) tinta[y * larg + x] = px[y * passo + x] < risco ? 1 : 0
  const corrida = new Uint8Array(n)   // 1 = risco deitado, 2 = em pé, 3 = os dois
  const apagar = new Uint8Array(n)
  /** Corridas longas de tinta numa direção; fina na outra direção = risco. */
  const varrer = (externo, interno, minimo, pos, outro, bit) => {
    for (let e = 0; e < externo; e++) {
      for (let i = 0, ini = -1; i <= interno; i++) {
        if (i < interno && tinta[pos(e, i)]) { if (ini < 0) ini = i; continue }
        if (ini >= 0 && i - ini >= minimo) {
          for (let k = ini; k < i; k++) {
            corrida[pos(e, k)] |= bit
            let t = 1
            for (let d = 1; e - d >= 0 && t <= ESPESSURA && tinta[pos(e - d, k)]; d++) t++
            for (let d = 1; e + d < outro && t <= ESPESSURA && tinta[pos(e + d, k)]; d++) t++
            if (t <= ESPESSURA) apagar[pos(e, k)] = 1
          }
        }
        ini = -1
      }
    }
  }
  // Mínimos bem maiores que uma letra: o traço do "1" de um título não é risco.
  varrer(alt, larg, Math.round(larg * 0.08), (y, x) => y * larg + x, alt, 1)
  varrer(larg, alt, Math.round(larg * 0.06), (x, y) => y * larg + x, larg, 2)
  // Cruzamento: grosso nas duas direções, mas quase vazio em volta (área cheia não é).
  const cruzes = []
  for (let y = 0; y < alt; y++) {
    for (let x = 0; x < larg; x++) {
      const i = y * larg + x
      if (corrida[i] !== 3 || apagar[i]) continue
      let cheio = 0; let total = 0
      for (let yy = Math.max(0, y - CRUZ); yy <= Math.min(alt - 1, y + CRUZ); yy++) for (let xx = Math.max(0, x - CRUZ); xx <= Math.min(larg - 1, x + CRUZ); xx++) { total++; const k = yy * larg + xx; if (tinta[k] && !apagar[k]) cheio++ }
      if (cheio < total * 0.45) cruzes.push(i)
    }
  }
  for (const i of cruzes) apagar[i] = 1
  for (let y = 0; y < alt; y++) for (let x = 0; x < larg; x++) { const i = y * passo + x; if (apagar[y * larg + x] || px[i] > FUNDO) px[i] = 255 }
  return px
}
