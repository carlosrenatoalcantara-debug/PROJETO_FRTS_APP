/**
 * Cópia da pasta dos condomínios para uma pasta do computador (a do OneDrive, que sobe sozinha).
 * O servidor não alcança o OneDrive: quem grava é o Edge/Chrome, na pasta que a pessoa escolheu uma vez.
 * Só acrescenta: arquivo que já existe não é alterado nem apagado.
 */
const LOJA = 'pasta'
const banco = () => new Promise((ok, erro) => {
  const p = indexedDB.open('forte-charge', 1)
  p.onupgradeneeded = () => p.result.createObjectStore(LOJA)
  p.onsuccess = () => ok(p.result); p.onerror = () => erro(p.error)
})
async function loja(modo, fn) {
  const b = await banco()
  try { return await new Promise((ok, erro) => { const r = fn(b.transaction(LOJA, modo).objectStore(LOJA)); r.onsuccess = () => ok(r.result); r.onerror = () => erro(r.error) }) } finally { b.close() }
}
export const suportado = () => typeof window.showDirectoryPicker === 'function' && typeof indexedDB !== 'undefined'
export const pastaSalva = () => loja('readonly', (s) => s.get('raiz')).catch(() => null)
export async function escolherPasta() {
  const h = await window.showDirectoryPicker({ id: 'forte-charge', mode: 'readwrite' })
  await loja('readwrite', (s) => s.put(h, 'raiz'))
  return h
}
/** `pedir` só funciona dentro de um clique. */
export async function liberada(h, pedir = false) {
  const m = { mode: 'readwrite' }
  return (await h.queryPermission(m)) === 'granted' || (pedir && (await h.requestPermission(m)) === 'granted')
}

export async function copiar(raiz, pastas, baixar) {
  let novos = 0; const falhas = []
  for (const p of pastas) {
    for (const a of p.arquivos) {
      const caminho = [p.pasta, ...a.caminho]
      try {
        let dir = raiz
        for (const parte of caminho.slice(0, -1)) dir = await dir.getDirectoryHandle(parte, { create: true })
        const nome = caminho.at(-1)
        const atual = await dir.getFileHandle(nome).then((f) => f.getFile()).catch((e) => { if (e.name === 'NotFoundError') return null; throw e })
        if (atual?.size > 0) continue   // vazio = gravação interrompida: grava de novo
        const conteudo = await baixar(a)
        const w = await (await dir.getFileHandle(nome, { create: true })).createWritable()
        await w.write(conteudo); await w.close()
        novos++
      } catch (e) { falhas.push(`${caminho.join('/')}: ${e.message}`) }
    }
  }
  return { novos, falhas }
}
