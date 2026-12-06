import { describe, it, expect, vi } from 'vitest'
import { ehErroDeVersaoAntiga, recarregarParaVersaoNova } from '../versaoNova'

const memoria = () => { const m = {}; return { getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = v } } }

describe('versão nova com a aba aberta', () => {
  it('reconhece o erro de página de versão antiga', () => {
    expect(ehErroDeVersaoAntiga(new TypeError('Failed to fetch dynamically imported module: https://x/assets/Configuracoes-wBLffp6Y.js'))).toBe(true)
    expect(ehErroDeVersaoAntiga(new Error('Cannot read properties of undefined'))).toBe(false)
  })
  it('recarrega uma vez e não entra em laço', () => {
    const s = memoria(); const r = vi.fn()
    expect(recarregarParaVersaoNova(s, 1_000_000, r)).toBe(true)
    expect(recarregarParaVersaoNova(s, 1_010_000, r)).toBe(false)
    expect(r).toHaveBeenCalledTimes(1)
    expect(recarregarParaVersaoNova(s, 1_050_000, r)).toBe(true)
  })
})
